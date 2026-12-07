import type { CloudRunContainerOptions, CloudRunDeployOptions } from '../options'

export interface ContainerOptions extends CloudRunContainerOptions {
  http2?: boolean
}

export interface SidecarOptions extends ContainerOptions {
  container: string
  image: string
}

export interface DeployOptions extends CloudRunDeployOptions, ContainerOptions {
  allowUnauthenticated?: boolean
  concurrency?: number | 'default'
  minInstances?: number | 'default'
  maxInstances?: number | 'default'
  timeout?: number | string
  noTraffic?: boolean
  tag?: string
  tagWithVersion?: boolean
  revisionSuffix?: string
  cpuBoost?: boolean
  ingress?: 'all' | 'internal' | 'internal-and-cloud-load-balancing'
  executionEnvironment?: 'gen1' | 'gen2'
  port?: number | 'default'
  clearLabels?: boolean
  sidecars?: SidecarOptions[]
}
