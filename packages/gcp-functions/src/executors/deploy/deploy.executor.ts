import { join, resolve } from 'node:path'

import { runProcess } from '@isox-sh/core'
import { booleanFlag, commandArgs, defineExecutor, flag, requireDirectory } from '@isox-sh/plugin'

import { sourcePath } from '../../function-options'

export type FunctionTrigger = 'http' | 'topic' | 'bucket' | 'resource' | 'event'

export interface DeployOptions {
  functionName?: string
  entryPoint?: string
  region: string
  project?: string
  source?: string
  /** Accepted for compatibility with existing Gen 2 configurations. */
  gen?: 2
  runtime?: string
  trigger?: FunctionTrigger
  triggerValue?: string
  triggerEvent?: string
  triggerLocation?: string
  triggerEventFilters?: Record<string, string>
  triggerEventFiltersPathPattern?: Record<string, string>
  allowUnauthenticated?: boolean
  maxInstances?: number
  minInstances?: number
  memory?: string
  cpu?: number | string
  concurrency?: number
  timeout?: number
  envVars?: Record<string, string>
  envVarsFile?: string
  secrets?: string[] | Record<string, string>
  serviceAccount?: string
  vpcConnector?: string
  ingressSettings?: 'all' | 'internal-only' | 'internal-and-gclb'
  egressSettings?: 'all' | 'private-ranges-only'
  retry?: boolean
  cloudSqlInstance?: string
}

function dictionaryValue(values: Record<string, string> | string[] = {}): string | undefined {
  const items = Array.isArray(values) ? values : Object.entries(values).map(([key, value]) => `${key}=${value}`)
  if (!items.length) {
    return undefined
  }

  if (items.every(item => !item.includes(','))) {
    return items.join(',')
  }

  let delimiter = '|'
  for (let suffix = 0; items.some(item => item.includes(delimiter)); suffix++) {
    delimiter = `|${suffix}!`
  }

  return `^${delimiter}^${items.join(delimiter)}`
}

function triggerArguments(options: DeployOptions): string[] {
  const trigger = options.trigger ?? 'http'
  const filters = dictionaryValue(options.triggerEventFilters)
  if (filters !== undefined) {
    return commandArgs(
      flag('trigger-event-filters', filters),
      flag('trigger-event-filters-path-pattern', dictionaryValue(options.triggerEventFiltersPathPattern))
    )
  }

  switch (trigger) {
    case 'http':
      return ['--trigger-http']
    case 'topic':
    case 'bucket':
      return [`--trigger-${trigger}=${options.triggerValue}`]
    case 'resource':
    case 'event':
      return [
        `--trigger-event=${options.triggerEvent}`,
        `--trigger-resource=${options.triggerValue}`
      ]
  }
}

export default defineExecutor<DeployOptions>({
  schema: join(__dirname, 'deploy.schema.json'),
  async execute(options, context) {
    const name = options.functionName ?? context.projectName
    if (options.functionName === undefined && !/^[a-zA-Z][\w-]*$/.test(name)) {
      throw new Error('The function name must start with a letter and contain only letters, digits, underscores, or hyphens.')
    }

    const { region, source: configuredSource } = options
    const remoteSource = configuredSource !== undefined && /^(?:gs|https):\/\//.test(configuredSource)
    const source = remoteSource ? configuredSource : sourcePath(configuredSource, context)
    if (!remoteSource) {
      await requireDirectory(source, 'Function deployment source')
    }

    const runtime = options.runtime === 'recommended' || options.runtime === undefined
      ? 'nodejs24'
      : options.runtime
    const envVarsFile = options.envVarsFile && resolve(context.workspaceRoot, options.envVarsFile)

    const args = commandArgs(
      ...(runtime === 'nodejs26' ? ['beta'] : []),
      'functions',
      'deploy',
      name,
      '--gen2',
      `--region=${region}`,
      `--source=${source}`,
      `--runtime=${runtime}`,
      ...triggerArguments(options),
      '--quiet',
      flag('project', options.project),
      flag('entry-point', options.entryPoint),
      flag('trigger-location', options.triggerLocation),
      options.maxInstances === 0 ? '--clear-max-instances' : flag('max-instances', options.maxInstances),
      flag('min-instances', options.minInstances),
      flag('memory', options.memory),
      flag('cpu', options.cpu),
      flag('concurrency', options.concurrency),
      flag('timeout', options.timeout === undefined ? undefined : `${options.timeout}s`),
      flag('env-vars-file', envVarsFile),
      flag('set-env-vars', dictionaryValue(options.envVars)),
      flag('set-secrets', dictionaryValue(options.secrets)),
      flag('service-account', options.serviceAccount),
      flag('vpc-connector', options.vpcConnector),
      flag('ingress-settings', options.ingressSettings),
      flag('egress-settings', options.egressSettings),
      booleanFlag('allow-unauthenticated', options.allowUnauthenticated, { negatable: true }),
      booleanFlag('retry', options.retry)
    )

    const processOptions = {
      cwd: context.workspaceRoot,
      signal: context.signal
    }
    const deployment = await runProcess('gcloud', args, processOptions)
    if (!deployment.success || !options.cloudSqlInstance) {
      return deployment
    }

    const location = [`--region=${region}`, ...(options.project ? [`--project=${options.project}`] : [])]
    let servicePath = ''
    const serviceLookup = await runProcess('gcloud', [
      'functions', 'describe', name, '--gen2', '--format=value(serviceConfig.service)', ...location
    ], {
      ...processOptions,
      onOutput(chunk, stream) {
        if (stream === 'stdout') {
          servicePath += chunk.toString()
        } else {
          process.stderr.write(chunk)
        }
      }
    })
    if (!serviceLookup.success) {
      return serviceLookup
    }

    const serviceName = /\/services\/([a-z][a-z0-9-]*)$/.exec(servicePath.trim())?.[1]
    if (!serviceName) {
      throw new Error('Function deployed, but its Cloud Run service could not be identified for the Cloud SQL attachment.')
    }

    return runProcess('gcloud', [
      'run', 'services', 'update', serviceName, `--add-cloudsql-instances=${options.cloudSqlInstance}`, ...location, '--quiet'
    ], processOptions)
  }
})
