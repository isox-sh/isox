import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, realpath, symlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { test } from 'vitest'

import { fixture } from './fixture.mjs'

function stopProcess(pid) {
  try {
    process.kill(pid, 'SIGKILL')
  } catch (error) {
    if (error.code !== 'ESRCH') {
      throw error
    }
  }
}

async function serve(t, { root, projectRoot, write }, targets, args = []) {
  await write('../../isox.json', {})
  await write('project.json', {
    name: 'demo',
    targets,
  })
  const scope = join(root, 'node_modules/@isox-sh')

  await mkdir(scope, { recursive: true })
  await symlink(resolve(import.meta.dirname, '../../../dist/js'), join(scope, 'js'), process.platform === 'win32' ? 'junction' : 'dir')

  const cli = spawn(process.execPath, [resolve(import.meta.dirname, '../../../dist/cli/index.js'), 'serve', 'demo', ...args], {
    cwd: projectRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  for (const stream of [cli.stdout, cli.stderr]) {
    stream.on('data', chunk => {
      output += chunk
    })
  }

  t.onTestFinished(() => {
    if (cli.exitCode === null && cli.signalCode === null) {
      cli.kill('SIGTERM')
    }

    for (const match of output.matchAll(/NODE_START \S+ (\d+)/g)) {
      stopProcess(Number(match[1]))
    }
  })
  const closed = once(cli, 'close')

  return {
    cli,
    closed,
    output: () => output,
    async waitFor(predicate) {
      const deadline = Date.now() + 5_000

      while (!predicate(output) && cli.exitCode === null && cli.signalCode === null && Date.now() < deadline) {
        await delay(25)
      }

      assert.ok(predicate(output), output || 'No output from Isox')
    }
  }
}

test('one-shot serve runs the compiled package main with the selected build configuration and serve environment', async t => {
  const app = await fixture(t)

  app.config.compilerOptions.outDir = 'output'
  await app.write('tsconfig.local.json', app.config)
  await app.write('package.json', {
    name: 'demo',
    version: '0.0.0',
    main: './output/service.mjs',
  })
  await app.write('.env.serve', 'NODE_SERVE_FIXTURE=from-serve')
  await app.write('.env.build', 'NODE_SERVE_FIXTURE=from-build')
  await app.write('src/service.mts', `
    declare const process: {
      argv: string[]
      cwd(): string
      env: Record<string, string | undefined>
      execArgv: string[]
    }
    enum Message { Start = 'compiled' }
    console.log('APP:' + JSON.stringify([
      Message.Start, process.argv[1], process.argv[2], process.execArgv[0], process.cwd(), process.env.NODE_SERVE_FIXTURE,
    ]))
  `)

  const child = await serve(t, app, {
    build: {
      executor: '@isox-sh/js:tsc',
      options: {
        tsConfig: 'missing.json',
        generatePackageJson: true,
        watch: true,
      },
      configurations: { local: { tsConfig: 'packages/demo package/tsconfig.local.json' } },
    },
    serve: {
      executor: '@isox-sh/js:node',
      options: {
        buildTarget: 'demo:build:local',
        args: ['hello world'],
        runtimeArgs: ['--enable-source-maps'],
      }
    }
  }, ['--watch=false'])

  await child.waitFor(output => output.includes('APP:'))
  const [code] = await child.closed

  assert.equal(code, 0, child.output())
  const projectRoot = await realpath(app.projectRoot)

  assert.deepEqual(JSON.parse(child.output().match(/^APP:(.*)$/m)[1]), [
    'compiled', join(projectRoot, 'output/service.mjs'), 'hello world', '--enable-source-maps', projectRoot, 'from-serve',
  ])
})

test('one-shot serve resolves an extensionless package main and accepts commas in target names', async t => {
  const app = await fixture(t)
  await app.write('output/package.json', { main: 'index' })
  await app.write('output/index.js', 'console.log("APP: extensionless main")')

  const child = await serve(t, app, {
    'build,node': {
      executor: 'core:run-command',
      options: { command: 'node --version' },
      configurations: { local: {} },
      outputs: ['{projectRoot}/output'],
    },
    serve: {
      executor: 'js:node',
      options: {
        buildTarget: 'demo:build,node:local',
        watch: false,
      }
    }
  })

  const [code] = await child.closed
  assert.equal(code, 0, child.output())
  assert.match(child.output(), /APP: extensionless main/)
})

test('rejects commas in the build configuration while validating Node executor options', async t => {
  const app = await fixture(t)
  const child = await serve(t, app, {
    serve: {
      executor: 'js:node',
      options: { buildTarget: 'demo:build:dev,prod' }
    }
  })

  const [code] = await child.closed
  assert.equal(code, 1, child.output())
  assert.match(child.output(), /Invalid options for js:node: options\/buildTarget must match pattern/)
})

test.skipIf(process.platform === 'win32')('watch waits for a successful build, preserves the app on errors, and cleans up after restarting', async t => {
  const app = await fixture(t)
  const source = value => `
    declare const process: { pid: number }
    const version: string = ${value}
    console.log('NODE_START ' + version + ' ' + process.pid)
    setInterval(() => {}, 100)
  `

  await app.write('src/index.ts', source('0'))
  const child = await serve(t, app, {
    build: { executor: 'js:tsc' },
    serve: {
      executor: 'js:node',
      options: {
        buildTarget: 'build',
        buildTargetOptions: { pollInterval: 100 },
      }
    }
  })
  const failures = output => [...output.matchAll(/Build failed for demo/g)].length

  await child.waitFor(output => failures(output) === 1)
  assert.doesNotMatch(child.output(), /NODE_START/)
  await app.write('src/index.ts', source('"first"'))
  await child.waitFor(output => /NODE_START first \d+/.test(output))
  const firstPid = Number(child.output().match(/NODE_START first (\d+)/)[1])

  await app.write('src/index.ts', source('0'))
  await child.waitFor(output => failures(output) === 2)
  assert.doesNotThrow(() => process.kill(firstPid, 0))
  await app.write('src/index.ts', source('"second"'))
  await child.waitFor(output => /NODE_START second \d+/.test(output))
  const secondPid = Number(child.output().match(/NODE_START second (\d+)/)[1])

  assert.notEqual(secondPid, firstPid)
  assert.throws(() => process.kill(firstPid, 0), { code: 'ESRCH' })
  assert.equal([...child.output().matchAll(/NODE_START/g)].length, 2)
  child.cli.kill('SIGTERM')
  const [code] = await child.closed

  assert.equal(code, 143, child.output())
  assert.throws(() => process.kill(secondPid, 0), { code: 'ESRCH' })
})
