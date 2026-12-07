import { join } from 'node:path'

import { readJson } from '@isox-sh/core'
import { booleanFlag, commandArgs, defineExecutor, flag } from '@isox-sh/plugin'

import { deploymentName, resolveSource, runDeployment, validateContainerNames } from '../deployment'
import { assignments, containerFlags, volumeValue } from '../flags'

import type { ContainerOptions, DeployOptions } from './options'
import type { ExecutorContext } from '@isox-sh/core'

interface PackageVersion {
  version?: string
}

function serviceContainerFlags(
  options: ContainerOptions,
  workspaceRoot: string,
  port?: DeployOptions['port'],
): string[] {
  return containerFlags(
    options,
    workspaceRoot,
    flag('port', port),
    booleanFlag('use-http2', options.http2, { negatable: true }),
  )
}

async function versionTag(context: ExecutorContext): Promise<string> {
  const manifest = await readJson<PackageVersion>('package.json', context)
  if (typeof manifest?.version !== 'string' || !manifest.version.trim()) {
    throw new Error('Cloud Run tagWithVersion requires a version in the project package.json.')
  }

  const version = manifest.version.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+$/, '')

  return `v${version}`
}

export default defineExecutor<DeployOptions>({
  schema: join(__dirname, 'deploy.schema.json'),
  async execute(options, context) {
    if (context.signal?.aborted) {
      return { success: false }
    }

    const name = deploymentName(options.name, context.projectName)
    const sidecars = options.sidecars ?? []
    validateContainerNames(options.container, sidecars)

    const source = resolveSource(options, context)
    const tag = options.tagWithVersion ? await versionTag(context) : options.tag
    const serviceFlags = commandArgs(
      'run',
      'deploy',
      name,
      `--project=${options.project}`,
      `--region=${options.region}`,
      '--quiet',
      booleanFlag('allow-unauthenticated', options.allowUnauthenticated, { negatable: true }),
      flag('concurrency', options.concurrency),
      flag('min-instances', options.minInstances),
      flag('max-instances', options.maxInstances),
      flag('timeout', options.timeout),
      booleanFlag('no-traffic', options.noTraffic),
      flag('tag', tag),
      flag('revision-suffix', options.revisionSuffix),
      flag('add-cloudsql-instances', options.cloudSqlInstance),
      flag('service-account', options.serviceAccount),
      booleanFlag('cpu-boost', options.cpuBoost, { negatable: true }),
      flag('ingress', options.ingress),
      flag('execution-environment', options.executionEnvironment),
      flag('vpc-connector', options.vpcConnector),
      flag('vpc-egress', options.vpcEgress),
      flag('add-volume', volumeValue(options.volumeName, 'name')),
      booleanFlag('clear-labels', options.clearLabels),
      flag('labels', assignments(options.labels)),
    )

    const primaryFlags = serviceContainerFlags(options, context.workspaceRoot, options.port)
    const sidecarFlags = sidecars.flatMap(sidecar => serviceContainerFlags(sidecar, context.workspaceRoot))

    return runDeployment(source, options.dryRun, context, sourcePath => commandArgs(
      ...serviceFlags,
      ...primaryFlags,
      flag('source', sourcePath),
      ...sidecarFlags,
    ))
  }
})
