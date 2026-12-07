export { default as deploy } from './executors/deploy/deploy.executor'
export { default as serve } from './executors/serve/serve.executor'

export type { DeployOptions, FunctionTrigger } from './executors/deploy/deploy.executor'
export type { ServeOptions } from './executors/serve/serve.executor'
