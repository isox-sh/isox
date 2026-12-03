import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { test } from 'vitest'

import { fixture, tsc } from './fixture.mjs'

const require = createRequire(import.meta.url)
const yarn = process.env.ISOX_TEST_YARN_PATH ?? require.resolve('@yarnpkg/cli-dist/bin/yarn.js')

test('builds a Yarn runtime package with workspace aliases, generated modules, and external dependencies', async t => {
  const root = await mkdtemp(join(tmpdir(), 'isox-standalone-workspace-'))
  const fresh = await mkdtemp(join(tmpdir(), 'isox-standalone-install-'))
  t.onTestFinished(async () => {
    await Promise.all([root, fresh].map(directory => rm(directory, {
      recursive: true,
      force: true
    })))
  })

  async function write(file, content) {
    await mkdir(join(root, file, '..'), { recursive: true })
    await writeFile(join(root, file), typeof content === 'string' ? content : JSON.stringify(content))
  }

  await write('package.json', {
    name: 'fixture-root',
    private: true,
    packageManager: 'yarn@4.18.0',
    workspaces: ['apps/*', 'libs/*'],
    dependencies: {
      '@google-cloud/functions-framework': '^5.0.5'
    }
  })
  await write('.yarnrc.yml', 'nodeLinker: node-modules\ncompressionLevel: mixed\nenableGlobalCache: false\nyarnPath: .yarn/releases/yarn.cjs\n')
  await mkdir(join(root, '.yarn/releases'), { recursive: true })
  await cp(yarn, join(root, '.yarn/releases/yarn.cjs'))
  if (process.env.ISOX_TEST_YARN_CACHE) {
    await symlink(process.env.ISOX_TEST_YARN_CACHE, join(root, '.yarn/cache'))
  }

  if (process.env.ISOX_TEST_YARN_SEED) {
    await cp(process.env.ISOX_TEST_YARN_SEED, join(root, 'yarn.lock'))
  }

  await write('tsconfig.json', {
    compilerOptions: {
      baseUrl: '.',
      moduleResolution: 'node',
      esModuleInterop: true,
      rootDirs: ['.', 'generated'],
      paths: {
        '@fixture/shared': ['libs/shared/src/index.ts'],
        '@fixture/shared/*': ['libs/shared/src/*']
      }
    },
    include: ['apps/demo/src']
  })
  await write('apps/demo/package.json', {
    name: 'fixture-demo',
    version: '1.0.0'
  })
  await write('libs/shared/package.json', {
    name: 'fixture-shared',
    version: '1.0.0',
    dependencies: { 'bignumber.js': '^11.1.5' }
  })
  await write('apps/demo/src/index.ts', `
import { render } from '@fixture/shared'
import { total } from '@fixture/shared/numbers'
export function demo(_req: unknown, res: { send(value: string): void }) { res.send(render(total)) }
`)
  await write('libs/shared/src/index.ts', "export { render } from './message.template'")
  await write('generated/libs/shared/src/message.template.ts', "export const render = (value: string) => 'TOTAL: ' + value + ' points'")
  await write('libs/shared/src/numbers.ts', "import BigNumber from 'bignumber.js'; export const total = new BigNumber('0.1').plus('0.2').toString()")
  await write('apps/demo/src/banner.txt', 'copied asset')
  const env = {
    ...process.env,
    YARN_ENABLE_SCRIPTS: '0',
    ...(process.env.ISOX_TEST_YARN_CACHE ? {
      YARN_ENABLE_NETWORK: '0',
      YARN_CACHE_FOLDER: process.env.ISOX_TEST_YARN_CACHE,
      YARN_ENABLE_IMMUTABLE_CACHE: '1'
    } : {})
  }
  function install(cwd, args, overrides = {}) {
    const result = spawnSync(process.execPath, [yarn, 'install', ...args], {
      cwd,
      env: {
        ...env,
        ...overrides
      },
      encoding: 'utf8'
    })
    assert.equal(result.status, 0, result.stdout + result.stderr)
  }

  // The fixture starts without a lockfile. The deployment install below is immutable.
  install(root, [], { YARN_ENABLE_IMMUTABLE_INSTALLS: '0' })

  const output = join(root, 'dist/demo')
  const command = {
    executor: 'fixture:build',
    outputs: ['{workspaceRoot}/dist/demo']
  }
  const project = {
    root: 'apps/demo',
    name: 'demo'
  }
  const options = {
    tsConfig: 'tsconfig.json',
    assets: [{
      input: 'apps/demo/src',
      glob: 'banner.txt'
    }],
    runtimePackage: {
      main: 'apps/demo/src/index.ts',
      outputPath: 'dist/demo',
      dependencies: { '@google-cloud/functions-framework': '^5.0.5' }
    }
  }
  const context = {
    workspaceRoot: root,
    projectRoot: join(root, project.root),
    projectName: 'demo',
    project,
    commandName: 'build',
    command,
    workspace: { projects: { demo: project } },
    logger: console,
  }

  assert.deepEqual(await tsc(options, context), { success: true })
  assert.equal(await readFile(join(output, 'banner.txt'), 'utf8'), 'copied asset')
  const manifest = JSON.parse(await readFile(join(output, 'package.json'), 'utf8'))
  assert.equal(manifest.main, './apps/demo/src/index.js')
  assert.equal(manifest.packageManager, 'yarn@4.18.0')
  assert.equal(manifest.dependencies['bignumber.js'], '^11.1.5')
  assert.equal(manifest.dependencies['@fixture/shared'], undefined)

  await cp(output, fresh, { recursive: true })
  const lock = await readFile(join(fresh, 'yarn.lock'))
  install(fresh, ['--immutable'])
  assert.deepEqual(await readFile(join(fresh, 'yarn.lock')), lock)

  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const { port } = listener.address()
  listener.close()
  await once(listener, 'close')

  const server = spawn(process.execPath, [
    join(fresh, 'node_modules/@google-cloud/functions-framework/build/src/main.js'),
    '--target=demo',
    '--port=' + port
  ], {
    cwd: fresh,
    env: {
      ...process.env,
      NODE_OPTIONS: '',
      NODE_PATH: ''
    }
  })
  const closed = once(server, 'close')
  let outputLog = ''
  server.stdout.on('data', chunk => {
    outputLog += chunk
  })
  server.stderr.on('data', chunk => {
    outputLog += chunk
  })

  try {
    let response
    for (let attempt = 0; attempt < 50 && server.exitCode === null; attempt++) {
      response = await fetch('http://127.0.0.1:' + port, { signal: AbortSignal.timeout(200) }).catch(() => undefined)
      if (response) {
        break
      }

      await sleep(100)
    }

    assert.ok(response?.ok, outputLog)
    assert.equal(await response.text(), 'TOTAL: 0.3 points')
  } finally {
    server.kill('SIGTERM')
    await closed
  }
}, 60_000)

async function localRuntimePackage(t) {
  const { root, projectRoot, context, write } = await fixture(t)
  const output = join(root, 'dist/demo')

  const build = () => tsc({
    runtimePackage: {
      main: relative(root, join(projectRoot, 'src/index.ts')),
      outputPath: 'dist/demo'
    }
  }, {
    ...context,
    command: { outputs: ['{workspaceRoot}/dist/demo'] }
  })

  return {
    build,
    output,
    projectRoot,
    root,
    write
  }
}

test('standalone builds honor the shared TypeScript output claim', async t => {
  const { build, output, root } = await localRuntimePackage(t)
  const directory = join(root, '.isox', 'tsc')
  const claim = join(directory, 'other.json.claim')
  const project = join(root, 'other')
  await mkdir(directory, { recursive: true })
  await writeFile(claim, JSON.stringify({
    version: 1,
    project,
    config: join(project, 'tsconfig.json'),
    roots: [join(output, 'app')],
    files: {}
  }))

  await assert.rejects(build, /overlaps TypeScript output owned by/)
  await rm(claim)
  assert.deepEqual(await build(), { success: true })
})

test('unsupported standalone modules leave the previous artifact usable', async t => {
  const { build, output, projectRoot, write } = await localRuntimePackage(t)
  assert.deepEqual(await build(), { success: true })

  const manifest = join(projectRoot, 'package.json')
  await write('package.json', { type: 'module' })
  await assert.rejects(build, /require a CommonJS entry/)

  await rm(manifest)
  await write('src/index.ts', 'export const load = (name: string) => import(name)')
  await assert.rejects(build, /require literal module specifiers/)

  const artifact = require(join(output, 'package.json'))
  assert.equal(require(join(output, artifact.main)).answer, 42)
})
