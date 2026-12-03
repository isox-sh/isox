import { join } from 'node:path'

import tsc from '@isox-sh/js/executors/tsc/tsc.executor.js'
import { defineExecutor } from '@isox-sh/plugin'

import type { AssetPattern } from '@isox-sh/js/executors/tsc/options.js'

interface BuildOptions {
  tsConfig?: string
  assets?: AssetPattern[]
}

export default defineExecutor<BuildOptions>({
  schema: join(__dirname, 'build.schema.json'),
  execute({ tsConfig, assets }, context) {
    return tsc({
      generatePackageJson: true,
      tsConfig: tsConfig ?? join(context.projectRoot, 'tsconfig.build.json'),
      assets
    }, context)
  }
})
