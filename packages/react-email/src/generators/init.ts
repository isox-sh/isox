import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import { addDepsToPackageJson, readJson, resolvePackageJson, writeJson } from '@isox-sh/core'

import type { InitializerContext, InitializerOptions, PackageJsonDeps } from '@isox-sh/core'

interface InstalledPackage {
  version: string
}

interface StarterPackage {
  starterDependencies: StarterDependencies
}

interface StarterDependencies extends PackageJsonDeps {
  dependencies: Record<string, string>
}

const welcomeEmail = `import { Body, Container, Head, Heading, Html, Text } from 'react-email'

export default function WelcomeEmail() {
  return (
    <Html lang="en">
      <Head />
      <Body>
        <Container>
          <Heading>Welcome!</Heading>
          <Text>Thanks for joining us.</Text>
        </Container>
      </Body>
    </Html>
  )
}
`

async function previewVersion(manifest: PackageJsonDeps, workspaceRoot: string, fallback: string): Promise<string | undefined> {
  const dependencies = {
    ...manifest.devDependencies,
    ...manifest.dependencies
  }
  const packageName = dependencies['react-email'] ? 'react-email' : '@react-email/ui'
  const version = dependencies[packageName] ?? fallback

  if (!/^(?:[~^])?6(?:\.\d+){0,2}$/.test(version)) {
    return undefined
  }

  if (/^6\.\d+\.\d+$/.test(version)) {
    return version
  }

  // A range can resolve to different CLI and UI releases. Match the installed package when available.
  try {
    const packageRoot = dirname(resolvePackageJson(packageName, workspaceRoot))
    const { version: installed } = await readJson<InstalledPackage>('package.json', { projectRoot: packageRoot })

    return /^6\.\d+\.\d+$/.test(installed) ? installed : version
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') {
      throw error
    }

    return version
  }
}

export default async function init(_options: InitializerOptions, context: InitializerContext): Promise<void> {
  const { projectRoot, workspaceRoot, projectName } = context
  const workspacePath = relative(workspaceRoot, projectRoot).split(sep).join('/')
  const directory = 'src/emails'
  const outputPath = `dist/${workspacePath}`
  const workspaceContext = {
    ...context,
    projectRoot: workspaceRoot
  }
  const manifest = await readJson<PackageJsonDeps>('package.json', workspaceContext).catch(error => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {} as PackageJsonDeps
    }

    throw error
  })
  const { starterDependencies } = await readJson<StarterPackage>('package.json', { projectRoot: dirname(__dirname) })
  const starterVersion = starterDependencies.dependencies['react-email']
  const uiVersion = await previewVersion(manifest, workspaceRoot, starterVersion)

  await mkdir(dirname(projectRoot), { recursive: true })
  await mkdir(projectRoot)

  try {
    await mkdir(join(projectRoot, directory), { recursive: true })
    await writeFile(join(projectRoot, directory, 'welcome.tsx'), welcomeEmail, { flag: 'wx' })
    await writeJson('tsconfig.json', {
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        jsx: 'react-jsx',
        strict: true,
        skipLibCheck: true,
        noEmit: true
      },
      include: [`${directory}/**/*.tsx`]
    }, context, { overwrite: false })
    await writeJson('project.json', {
      name: projectName,
      targets: {
        serve: {
          executor: 'react-email:serve',
          options: { directory }
        },
        export: {
          executor: 'react-email:export',
          options: {
            directory,
            outputPath
          }
        }
      }
    }, context, { overwrite: false })

    await addDepsToPackageJson({
      dependencies: {
        ...starterDependencies.dependencies,
        'react-email': uiVersion ?? starterVersion
      },
      devDependencies: {
        ...starterDependencies.devDependencies,
        ...(uiVersion ? { '@react-email/ui': uiVersion } : {})
      }
    }, workspaceContext)
  } catch (error) {
    await rm(projectRoot, {
      recursive: true,
      force: true
    })
    throw error
  }

  if (!uiVersion) {
    context.logger.info('The starter template uses React Email 6. For preview, install the UI package required by your workspace’s React Email version.')
  }

  context.logger.info('Run your package manager install to make the React Email tools available.')
}
