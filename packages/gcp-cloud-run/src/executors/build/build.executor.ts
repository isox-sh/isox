import { join } from 'node:path'

import tsc from '@isox-sh/js/executors/tsc/tsc.executor.js'

import type { Executor } from '@isox-sh/core'
import type { TscOptions } from '@isox-sh/js/executors/tsc/options.js'

const build: Executor<TscOptions> = (options, context) => tsc({
  tsConfig: join(context.projectRoot, 'tsconfig.build.json'),
  generatePackageJson: true,
  ...options
}, context)

export default build
