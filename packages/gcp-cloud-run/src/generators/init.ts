import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import { writeJson } from '@isox-sh/core'

import type { InitializerContext } from '@isox-sh/core'

interface InitOptions {
  name?: string
  project?: string
  region?: string
}

const serviceSource = `import { createServer } from 'node:http'

const port = Number(process.env['PORT'] ?? 8080)

const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
  response.end('Hello from Cloud Run\\n')
})

server.listen(port, '0.0.0.0', () => {
  console.log('Listening on port ' + port)
})
`

function defaultServiceName(projectName: string): string {
  const normalized = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const name = /^[a-z]/.test(normalized) ? normalized : `service-${normalized}`

  return name.slice(0, 49).replace(/-$/, '')
}

export default async function init(options: InitOptions, context: InitializerContext): Promise<void> {
  const { projectName, projectRoot, workspaceRoot } = context
  const workspacePath = relative(projectRoot, workspaceRoot).split(sep).join('/')
  const baseConfig = 'tsconfig.base.json'
  const packageName = defaultServiceName(projectName)

  await mkdir(dirname(projectRoot), { recursive: true })
  await mkdir(projectRoot)

  try {
    await mkdir(join(projectRoot, 'src'))
    await writeFile(join(projectRoot, 'src/index.ts'), serviceSource, { flag: 'wx' })
    await writeFile(join(projectRoot, '.gitignore'), '/dist/\n/node_modules/\n', { flag: 'wx' })
    await writeJson('package.json', {
      name: packageName,
      version: '0.0.0',
      private: true,
      type: 'module',
      main: './dist/index.js',
      engines: { node: '24.x' }
    }, context, { overwrite: false })

    await writeJson('tsconfig.json', {
      extends: `${workspacePath}/${baseConfig}`,
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        types: ['node'],
        rewriteRelativeImportExtensions: true,
        verbatimModuleSyntax: true,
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
          executor: '@isox-sh/gcp-cloud-run:build',
          cache: true,
          outputs: ['{projectRoot}/dist']
        },
        serve: {
          executor: '@isox-sh/gcp-cloud-run:serve',
          cache: false,
          options: {
            buildTarget: 'build',
            watch: true
          }
        },
        deploy: {
          executor: '@isox-sh/gcp-cloud-run:deploy',
          dependsOn: ['build'],
          cache: false,
          options: {
            name: options.name ?? packageName,
            project: options.project,
            region: options.region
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
