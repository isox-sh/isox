import { resolve } from 'node:path'

import { withoutOutputCapture } from '../cache/output'
import { runCachedTask } from '../cache/task'
import { logger, LogLevels, pauseProgress } from '../logger'
import { readWorkspaceSettings } from '../workspace/settings'
import { mergeExecutorOptions, resolveCommandOptions } from './configuration'
import { withTaskEnvironment } from './environment'
import { nativeEntry, resolveExecutor } from './registry'
import { createTaskGraph } from './task-graph'
import { compactTaskOutput, reportTaskResult } from './task-logging'

import type { TaskCacheOptions } from '../cache/task'
import type { Logger, LogType } from '../logger'
import type { WorkspaceGraph } from '../workspace/parser'
import type { Executor, ExecutorContext, ExecutorOutput, ExecutorResult } from './types'

interface NxExecutorModule {
  runNxExecutor: (options: Record<string, unknown>, context: ExecutorContext, pluginPackagePath: string) => Promise<ExecutorOutput>
}

export interface TaskExecutionOptions extends TaskCacheOptions {
  /** Observe native watch results while the target is still running. */
  onContinuousResult?: (result: ExecutorResult) => void | Promise<void>
}

export async function runExecutor(
  workspace: WorkspaceGraph,
  projectName: string,
  commandName: string,
  workspaceRoot: string,
  taskLogger: Logger = logger,
  requestedConfiguration?: string,
  signal?: AbortSignal,
  optionOverrides: Record<string, unknown> = {},
  cacheOptions: TaskCacheOptions = {},
): Promise<void> {
  const project = Object.hasOwn(workspace.projects, projectName) ? workspace.projects[projectName] : undefined
  const command = Object.hasOwn(project?.targets ?? {}, commandName) ? project?.targets?.[commandName] : undefined
  if (!command?.dependsOn?.length) {
    return runExecutorTask(workspace, projectName, commandName, workspaceRoot, taskLogger, requestedConfiguration, signal, optionOverrides, cacheOptions)
  }

  const tasks = await createTaskGraph(workspaceRoot, workspace, [{
    project: projectName,
    target: commandName,
    configuration: requestedConfiguration,
    overrides: optionOverrides
  }])
  const prerequisites = new Set([...tasks.values()].flatMap(task => task.prerequisites))
  for (const task of tasks.values()) {
    if (signal?.aborted) {
      return
    }

    await runExecutorTask(workspace, task.project, task.target, workspaceRoot, taskLogger, task.configuration, signal, task.overrides, cacheOptions, prerequisites.has(task.id))
  }
}

/** Execute one already scheduled task, without expanding its prerequisites. */
export async function runExecutorTask(
  workspace: WorkspaceGraph,
  projectName: string,
  commandName: string,
  workspaceRoot: string,
  taskLogger: Logger = logger,
  requestedConfiguration?: string,
  signal?: AbortSignal,
  optionOverrides: Record<string, unknown> = {},
  executionOptions: TaskExecutionOptions = {},
  requireCompletion = false,
): Promise<void> {
  const root = resolve(workspaceRoot)
  const settings = await readWorkspaceSettings(root)

  const project = Object.hasOwn(workspace.projects, projectName) ? workspace.projects[projectName] : undefined

  if (!project) {
    throw new Error(`Project ${projectName} not found in workspace.`)
  }

  const command = Object.hasOwn(project.targets ?? {}, commandName) ? project.targets?.[commandName] : undefined

  if (!command) {
    throw new Error(`Command ${commandName} not found in project ${projectName}.`)
  }

  const { options, configurationName } = resolveCommandOptions(command, projectName, commandName, requestedConfiguration)
  const executorName = command.executor

  if (typeof executorName !== 'string' || !/^[^\s:]+:[^\s:]+$/.test(executorName)) {
    throw new Error('Invalid executor format. Use package:executor.')
  }

  const { pkg, pkgJsonPath, isNxExecutor } = resolveExecutor(executorName, root, settings)
  const context: ExecutorContext = {
    workspaceRoot: root,
    projectRoot: resolve(root, project.root),
    verbose: taskLogger.level >= LogLevels.debug,
    projectName,
    commandName,
    configurationName,
    project,
    command,
    workspace,
    logger: taskLogger,
    signal,
  }

  const effectiveOptions = mergeExecutorOptions(command.executor, options, optionOverrides)

  await withTaskEnvironment(context, async () => {
    const executorFn = isNxExecutor
      ? loadNxExecutor(root, pkgJsonPath)
      : loadNativeExecutor(pkg, pkgJsonPath, executorName, taskLogger)

    const preparedOptions = executorFn.prepareOptions?.(effectiveOptions, context) ?? effectiveOptions
    const cacheOptions = !isNxExecutor && command.cache === true && executorFn.shouldCache?.(preparedOptions, context) === false
      ? {
        ...executionOptions,
        skipCache: true
      }
      : executionOptions

    await runCachedTask(context, preparedOptions, pkgJsonPath, isNxExecutor, cacheOptions, async () => {
      const completed = await executeExecutor(executorFn, context, preparedOptions, isNxExecutor, executionOptions.onContinuousResult)
      if (requireCompletion && !completed && !signal?.aborted) {
        throw new Error(`Prerequisite ${projectName}:${commandName} did not finish successfully. Continuous prerequisites are not supported.`)
      }

      return completed
    })
  })
}

async function executeExecutor(
  executorFn: Executor,
  context: ExecutorContext,
  options: Record<string, unknown>,
  isNxExecutor: boolean,
  onContinuousResult?: TaskExecutionOptions['onContinuousResult'],
): Promise<boolean> {
  const { logger: taskLogger, projectName, signal } = context
  const executorName = context.command.executor
  const compact = compactTaskOutput(context)
  const report = (type: LogType, message: string) => withoutOutputCapture(() => taskLogger[type](message))

  const assertSuccess = (output: ExecutorResult): void => {
    if (output?.success !== true) {
      throw new Error(`Task failed for ${projectName}`)
    }
  }

  const message = `Running ${executorName} for ${projectName}...`
  const stopProgress = compact ? undefined : withoutOutputCapture(() => taskLogger.progress?.(message))
  const stop = stopProgress ? () => withoutOutputCapture(stopProgress) : undefined

  if (!stop && !compact) {
    report('info', message)
  }

  const startedAt = performance.now()
  const resume = isNxExecutor ? pauseProgress() : undefined
  const elapsed = () => ((performance.now() - startedAt) / 1000).toFixed(2)
  const cancelled = () => {
    stop?.()
    if (compact) {
      reportTaskResult(context, 'warn', `cancelled after ${elapsed()}s`)
    } else {
      report('warn', `Cancelled ${executorName} for ${projectName} after ${elapsed()}s.`)
    }
  }

  try {
    const result = await executorFn(options, context)

    if (isAsyncIterable(result)) {
      let hasResult = false
      let continuous = false

      for await (const output of result) {
        // A stopped child may yield a failed result while the iterator is shutting down.
        if (signal?.aborted) {
          break
        }

        hasResult = true

        if (!isNxExecutor && output?.continuous === true) {
          if (typeof output.success !== 'boolean') {
            throw new Error(`Invalid continuous executor result for ${projectName}.`)
          }

          continuous = true
          stop?.()

          if (output.success) {
            report('success', `Build completed for ${projectName}. Watching for changes...`)
          } else {
            report('error', `Build failed for ${projectName}. Watching for changes...`)
          }

          await onContinuousResult?.(output)
        } else {
          assertSuccess(output)
        }
      }

      if (!hasResult && !signal?.aborted) {
        throw new Error(`Task failed for ${projectName}: executor returned no results.`)
      }

      if (signal?.aborted) {
        cancelled()

        return false
      }

      if (continuous) {
        return false
      }
    } else {
      if (signal?.aborted) {
        cancelled()

        return false
      }

      assertSuccess(result)

      if (!isNxExecutor && result.continuous === true) {
        return false
      }
    }
  } catch (error) {
    // Abort-aware APIs reject instead of returning a result; unrelated failures still propagate.
    if (signal?.aborted && (error === signal.reason || (error instanceof Error && error.name === 'AbortError'))) {
      cancelled()

      return false
    }

    stop?.()
    if (compact) {
      reportTaskResult(context, 'error', `failed after ${elapsed()}s`)
    } else {
      report('error', `Failed ${executorName} for ${projectName} after ${elapsed()}s.`)
    }

    throw error
  } finally {
    stop?.()
    resume?.()
  }

  if (compact) {
    reportTaskResult(context, 'success', `${elapsed()}s`)
  } else {
    report('success', `Successfully completed ${executorName} for ${projectName} in ${elapsed()}s.`)
  }

  return true
}

function isAsyncIterable(output: ExecutorOutput): output is AsyncIterable<ExecutorResult> {
  return output != null && typeof (output as AsyncIterable<ExecutorResult>)[Symbol.asyncIterator] === 'function'
}

function loadNxExecutor(root: string, pkgJsonPath: string): Executor {
  let pluginPath: string

  try {
    pluginPath = require.resolve('@isox-sh/nx', { paths: [root] })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') {
      throw error
    }

    throw new Error('Nx executors require @isox-sh/nx. Install it in your workspace: npm install --save-dev @isox-sh/nx', { cause: error })
  }

  const { runNxExecutor } = require(pluginPath) as NxExecutorModule

  if (typeof runNxExecutor !== 'function') {
    throw new Error('Package @isox-sh/nx does not export runNxExecutor.')
  }

  return (options, context) => runNxExecutor(options, context, pkgJsonPath)
}

function loadNativeExecutor(pkg: string, pkgJsonPath: string, executorName: string, taskLogger: Logger): Executor {
  const implPath = nativeEntry(pkg, pkgJsonPath, executorName, 'implementation')!

  taskLogger.debug(`Resolved ${executorName} to ${implPath}`)
  const executorModule = require(implPath)
  const executorFn = executorModule.default ?? executorModule

  if (typeof executorFn !== 'function') {
    throw new Error(`Executor ${executorName} does not export a function.`)
  }

  return executorFn
}
