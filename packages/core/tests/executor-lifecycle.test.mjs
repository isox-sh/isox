import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { test, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createLogger, LogLevels, runExecutor } = require('../../../dist/core')

async function fixture(t, source) {
  const root = await mkdtemp(join(tmpdir(), 'isox lifecycle '))

  t.onTestFinished(() => rm(root, {
    recursive: true,
    force: true
  }))
  const write = async (file, value) => {
    const path = join(root, file)

    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, typeof value === 'string' ? value : JSON.stringify(value))
  }

  await write('isox.json', {})
  await write('node_modules/@fixture/plugin/package.json', { executors: './executors.json' })
  await write('node_modules/@fixture/plugin/executors.json', { executors: { build: { implementation: './build.cjs' } } })
  await write('node_modules/@fixture/plugin/build.cjs', source)
  const workspace = {
    projects: {
      demo: {
        name: 'demo',
        root: '.',
        targets: { build: { executor: '@fixture/plugin:build' } }
      }
    }
  }
  const logs = []
  const logger = createLogger({
    level: LogLevels.debug,
    reporters: [{ log: entry => logs.push(entry) }]
  })

  return {
    root,
    workspace,
    logs,
    logger
  }
}

test('continuous builds can fail and recover without final completion logging', async t => {
  const { root, workspace, logs, logger } = await fixture(t, `module.exports = async function* () {
    yield { success: false, continuous: true }
    yield { success: true, continuous: true }
  }`)

  await runExecutor(workspace, 'demo', 'build', root, logger)
  assert.equal(logs.filter(entry => entry.type === 'error').length, 1)
  assert.ok(logs.some(entry => entry.type === 'success' && entry.args[0].includes('Watching for changes')))
  assert.ok(logs.every(entry => !entry.args[0].includes('Successfully completed')))
})

test('passes cancellation to native executors and closes the stream', async t => {
  const { root, workspace, logger } = await fixture(t, `module.exports = async function* (_, context) {
    try {
      if (!context.signal.aborted) await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }))
    } finally { require('node:fs').writeFileSync(require('node:path').join(context.workspaceRoot, 'closed'), 'yes') }
  }`)
  const controller = new AbortController()
  const running = runExecutor(workspace, 'demo', 'build', root, logger, undefined, controller.signal)

  controller.abort()
  await running
  assert.equal(await readFile(join(root, 'closed'), 'utf8'), 'yes')
})

test('ordinary failed streams still stop and run iterator cleanup', async t => {
  const { root, workspace, logger } = await fixture(t, `module.exports = async function* (_, context) {
    try { yield { success: false } }
    finally { require('node:fs').writeFileSync(require('node:path').join(context.workspaceRoot, 'closed'), 'yes') }
  }`)

  await assert.rejects(runExecutor(workspace, 'demo', 'build', root, logger), /Task failed for demo/)
  assert.equal(await readFile(join(root, 'closed'), 'utf8'), 'yes')
})

test('cancelled streams close without reporting a task failure or completion', async t => {
  const { root, workspace, logger, logs } = await fixture(t, `module.exports = async function* (_, context) {
    try {
      if (!context.signal.aborted) await new Promise(resolve => context.signal.addEventListener('abort', resolve, { once: true }))
      yield { success: false }
      throw new Error('A cancelled stream must not be resumed')
    } finally { require('node:fs').writeFileSync(require('node:path').join(context.workspaceRoot, 'closed'), 'yes') }
  }`)
  const controller = new AbortController()
  const running = runExecutor(workspace, 'demo', 'build', root, logger, undefined, controller.signal)

  controller.abort()
  await running
  assert.equal(await readFile(join(root, 'closed'), 'utf8'), 'yes')
  assert.ok(logs.every(entry => entry.type !== 'error' && entry.type !== 'success'))
})

for (const iterable of [false, true]) {
  for (const api of ['timer', 'throwIfAborted']) {
    test(`cancelled ${iterable ? 'streams' : 'promises'} accept ${api} cancellation and finish cleanup`, async t => {
      const { root, workspace, logger, logs } = await fixture(t, `module.exports = async function${iterable ? '*' : ''} (_, context) {
        try {
          ${api === 'timer'
            ? "await require('node:timers/promises').setTimeout(60_000, undefined, { signal: context.signal })"
            : 'context.signal.throwIfAborted()'}
          ${iterable ? 'yield' : 'return'} { success: true }
        } finally { require('node:fs').writeFileSync(require('node:path').join(context.workspaceRoot, 'closed'), 'yes') }
      }`)
      const controller = new AbortController()

      controller.abort(new Error('Stopped by caller'))
      await runExecutor(workspace, 'demo', 'build', root, logger, undefined, controller.signal)
      assert.equal(await readFile(join(root, 'closed'), 'utf8'), 'yes')
      assert.ok(logs.every(entry => entry.type !== 'error' && entry.type !== 'success'))
    })
  }
}

test('cancellation does not suppress an unrelated executor failure', async t => {
  const { root, workspace, logger } = await fixture(t, `module.exports = async () => {
    throw new Error('Cleanup failed')
  }`)
  const controller = new AbortController()

  controller.abort()
  await assert.rejects(runExecutor(workspace, 'demo', 'build', root, logger, undefined, controller.signal), /Cleanup failed/)
})

test('an AbortError still fails the task when its signal has not been cancelled', async t => {
  const { root, workspace, logger } = await fixture(t, `module.exports = async () => {
    throw new DOMException('Independent operation aborted', 'AbortError')
  }`)

  await assert.rejects(runExecutor(workspace, 'demo', 'build', root, logger, undefined, new AbortController().signal), /Independent operation aborted/)
})

test('native child processes are terminated on cancellation even when they ignore SIGTERM', async t => {
  const { root } = await fixture(t, 'module.exports = () => ({ success: true })')
  const { runProcess } = require('../../../dist/core')

  await writeFile(join(root, 'child.cjs'), `
    require('node:fs').writeFileSync('ready', String(process.pid))
    process.on('SIGTERM', () => {})
    setInterval(() => {}, 100)
  `)
  const controller = new AbortController()

  t.onTestFinished(() => controller.abort())
  const running = runProcess(process.execPath, ['child.cjs'], {
    cwd: root,
    signal: controller.signal
  })
  const deadline = Date.now() + 5_000
  let pid

  while (!pid && Date.now() < deadline) {
    try {
      pid = Number(await readFile(join(root, 'ready'), 'utf8'))
    } catch {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  }

  assert.ok(pid, 'child did not start')
  controller.abort()
  assert.deepEqual(await running, { success: false })
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
})

test.skipIf(process.platform === 'win32')('descendants retain their cleanup grace period after a launcher exits', async t => {
  const { root } = await fixture(t, 'module.exports = () => ({ success: true })')
  const { runProcess } = require('../../../dist/core')

  await writeFile(join(root, 'launcher.cjs'), `
    require('node:child_process').spawn(process.execPath, ['worker.cjs'], { stdio: 'ignore' })
    setInterval(() => {}, 100)
  `)
  await writeFile(join(root, 'worker.cjs'), `
    const fs = require('node:fs')
    process.on('SIGTERM', () => setTimeout(() => {
      fs.writeFileSync('cleaned', 'yes')
      process.exit(0)
    }, 200))
    fs.writeFileSync('ready', String(process.pid))
    setInterval(() => {}, 100)
  `)
  const controller = new AbortController()

  t.onTestFinished(() => controller.abort())
  const running = runProcess(process.execPath, ['launcher.cjs'], {
    cwd: root,
    signal: controller.signal
  })
  const waitFor = async file => {
    const deadline = Date.now() + 5_000

    while (Date.now() < deadline) {
      try {
        return await readFile(join(root, file), 'utf8')
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw error
        }
      }

      await new Promise(resolve => setTimeout(resolve, 20))
    }

    assert.fail(`Timed out waiting for ${file}`)
  }

  await waitFor('ready')
  controller.abort()
  assert.deepEqual(await running, { success: false })
  assert.equal(await waitFor('cleaned'), 'yes')
})

test.skipIf(process.platform === 'win32')('cancellation finishes before the deadline when descendants exit', async () => {
  const { handleProcessCancellation } = require('../../../dist/core')
  const controller = new AbortController()
  let groupExited = false
  const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
    if (groupExited) {
      throw Object.assign(new Error('Process group has exited'), { code: 'ESRCH' })
    }

    return true
  })
  vi.useFakeTimers()

  try {
    const cleanup = handleProcessCancellation({ pid: 1234 }, controller.signal, assert.fail, 2_000)
    let finished = false
    void cleanup.finished.then(() => {
      finished = true
    })
    controller.abort()
    cleanup()
    await vi.advanceTimersByTimeAsync(100)
    assert.equal(finished, false)

    groupExited = true
    await vi.advanceTimersByTimeAsync(100)
    assert.equal(finished, true)
    assert.equal(vi.getTimerCount(), 0)
    assert.deepEqual(kill.mock.calls.filter(([, signal]) => signal !== 0), [[-1234, 'SIGTERM']])
  } finally {
    vi.useRealTimers()
    kill.mockRestore()
  }
})

test('shell command cancellation stops descendants as well as the shell', async t => {
  const { root, workspace, logger } = await fixture(t, 'module.exports = () => ({ success: true })')

  workspace.projects.demo.targets.build = {
    executor: 'core:run-command',
    options: { command: 'node launcher.cjs' },
  }
  await writeFile(join(root, 'launcher.cjs'), `
    require('node:child_process').spawn(process.execPath, ['child.cjs'], { stdio: 'ignore' })
    setInterval(() => {}, 100)
  `)
  await writeFile(join(root, 'child.cjs'), `
    process.on('SIGTERM', () => {})
    const fs = require('node:fs')
    fs.writeFileSync('heartbeat', 'ready')
    setInterval(() => fs.writeFileSync('heartbeat', String(Date.now())), 50)
  `)
  const controller = new AbortController()

  t.onTestFinished(() => controller.abort())
  const running = runExecutor(workspace, 'demo', 'build', root, logger, undefined, controller.signal)
  const deadline = Date.now() + 5_000
  let ready = false

  while (!ready && Date.now() < deadline) {
    try {
      ready = Boolean(await readFile(join(root, 'heartbeat'), 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error
      }
    }

    await new Promise(resolve => setTimeout(resolve, 25))
  }

  assert.ok(ready, 'shell descendant did not start')
  controller.abort()
  await running
  // Completion must include forced termination of uncooperative descendants.
  const heartbeat = await readFile(join(root, 'heartbeat'), 'utf8')

  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(await readFile(join(root, 'heartbeat'), 'utf8'), heartbeat)
})

for (const [source, expected, failure] of [
  ['module.exports = async () => ({ success: true })', 'success', undefined],
  ['module.exports = async () => ({ success: false })', 'error', /Task failed/],
  ['module.exports = async () => { throw new Error("Executor crashed") }', 'error', /Executor crashed/],
  ['module.exports = async function* () {}', 'error', /returned no results/],
]) {
  test(`command progress settles as ${expected} and cleans up: ${source}`, async t => {
    const { root, workspace } = await fixture(t, source)
    const events = []
    const taskLogger = createLogger({
      reporters: [{
        log: entry => events.push(entry.type),
        progress: entry => {
          assert.match(entry.args[0], /^Running @fixture\/plugin:build for demo/)
          events.push('running')

          return () => {
            events.push('stopped')
          }
        }
      }]
    })
    const running = runExecutor(workspace, 'demo', 'build', root, taskLogger)

    if (failure) {
      await assert.rejects(running, failure)
    } else {
      await running
    }

    assert.deepEqual(events, ['running', 'stopped', expected])
  })
}

test('watch and cancelled commands stop the running indicator before reporting their state', async t => {
  for (const cancelled of [false, true]) {
    const { root, workspace } = await fixture(t, cancelled
      ? 'module.exports = async (_, context) => { context.signal.throwIfAborted() }'
      : 'module.exports = async function* () { yield { success: false, continuous: true }; yield { success: true, continuous: true } }')
    const events = []
    const taskLogger = createLogger({
      reporters: [{
        log: entry => events.push(entry.type),
        progress: () => {
          events.push('running')

          return () => {
            events.push('stopped')
          }
        }
      }]
    })

    await runExecutor(workspace, 'demo', 'build', root, taskLogger, undefined, cancelled ? AbortSignal.abort() : undefined)
    assert.deepEqual(events, cancelled ? ['running', 'stopped', 'warn'] : ['running', 'stopped', 'error', 'success'])
  }
})

for (const exitCode of [0, 1]) {
  test(`noninteractive children keep progress animated while quiet and preserve both output streams (exit ${exitCode})`, async t => {
    const { root } = await fixture(t, 'module.exports = () => ({ success: true })')
    const { runProcess } = require('../../../dist/core')
    const { captureOutput } = require('../../../dist/core/cache/output')
    let progress = ''
    const taskLogger = createLogger({
      colors: false,
      stdout: {
        isTTY: true,
        write: chunk => {
          progress += chunk
        }
      }
    })

    vi.stubEnv('TERM', 'xterm')
    vi.stubEnv('CI', '')
    vi.stubEnv('ISOX_PROGRESS', '')
    const stop = taskLogger.progress('Running a quiet tool')

    try {
      const output = await captureOutput(async () => {
        const result = await runProcess(process.execPath, ['-e', `
          setTimeout(() => {
            process.stdout.write('child stdout')
            process.stderr.write('child stderr')
            process.exitCode = ${exitCode}
          }, 250)
        `], {
          cwd: root,
          output: 'pipe'
        })

        assert.equal(result.success, exitCode === 0)
      })

      assert.match(progress, /⠙ Running a quiet tool/)
      assert.ok(progress.indexOf('⠙') < progress.indexOf('INFO Running a quiet tool'))
      for (const stream of ['stdout', 'stderr']) {
        const text = output.chunks.filter(chunk => chunk.stream === stream).map(chunk => Buffer.from(chunk.data, 'base64').toString()).join('')

        assert.equal(text, `child ${stream}`)
      }
    } finally {
      stop()
      vi.unstubAllEnvs()
    }
  })
}

test('overlapping core API calls scope process.env to each task and its children', async t => {
  const { root, workspace, logger } = await fixture(t, `module.exports = async (_, ctx) => {
      await new Promise(resolve => setImmediate(resolve))
      const assert = require('node:assert/strict')
      assert.equal(process.env.ISOX_TEST_PROJECT, ctx.projectName)
      assert.equal(process.env.ISOX_TEST_HOST_ONLY, 'deployed')
      assert.equal(process.env.ISOX_TEST_ABSENT, undefined)
      const { writeFileSync } = require('node:fs')
      const { join } = require('node:path')
      const execFile = require('node:util').promisify(require('node:child_process').execFile)
      const { stdout } = await execFile(process.execPath, ['-p', 'process.env.ISOX_TEST_PROJECT'])
      writeFileSync(join(ctx.projectRoot, 'result'), [process.env.ISOX_TEST_PROJECT, stdout.trim()].join(','))
      return { success: ctx.projectName !== 'broken' }
    }`)
  vi.stubEnv('ISOX_TEST_HOST_ONLY', 'deployed')
  vi.stubEnv('ISOX_TEST_PROJECT', undefined)
  vi.stubEnv('ISOX_TEST_ABSENT', undefined)
  t.onTestFinished(() => vi.unstubAllEnvs())
  const names = ['first', 'broken']
  for (const name of names) {
    workspace.projects[name] = {
      ...workspace.projects.demo,
      name,
      root: name
    }
    await mkdir(join(root, name))
    await writeFile(join(root, name, '.env'), `ISOX_TEST_PROJECT=${name}`)
  }

  await Promise.all([
    runExecutor(workspace, 'first', 'build', root, logger),
    assert.rejects(runExecutor(workspace, 'broken', 'build', root, logger), /Task failed for broken/)
  ])
  for (const name of names) {
    assert.equal(await readFile(join(root, name, 'result'), 'utf8'), [name, name].join(','))
  }

  assert.equal(process.env.ISOX_TEST_PROJECT, undefined)
})

test('a cancelled waiter completes while the active environment is still in use', async t => {
  const { root } = await fixture(t, '')
  const { withTaskEnvironment } = require('../../../dist/core/executor/environment')
  const context = {
    projectRoot: root,
    workspaceRoot: root,
    commandName: 'build'
  }
  const active = Promise.withResolvers()
  const release = Promise.withResolvers()
  const first = withTaskEnvironment(context, () => {
    active.resolve()

    return release.promise
  })
  await active.promise
  const controller = new AbortController()

  try {
    const waiting = withTaskEnvironment({
      ...context,
      signal: controller.signal
    }, () => assert.fail('cancelled executor started'))
    controller.abort()
    await waiting
  } finally {
    release.resolve()
    await first
  }
})

test('nested failure waits for children before restoring the environment', async t => {
  const { root } = await fixture(t, '')
  const { withTaskEnvironment } = require('../../../dist/core/executor/environment')
  vi.stubEnv('ISOX_TEST_NESTED', undefined)
  t.onTestFinished(() => vi.unstubAllEnvs())
  const run = (commandName, execute) => withTaskEnvironment({
    projectRoot: root,
    workspaceRoot: root,
    commandName
  }, execute)
  await writeFile(join(root, '.env.outer'), 'ISOX_TEST_NESTED=outer')
  await writeFile(join(root, '.env.slow'), 'ISOX_TEST_NESTED=slow')
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  let outerSettled = false
  let child
  const rejected = assert.rejects(run('outer', async () => {
    const failure = run('fail', () => {
      throw new Error('failed')
    })
    child = run('slow', async () => {
      started.resolve()
      await release.promise
      assert.equal(process.env.ISOX_TEST_NESTED, 'slow')
    })
    await Promise.all([failure, child])
  }), /failed/).finally(() => {
    outerSettled = true
  })

  try {
    await Promise.race([started.promise, rejected])
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(outerSettled, false)
    assert.equal(process.env.ISOX_TEST_NESTED, 'slow')
  } finally {
    release.resolve()
    await Promise.all([rejected, child])
  }

  assert.equal(process.env.ISOX_TEST_NESTED, undefined)
})

test('dotenv resolves forward references and terminates circular references', async t => {
  for (const name of ['ISOX_TEST_FORWARD', 'ISOX_TEST_LATER', 'ISOX_TEST_CYCLE', 'ISOX_TEST_PAIR']) {
    vi.stubEnv(name, undefined)
  }

  t.onTestFinished(() => vi.unstubAllEnvs())
  const { root, workspace, logger } = await fixture(t, `module.exports = () => {
    const assert = require('node:assert/strict')
    assert.equal(process.env.ISOX_TEST_FORWARD, 'prefix/value')
    assert.equal(process.env.ISOX_TEST_CYCLE, 'prefix/fallback')
    return { success: true }
  }`)
  await writeFile(join(root, '.env'), [
    'ISOX_TEST_FORWARD=prefix/${ISOX_TEST_LATER}',
    'ISOX_TEST_LATER=value',
    'ISOX_TEST_CYCLE=prefix/${ISOX_TEST_PAIR}',
    'ISOX_TEST_PAIR=${ISOX_TEST_CYCLE:-fallback}'
  ].join('\n'))
  await runExecutor(workspace, 'demo', 'build', root, logger)
})

test('unreadable target env files fail before the executor starts', async t => {
  const { root, workspace, logger } = await fixture(t, `module.exports = (_, ctx) => {
    require('node:fs').writeFileSync(require('node:path').join(ctx.workspaceRoot, 'started'), '')
    return { success: true }
  }`)
  await mkdir(join(root, '.env.build'))
  await assert.rejects(runExecutor(workspace, 'demo', 'build', root, logger), { code: 'EISDIR' })
  await assert.rejects(readFile(join(root, 'started')), { code: 'ENOENT' })
})
