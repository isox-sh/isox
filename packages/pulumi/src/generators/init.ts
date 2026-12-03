import { mkdir, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

import { runProcess, writeJson } from '@isox-sh/core'

import type { InitializerContext } from '@isox-sh/core'

interface InitOptions {
  provider?: 'aws' | 'azure' | 'gcp'
}

export default async function init({ provider }: InitOptions, context: InitializerContext): Promise<void> {
  const { projectName, projectRoot } = context
  const template = provider ? `${provider}-typescript` : 'typescript'
  await mkdir(dirname(projectRoot), { recursive: true })
  await mkdir(projectRoot)

  try {
    const { success } = await runProcess('pulumi', [
      'new', template, `--name=${projectName}`, '--generate-only', '--yes'
    ], { cwd: projectRoot })

    if (!success) {
      throw new Error(`Pulumi could not generate the ${template} project.`)
    }

    await writeJson('project.json', {
      name: projectName,
      targets: {
        up: {
          executor: '@isox-sh/pulumi:up',
          cache: false
        },
        preview: {
          executor: '@isox-sh/pulumi:preview',
          cache: false
        },
        refresh: {
          executor: '@isox-sh/pulumi:refresh',
          cache: false
        },
        import: {
          executor: '@isox-sh/pulumi:import',
          cache: false
        },
        config: {
          executor: '@isox-sh/pulumi:config',
          cache: false
        }
      }
    }, context, { overwrite: false })
  } catch (error) {
    await rm(projectRoot, {
      recursive: true,
      force: true
    })
    throw error
  }
}
