import { resolve } from 'node:path'

import { outputPaths, resolveCommandOptions, validateName } from '@isox-sh/core'

import type { ExecutorConfiguration, ExecutorContext, ProjectConfiguration } from '@isox-sh/core'

type TargetContext = Pick<ExecutorContext, 'workspace' | 'workspaceRoot' | 'projectName' | 'configurationName'>

export interface ResolveTargetOptions {
  /** Expand and validate declared outputs. Defaults to true. */
  includeOutputs?: boolean
}

export interface ResolvedTarget {
  project: ProjectConfiguration
  projectRoot: string
  targetName: string
  target: ExecutorConfiguration
  configurationName?: string
  options: Record<string, unknown>
  /** Absolute paths expanded from the target's declared outputs, or an empty array when skipped. */
  outputs: string[]
}

export function resolveTarget(reference: string, context: TargetContext, { includeOutputs = true }: ResolveTargetOptions = {}): ResolvedTarget {
  const segments = reference.split(':')
  const [projectName, targetName, configuration, extra] = segments.length === 1
    ? [context.projectName, reference]
    : segments

  if (extra !== undefined || segments.some(segment => !segment || /\s/.test(segment))) {
    throw new Error(`Invalid target "${reference}". Use target or project:target[:configuration].`)
  }

  validateName(projectName, 'project')
  validateName(targetName, 'target')

  const { projects } = context.workspace
  const project = Object.hasOwn(projects, projectName) ? projects[projectName] : undefined
  const targets = project?.targets ?? {}
  if (!project || !Object.hasOwn(targets, targetName)) {
    throw new Error(`Target ${projectName}:${targetName} not found in workspace.`)
  }

  const target = targets[targetName]
  const inherited = context.configurationName && Object.hasOwn(target.configurations ?? {}, context.configurationName)
    ? context.configurationName
    : undefined
  const { options, configurationName } = resolveCommandOptions(target, projectName, targetName, configuration ?? inherited)

  return {
    project,
    projectRoot: resolve(context.workspaceRoot, project.root),
    targetName,
    target,
    configurationName,
    options,
    outputs: includeOutputs ? outputPaths(target, project.root, project.name).map(path => resolve(context.workspaceRoot, path)) : [],
  }
}
