import { readJson, writeJson } from '@isox-sh/core'

import type { ExecutorConfiguration, InitializerContext, ProjectDefinition } from '@isox-sh/core'

interface AddOptions {
  projectId?: string
  orgId?: string
  buildTarget?: string
}

export default async function add({ projectId, orgId, buildTarget }: AddOptions, context: InitializerContext): Promise<void> {
  const project = await readJson<ProjectDefinition>('project.json', context)
  const targets = { ...project.targets }
  const identity = {
    projectId,
    orgId
  }
  const configurations = { production: { deployment: 'production' } }
  const additions: Record<string, ExecutorConfiguration> = {
    'vercel-build': {
      executor: '@isox-sh/vercel:build',
      options: {
        ...identity,
        buildTarget
      },
      configurations,
    },
    'vercel-deploy': {
      executor: '@isox-sh/vercel:deploy',
      options: identity,
      configurations,
    },
  }

  let changed = false
  for (const [name, target] of Object.entries(additions)) {
    if (!Object.hasOwn(targets, name)) {
      targets[name] = target
      changed = true
      continue
    }

    const current = targets[name]?.executor
    if (current !== target.executor && `@isox-sh/${current}` !== target.executor) {
      throw new Error(`Project ${context.projectName} already defines ${name} with a different executor.`)
    }
  }

  if (changed) {
    await writeJson('project.json', {
      ...project,
      targets
    }, context)
  }
}
