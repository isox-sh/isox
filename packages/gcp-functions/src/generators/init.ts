import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import { writeJson } from '@isox-sh/core'

import { frameworkPackage, frameworkVersion } from '../function-options'

import type { InitializerContext } from '@isox-sh/core'

interface InitOptions {
  functionName?: string
  region?: string
  project?: string
  runtime?: string
  port?: number
}

const functionSource = `import type { HttpFunction } from '@google-cloud/functions-framework'

export const handler: HttpFunction = (_request, response) => {
  response.status(200).send('Hello from Cloud Functions')
}
`

function defaultFunctionName(projectName: string): string {
  const normalized = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  return (/^[a-z]/.test(normalized) ? normalized : `function-${normalized}`).slice(0, 63).replace(/-$/, '')
}

export default async function init(options: InitOptions, context: InitializerContext): Promise<void> {
  const { projectName, projectRoot, workspaceRoot } = context
  const projectPath = relative(workspaceRoot, projectRoot).split(sep).join('/')
  const packageName = defaultFunctionName(projectName)
  const workspacePath = relative(projectRoot, workspaceRoot).split(sep).join('/')
  const baseConfig = 'tsconfig.base.json'

  await mkdir(dirname(projectRoot), { recursive: true })
  await mkdir(projectRoot)

  try {
    await mkdir(join(projectRoot, 'src'))
    await writeFile(join(projectRoot, 'src/index.ts'), functionSource, { flag: 'wx' })
    await writeFile(join(projectRoot, '.gitignore'), '/dist/\n/node_modules/\n', { flag: 'wx' })

    await writeJson('package.json', {
      name: packageName,
      version: '0.0.0',
      private: true,
      type: 'commonjs',
      dependencies: { [frameworkPackage]: frameworkVersion }
    }, context, { overwrite: false })

    await writeJson('tsconfig.json', {
      extends: `${workspacePath}/${baseConfig}`,
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        rewriteRelativeImportExtensions: true,
        noEmit: true,
        composite: false,
        rootDir: workspacePath
      },
      include: ['src/**/*.ts']
    }, context, { overwrite: false })

    await writeJson('tsconfig.build.json', {
      extends: './tsconfig.json',
      compilerOptions: {
        noEmit: false,
        emitDeclarationOnly: false,
        rootDir: './src',
        outDir: './dist'
      }
    }, context, { overwrite: false })

    await writeJson('project.json', {
      name: projectName,
      targets: {
        build: {
          executor: '@isox-sh/gcp-functions:build',
          outputs: ['{projectRoot}/dist'],
          cache: true,
          options: {
            main: `${projectPath}/src/index.ts`,
            outputPath: `${projectPath}/dist`
          }
        },
        serve: {
          executor: '@isox-sh/gcp-functions:serve',
          dependsOn: ['build'],
          cache: false,
          options: { port: options.port ?? 8080 }
        },
        deploy: {
          executor: '@isox-sh/gcp-functions:deploy',
          dependsOn: ['build'],
          cache: false,
          options: {
            functionName: options.functionName ?? packageName,
            entryPoint: 'handler',
            trigger: 'http',
            region: options.region,
            project: options.project,
            runtime: options.runtime
          }
        }
      }
    }, context, { overwrite: false })

    if (!existsSync(join(workspaceRoot, baseConfig))) {
      await writeJson(baseConfig, {
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          skipLibCheck: true
        }
      }, {
        ...context,
        projectRoot: workspaceRoot
      }, { overwrite: false }).catch(error => {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
          throw error
        }
      })
    }
  } catch (error) {
    await rm(projectRoot, {
      force: true,
      recursive: true
    })
    throw error
  }
}
