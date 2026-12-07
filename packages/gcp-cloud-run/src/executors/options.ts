type Assignments = Record<string, string> | string[]

export interface CloudRunContainerOptions {
  container?: string
  image?: string
  args?: string | string[]
  command?: string | string[]
  cpu?: string | number
  dependsOn?: string[]
  memory?: string
  clearEnvVars?: boolean
  envVarsFile?: string
  envVars?: Record<string, string>
  secrets?: Assignments
  volumeMount?: string
}

export interface CloudRunDeployOptions extends CloudRunContainerOptions {
  project: string
  region: string
  name?: string
  source?: string
  buildTarget?: string
  dockerFile?: string
  cloudSqlInstance?: string
  serviceAccount?: string
  vpcConnector?: string
  vpcEgress?: 'all-traffic' | 'private-ranges-only'
  volumeName?: string
  labels?: Assignments
  dryRun?: boolean
}
