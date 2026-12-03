import { join } from 'node:path'

import { mergeExecutorOptions, runExecutorTask, runProcess } from '@isox-sh/core'
import { defineExecutor, resolveTarget } from '@isox-sh/plugin'

import { resolveEntryPoint } from './entry-point'

import type { TaskExecutionOptions } from '@isox-sh/core'

interface NodeOptions {
  buildTarget: string
  buildTargetOptions: Record<string, unknown>
  watch: boolean
  entryPoint?: string
  args: string[]
  runtimeArgs: string[]
}

interface RunningApplication {
  controller: AbortController
  finished: Promise<void>
}

export default defineExecutor<NodeOptions>({
  schema: join(__dirname, 'node.schema.json'),
  async execute(options, context) {
    const { workspace, workspaceRoot, logger, signal } = context
    const build = resolveTarget(options.buildTarget, context, { includeOutputs: false })

    if (/^(?:@isox-sh\/)?js:node$/.test(build.target.executor)) {
      throw new Error('js:node buildTarget must point to a build executor.')
    }

    const overrides = { ...options.buildTargetOptions }
    if (options.watch || Object.hasOwn(build.options, 'watch') || Object.hasOwn(overrides, 'watch')) {
      overrides.watch = options.watch
    }

    const buildOptions = mergeExecutorOptions(build.target.executor, build.options, overrides)
    // The build runs in its own task environment. Use the serve target's environment for Node.
    const env = { ...process.env }
    const runBuild = (onContinuousResult?: TaskExecutionOptions['onContinuousResult']) =>
      runExecutorTask(workspace, build.project.name, build.targetName, workspaceRoot, logger, build.configurationName, signal, overrides, { onContinuousResult })
    const entryPoint = () => resolveEntryPoint(workspaceRoot, {
      ...build,
      options: buildOptions
    }, options.entryPoint)
    const runNode = (file: string, signal?: AbortSignal) =>
      runProcess(process.execPath, [...options.runtimeArgs, file, ...options.args], {
        cwd: build.projectRoot,
        env,
        signal
      })

    if (!options.watch) {
      await runBuild()
      if (signal?.aborted) {
        return { success: false }
      }

      return runNode(await entryPoint(), signal)
    }

    let app: RunningApplication | undefined
    const stop = async () => {
      app?.controller.abort()
      await app?.finished
    }

    try {
      await runBuild(async ({ success }) => {
        if (!success || signal?.aborted) {
          return
        }

        let file: string

        try {
          file = await entryPoint()
        } catch (error) {
          logger.error(error instanceof Error ? error.message : String(error))

          return
        }

        await stop()
        const controller = new AbortController()
        const appSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
        const finished = runNode(file, appSignal).then(result => {
          if (!result.success && !appSignal.aborted) {
            logger.error('The Node.js process exited unsuccessfully. Waiting for the next successful build.')
          }
        }).catch(error => {
          logger.error(error instanceof Error ? error.message : String(error))
        })

        app = {
          controller,
          finished
        }
      })

      if (!signal?.aborted) {
        throw new Error(`Build target "${options.buildTarget}" stopped watching. Set watch: false for a one-shot build executor.`)
      }

      return {
        success: true,
        continuous: true
      }
    } finally {
      await stop()
    }
  }
})
