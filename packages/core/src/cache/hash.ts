import { endianness, release } from 'node:os'
import { isAbsolute, join, posix, relative, resolve } from 'node:path'

import { Minimatch } from 'minimatch'

import { resolveCommandOptions } from '../executor/configuration'
import { resolveWorkspaceDependencies } from '../workspace/dependencies'
import { readWorkspaceSettings } from '../workspace/settings'
import { comparisonPath, digest, inside, noSymlinks, slash, snapshot, stableJson, statIfExists } from './files'
import { collectTaskInputs } from './named-inputs'
import { executorFiles, installedVersions } from './tools'

import type { ExecutorContext } from '../executor/types'
import type { ExecutorConfiguration, TaskInput } from '../workspace/configuration'

const reserved = new Set(['node_modules', '.git', '.isox'])
const lockfiles = ['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lock', 'bun.lockb']
const globOptions = {
  dot: true,
  nonegate: true,
  nocomment: true
}

export function expandPath(pattern: string, projectRoot: string, projectName: string): string {
  const expanded = pattern.replaceAll('{projectName}', () => projectName).replaceAll('{projectRoot}', () => slash(projectRoot)).replaceAll('{workspaceRoot}/', '').replaceAll('{workspaceRoot}', '.')

  if (isAbsolute(expanded) || expanded.includes('\\') || expanded.includes('\0') || expanded.split('/').includes('..')) {
    throw new Error(`Task cache paths must stay inside the workspace: ${pattern}`)
  }

  return posix.normalize(expanded).replace(/^\.\//, '').replace(/\/$/, '')
}

export function outputPaths(command: ExecutorConfiguration, projectRoot: string, projectName: string): string[] {
  if (command.outputs === undefined) {
    return []
  }

  if (!Array.isArray(command.outputs) || command.outputs.some(path => typeof path !== 'string' || !path)) {
    throw new Error('Task outputs must be an array of non-empty directory paths.')
  }

  return command.outputs.map(path => {
    const expanded = expandPath(path, projectRoot, projectName)

    if (expanded === '.' || /[*?[\]{}()!]/.test(expanded) || expanded.split('/').some(part => reserved.has(part.toLowerCase()))) {
      throw new Error(`Unsafe task output directory: ${path}`)
    }

    return expanded
  }).sort()
}

export async function validateOutputs(context: ExecutorContext): Promise<string[]> {
  const paths = outputPaths(context.command, context.project.root, context.projectName)
  const actual = await Promise.all(paths.map(path => comparisonPath(resolve(context.workspaceRoot, path))))
  const workspaceRoot = await comparisonPath(context.workspaceRoot)
  const projects = await Promise.all(Object.values(context.workspace.projects).map(async project => ({
    name: project.name,
    root: await comparisonPath(resolve(context.workspaceRoot, project.root)),
  })))

  for (const [index, path] of paths.entries()) {
    const absolute = resolve(context.workspaceRoot, path)
    const output = actual[index]

    if (actual.some((other, otherIndex) => otherIndex !== index && inside(output, other))
      || projects.some(project => inside(output, project.root)
        || (project.name !== context.projectName && project.root !== workspaceRoot && inside(project.root, output)))) {
      throw new Error(`Task output overlaps another output or a project root: ${path}`)
    }

    await noSymlinks(context.workspaceRoot, absolute)
    const info = await statIfExists(absolute)

    if (info && !info.isDirectory()) {
      throw new Error(`Task output must be a directory: ${path}`)
    }
  }

  return paths
}

/** Shared lexical matching also works for deleted paths and both sides of renames. */
export function createInputMatcher(projectRoot: string, inputs: TaskInput[], outputs: string[], projectName: string) {
  const patterns = inputs.filter((input): input is string => typeof input === 'string')
  const positive = patterns.filter(pattern => !pattern.startsWith('!')).map(pattern => expandPath(pattern, projectRoot, projectName))
  const negative = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => expandPath(pattern.slice(1), projectRoot, projectName))
  const globs = new Map([...positive, ...negative].map(pattern => [pattern, new Minimatch(pattern, globOptions)]))

  // Only literal paths and explicit subtree globs can safely prune a directory.
  const subtrees = negative.filter(pattern => !/[*?[\]{}()!]/.test(pattern) || pattern.endsWith('/**'))
  const matches = (path: string, pattern: string) => pattern === '.' || path === pattern
    || path.startsWith(`${pattern}/`) || globs.get(pattern)!.match(path)

  const excludedTree = (path: string): boolean => path.split('/').some(part => reserved.has(part.toLowerCase()))
    || outputs.some(output => path === output || path.startsWith(`${output}/`))
    || subtrees.some(pattern => matches(path, pattern))

  const excluded = (path: string): boolean => excludedTree(path)
    || negative.some(pattern => matches(path, pattern))

  return {
    positive,
    globs,
    excluded,
    excludedTree,
    selected: (path: string) => positive.some(pattern => matches(path, pattern)),
    matches: (path: string) => positive.some(pattern => matches(path, pattern))
      && !excluded(path),
  }
}

async function fileInputs(root: string, projectRoot: string, inputs: TaskInput[], outputs: string[], projectName = ''): Promise<unknown> {
  const patterns = inputs.filter((input): input is string => typeof input === 'string')
  const { positive, globs, excludedTree: excludes, matches: selects } = createInputMatcher(projectRoot, inputs, outputs, projectName)
  const excluded = (path: string) => excludes(slash(relative(root, path)))
  const selected = (path: string) => selects(slash(relative(root, path)))
  const files = new Map()
  // Start at each glob's literal prefix rather than walking the whole workspace.
  for (const pattern of positive) {
    const parts = pattern.split('/')
    const wildcard = parts.findIndex(part => /[*?[\]{}()!]/.test(part))
    const prefix = parts.slice(0, wildcard < 0 ? parts.length : wildcard).join('/')
    const base = resolve(root, prefix || '.')

    if (excluded(base)) {
      continue
    }

    await noSymlinks(root, base)

    // Match directory prefixes after expanding braces. The final component is a
    // file name unless it is a globstar, which can match directories at any depth.
    const parents = wildcard < 0 ? [] : globs.get(pattern)!.globSet.map(expanded => new Minimatch(
      posix.basename(expanded) === '**' ? expanded : posix.dirname(expanded),
      globOptions,
    ))
    const literal = resolve(root, pattern)
    const descend = wildcard >= 0
      ? (path: string) => inside(literal, path) || inside(path, literal)
        || parents.some(parent => parent.match(slash(relative(root, path)), true))
      : undefined

    for (const entry of await snapshot(base, excluded, selected, descend)) {
      if (entry.kind !== 'file') {
        continue
      }

      const path = slash(join(prefix, entry.path))

      files.set(path, {
        ...entry,
        path
      })
    }
  }

  const environment = new Map<string, string | null>()

  for (const input of inputs) {
    if (typeof input === 'string') {
      continue
    }

    if ('env' in input) {
      environment.set(input.env, process.env[input.env] ?? null)
    } else {
      for (const [name, value] of Object.entries(process.env)) {
        if (value !== undefined && name.startsWith(input.envPrefix)) {
          environment.set(name, value)
        }
      }
    }
  }

  return {
    patterns,
    files: [...files.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
    environment: [...environment.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  }
}

/** Hash actual contents, not discovery fingerprints or task-success metadata. */
export async function taskHash(context: ExecutorContext, options: Record<string, unknown>, executorPackage: string): Promise<string | undefined> {
  const root = context.workspaceRoot
  const workspace = await resolveWorkspaceDependencies(root, context.workspace, {
    projects: [context.projectName],
    logger: context.logger
  })
  const pending = new Set([context.projectName])
  const settings = await readWorkspaceSettings(root)
  const projectInputs = collectTaskInputs(workspace, settings, context.projectName, context.commandName, context.command.inputs)
  const outputs = outputPaths(context.command, context.project.root, context.projectName)
  const tasks = []

  for (const name of pending) {
    const project = workspace.projects[name]

    if (!project) {
      throw new Error(`Unknown task dependency: ${name}`)
    }

    const command = Object.hasOwn(project.targets ?? {}, context.commandName) ? project.targets![context.commandName] : undefined
    const configuration = command && name !== context.projectName
      ? resolveCommandOptions(command, name, context.commandName, context.configurationName && Object.hasOwn(command.configurations ?? {}, context.configurationName) ? context.configurationName : undefined)
      : undefined
    const inputs = projectInputs.get(name) ?? []
    const dependencyOutputs = name !== context.projectName && command?.cache === true
      ? outputPaths(command, project.root, project.name)
      : []

    tasks.push({
      name,
      project,
      configuration,
      inputs: await Promise.all(inputs.map(selection => fileInputs(root, project.root, selection, [...outputs, ...dependencyOutputs], project.name))),
      // Without a prerequisite scheduler, source hashes alone cannot tell whether
      // a dependency was rebuilt. Include its actual declared build artifacts.
      artifacts: name !== context.projectName
        ? await fileInputs(root, '.', dependencyOutputs, outputs)
        : undefined,
    })

    for (const dependency of project.dependencies ?? []) {
      pending.add(dependency)
    }
  }

  const plugin = await executorFiles(executorPackage, context.command.executor)
  const manifests = [join(root, 'package.json'), ...[...pending].map(name => join(root, workspace.projects[name].root, 'package.json'))]
  const tools = await installedVersions([executorPackage, resolve(__dirname, '../package.json'), ...manifests], {
    root,
    developmentManifests: manifests
  })
  if (!tools) {
    context.logger.debug('Skipping task cache because an installed package changed during hashing.')

    return undefined
  }

  const shared = await fileInputs(root, '.', ['package.json', 'isox.json', 'tsconfig.json', 'tsconfig.base.json', '.gitignore', '.isoxignore', ...lockfiles], outputs)

  return digest(stableJson({
    version: 4,
    // Absolute paths can affect sourcemaps and arbitrary native plugins. Prefer
    // a conservative miss when moving a checkout to another location.
    root,
    runtime: [process.version, process.versions, process.platform, process.arch, release(), endianness()],
    command: context.commandName,
    configuration: context.configurationName,
    options,
    tasks: tasks.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    plugin,
    tools,
    shared,
  }))
}
