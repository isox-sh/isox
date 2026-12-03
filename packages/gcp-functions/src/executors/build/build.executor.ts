import { join } from 'node:path'

import tsc from '@isox-sh/js/executors/tsc/tsc.executor.js'
import { defineExecutor } from '@isox-sh/plugin'

import { frameworkPackage, frameworkVersion } from '../../function-options'

import type { AssetPattern } from '@isox-sh/js/executors/tsc/options.js'

interface BuildOptions {
  tsConfig?: string
  assets?: AssetPattern[]
  main?: string
  outputPath?: string
}

export default defineExecutor<BuildOptions>({
  schema: join(__dirname, 'build.schema.json'),
  async execute({ main, outputPath, tsConfig, assets }, context) {
    const config = tsConfig ?? join(context.projectRoot, 'tsconfig.build.json')

    if (main === undefined || outputPath === undefined) {
      return tsc({ generatePackageJson: true, tsConfig: config, assets }, context)
    }

    return tsc({
      generatePackageJson: true,
      tsConfig: config,
      assets,
      runtimePackage: {
        main,
        outputPath,
        // The buildpack starts the Framework even when the handler imports only its types.
        dependencies: { [frameworkPackage]: frameworkVersion }
      }
    }, context)
  }
})
