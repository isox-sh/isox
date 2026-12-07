import { join } from 'node:path'

import { booleanFlag, commandArgs, defineExecutor, flag } from '@isox-sh/plugin'

import { deploymentName, resolveSource, runDeployment, validateContainerNames } from '../deployment'
import { assignments, containerFlags, volumeValue } from '../flags'

import type { CloudRunContainerOptions, CloudRunDeployOptions } from '../options'

export interface JobSidecarOptions extends CloudRunContainerOptions {
  container: string
  image: string
}

export interface DeployJobOptions extends CloudRunDeployOptions {
  tasks?: number
  parallelism?: number
  maxRetries?: number
  taskTimeout?: number | string
  executeNow?: boolean
  wait?: boolean
  sidecars?: JobSidecarOptions[]
}

export default defineExecutor<DeployJobOptions>({
  schema: join(__dirname, 'deploy-job.schema.json'),
  async execute(options, context) {
    if (context.signal?.aborted) {
      return { success: false }
    }

    const name = deploymentName(options.name, context.projectName)
    const sidecars = options.sidecars ?? []
    validateContainerNames(options.container, sidecars)

    const source = resolveSource(options, context)
    const jobFlags = commandArgs(
      'run',
      'jobs',
      'deploy',
      name,
      `--project=${options.project}`,
      `--region=${options.region}`,
      '--quiet',
      flag('tasks', options.tasks),
      flag('parallelism', options.parallelism),
      flag('max-retries', options.maxRetries),
      flag('task-timeout', options.taskTimeout),
      booleanFlag('execute-now', options.executeNow),
      booleanFlag('wait', options.wait),
      flag('set-cloudsql-instances', options.cloudSqlInstance),
      flag('service-account', options.serviceAccount),
      flag('vpc-connector', options.vpcConnector),
      flag('vpc-egress', options.vpcEgress),
      flag('add-volume', volumeValue(options.volumeName, 'name')),
      flag('labels', assignments(options.labels)),
    )

    const primaryFlags = containerFlags(options, context.workspaceRoot)
    const sidecarFlags = sidecars.flatMap((sidecar) => containerFlags(sidecar, context.workspaceRoot))

    return runDeployment(source, options.dryRun, context, sourcePath => commandArgs(
      ...jobFlags,
      ...primaryFlags,
      flag('source', sourcePath),
      ...sidecarFlags,
    ))
  }
})
