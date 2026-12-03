import { resolve } from 'node:path'

import { parseWorkspace, readJson, writeJson } from '@isox-sh/core'

import type { MigrationContext, ProjectDefinition } from '@isox-sh/core'

const deployExecutors = new Set([
  'gcp-cloud-run:deploy',
  '@isox-sh/gcp-cloud-run:deploy',
  'gcp-cloud-run:deploy-job',
  '@isox-sh/gcp-cloud-run:deploy-job'
])

export default async function migrate({ workspaceRoot, logger }: MigrationContext): Promise<void> {
  const { projects } = await parseWorkspace(workspaceRoot, {
    cache: false,
    logger
  })

  for (const project of Object.values(projects)) {
    const { build, serve } = project.targets ?? {}
    if (!Object.values(project.targets ?? {}).some(target => deployExecutors.has(target.executor))) {
      continue
    }

    const migrateBuild = build && ['js:tsc', '@isox-sh/js:tsc'].includes(build.executor)
      && typeof build.options?.tsConfig === 'string' && build.options.generatePackageJson === true
    const migrateServe = serve && ['js:node', '@isox-sh/js:node'].includes(serve.executor)
    if (!migrateBuild && !migrateServe) {
      continue
    }

    const context = {
      workspaceRoot,
      projectRoot: resolve(workspaceRoot, project.root),
      logger
    }
    const config = await readJson<ProjectDefinition>('project.json', context)
    const targets = { ...config.targets }
    if (migrateBuild) {
      targets.build = {
        ...build,
        executor: '@isox-sh/gcp-cloud-run:build',
        cache: build.cache ?? (build.outputs?.length === 1 && build.outputs[0] === '{projectRoot}/dist' ? true : undefined)
      }
    }

    if (migrateServe) {
      targets.serve = {
        ...serve,
        executor: '@isox-sh/gcp-cloud-run:serve'
      }
    }

    await writeJson('project.json', {
      ...config,
      targets
    }, context)
  }
}
