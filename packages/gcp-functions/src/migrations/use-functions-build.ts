import { resolve } from 'node:path'

import { parseWorkspace, readJson, writeJson } from '@isox-sh/core'

import type { MigrationContext, ProjectDefinition } from '@isox-sh/core'

const functionExecutors = new Set([
  'gcp-functions:deploy',
  '@isox-sh/gcp-functions:deploy',
  'gcp-functions:serve',
  '@isox-sh/gcp-functions:serve'
])

export default async function migrate({ workspaceRoot, logger }: MigrationContext): Promise<void> {
  const { projects } = await parseWorkspace(workspaceRoot, {
    cache: false,
    logger
  })

  for (const project of Object.values(projects)) {
    const build = project.targets?.build
    if (!build || !['js:tsc', '@isox-sh/js:tsc'].includes(build.executor)
      || typeof build.options?.tsConfig !== 'string' || build.options.generatePackageJson !== true
      || Object.keys(build.options).some(option => !['tsConfig', 'generatePackageJson', 'assets'].includes(option))
      || Object.values(build.configurations ?? {}).some(config =>
        Object.keys(config).some(option => !['tsConfig', 'assets'].includes(option)))
      || !Object.values(project.targets ?? {}).some(target => functionExecutors.has(target.executor))) {
      continue
    }

    const context = {
      workspaceRoot,
      projectRoot: resolve(workspaceRoot, project.root),
      logger
    }
    const config = await readJson<ProjectDefinition>('project.json', context)
    const targets = {
      ...config.targets,
      build: {
        ...build,
        executor: '@isox-sh/gcp-functions:build',
        options: {
          tsConfig: build.options.tsConfig,
          assets: build.options.assets
        },
        cache: build.cache ?? (build.outputs?.length === 1 && build.outputs[0] === '{projectRoot}/dist' ? true : undefined)
      }
    }
    await writeJson('project.json', {
      ...config,
      targets
    }, context)
  }
}
