import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, test, vi } from 'vitest'

import { dependencyCache } from '../actions/setup-workspace/dependency-cache.mjs'
import { detectPackageManager } from '../actions/shared/package-manager.mjs'
import { cliContext, runCli } from '../actions/shared/runtime.mjs'

vi.mock('node:child_process', () => ({
  execFileSync: vi.fn(),
  spawn: vi.fn()
}))

const platform = Object.getOwnPropertyDescriptor(process, 'platform')
const context = {
  cwd: '/workspace',
  command: process.execPath,
  args: ['/workspace/isox.mjs']
}

afterEach(() => {
  Object.defineProperty(process, 'platform', platform)
  vi.resetAllMocks()
  vi.unstubAllEnvs()
})

async function workspace(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'isox-action-runtime-'))

  t.onTestFinished(() => rm(cwd, {
    recursive: true,
    force: true
  }))

  return cwd
}

test('detects the package manager from a declaration or lockfile', async t => {
  const cwd = await workspace(t)
  const manifest = join(cwd, 'package.json')
  const yarnLock = join(cwd, 'yarn.lock')

  assert.deepEqual(detectPackageManager(cwd), { name: 'npm' })
  await writeFile(yarnLock, '# yarn lockfile v1\n')
  assert.deepEqual(detectPackageManager(cwd), {
    name: 'yarn',
    corepackFallback: 'yarn@1'
  })
  await writeFile(yarnLock, '__metadata:\n  version: 10\n')
  assert.deepEqual(detectPackageManager(cwd), {
    name: 'yarn',
    corepackFallback: 'yarn@stable'
  })

  await writeFile(join(cwd, 'pnpm-lock.yaml'), '')
  assert.throws(() => detectPackageManager(cwd), /multiple package managers/)
  await writeFile(manifest, '{"packageManager":"pnpm@12.15.0"}')
  assert.deepEqual(detectPackageManager(cwd), { name: 'pnpm' })
})

test('uses devEngines package manager alternatives before falling back to lockfile detection', async t => {
  const cwd = await workspace(t)
  const manifest = join(cwd, 'package.json')
  const declare = (packageManager, extra = {}) => writeFile(manifest, JSON.stringify({
    ...extra,
    devEngines: { packageManager }
  }))

  await writeFile(join(cwd, 'yarn.lock'), '')
  await writeFile(join(cwd, 'pnpm-lock.yaml'), '')

  await declare({ name: 'pnpm' })
  assert.deepEqual(detectPackageManager(cwd), { name: 'pnpm' })

  const npm = { name: 'npm' }
  const pnpm = { name: 'pnpm' }
  await declare([npm])
  assert.deepEqual(detectPackageManager(cwd), { name: 'npm' })

  await declare([npm, pnpm])
  assert.deepEqual(detectPackageManager(cwd), { name: 'pnpm' })

  await writeFile(join(cwd, 'package-lock.json'), '')
  assert.throws(() => detectPackageManager(cwd), /Declared multiple package managers in devEngines/)

  await declare([npm, pnpm], { packageManager: 'yarn@4.17.0' })
  assert.deepEqual(detectPackageManager(cwd), { name: 'yarn' })
})

for (const [name, version, lockfile, args] of [
  ['npm', '11.0.0', 'npm-shrinkwrap.json', ['config', 'get', 'cache']],
  ['pnpm', '12.15.0', 'pnpm-lock.yaml', ['store', 'path', '--silent']],
  ['yarn', '1.22.22', 'yarn.lock', ['cache', 'dir']],
  ['yarn', '4.17.0', 'yarn.lock', ['config', 'get', 'cacheFolder']],
]) {
  test(`keys the ${name} ${version} download cache from the workspace lockfile`, async t => {
    const cwd = await workspace(t)
    const path = join(cwd, 'download cache')
    const lock = join(cwd, lockfile)
    const settings = {
      cwd,
      encoding: 'utf8'
    }

    Object.defineProperty(process, 'platform', { value: 'linux' })
    assert.equal(dependencyCache(cwd, name), undefined)
    assert.equal(execFileSync.mock.calls.length, 0)
    await writeFile(lock, 'first')
    vi.mocked(execFileSync).mockReturnValueOnce(version).mockReturnValueOnce(path)
    const first = dependencyCache(cwd, name)

    assert.equal(first.path, path)
    assert.ok(first.key.startsWith(`isox-dependencies-v1-linux-${process.arch}-${name}-${version}-`))
    assert.deepEqual(execFileSync.mock.calls, [[name, ['--version'], settings], [name, args, settings]])
    await writeFile(lock, 'second')
    vi.mocked(execFileSync).mockReturnValueOnce(version).mockReturnValueOnce(path)
    assert.notEqual(dependencyCache(cwd, name).key, first.key)
  })
}

test('runs the pinned registry CLI with the detected package manager', async t => {
  const cwd = await workspace(t)
  const pkg = '@isox-sh/cli@1.0.0-alpha.9'

  Object.defineProperty(process, 'platform', { value: 'linux' })
  vi.stubEnv('INPUT_ISOXVERSION', '1.0.0-alpha.9')
  vi.stubEnv('INPUT_CLIPATH', '')
  assert.deepEqual(cliContext(cwd), {
    cwd,
    command: 'npx',
    args: ['--yes', '--loglevel=error', pkg]
  })

  await writeFile(join(cwd, 'pnpm-lock.yaml'), '')
  assert.deepEqual(cliContext(cwd), {
    cwd,
    command: 'pnpm',
    args: ['--silent', 'dlx', pkg]
  })

  await writeFile(join(cwd, 'package.json'), '{"packageManager":"yarn@4.17.0"}')
  vi.mocked(execFileSync).mockReturnValueOnce('4.17.0\n')
  assert.deepEqual(cliContext(cwd), {
    cwd,
    command: 'yarn',
    args: ['dlx', '--quiet', '--package', pkg, 'isox']
  })

  vi.mocked(execFileSync).mockReturnValueOnce('1.22.22\n')
  assert.equal(cliContext(cwd).command, 'npx')
})

function start(platform, invocation = context) {
  Object.defineProperty(process, 'platform', { value: platform })
  const child = Object.assign(new EventEmitter(), {
    pid: 1234,
    exitCode: null,
    signalCode: null,
    kill: vi.fn(),
  })

  vi.mocked(spawn).mockReturnValue(child)
  const previous = Object.fromEntries(['SIGINT', 'SIGTERM'].map(signal => [signal, process.listeners(signal)]))
  const running = runCli(invocation, ['run-many'])
  const handlers = Object.fromEntries(Object.entries(previous).map(([signal, listeners]) => [
    signal, process.listeners(signal).find(listener => !listeners.includes(listener)),
  ]))
  const assertCleanedUp = () => {
    for (const [signal, listeners] of Object.entries(previous)) {
      assert.deepEqual(process.listeners(signal), listeners)
    }
  }

  return {
    child,
    running,
    handlers,
    assertCleanedUp
  }
}

test.each(['SIGINT', 'SIGTERM'])('Windows %s cancellation terminates the CLI process tree', async signal => {
  const { child, running, handlers, assertCleanedUp } = start('win32')

  try {
    handlers[signal]()
    assert.deepEqual(vi.mocked(execFileSync).mock.calls, [
      ['taskkill', ['/pid', '1234', '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true
      }],
    ])
    assert.equal(child.kill.mock.calls.length, 0)
    // GitHub can escalate from interrupt to termination before the close event.
    handlers.SIGTERM()
    assert.equal(vi.mocked(execFileSync).mock.calls.length, 1)
    child.emit('close', 1, null)
    await assert.rejects(running, /Isox worker failed/)
  } finally {
    child.emit('close', 1, null)
    await running.catch(() => {})
    assertCleanedUp()
  }
})

test.each(['SIGINT', 'SIGTERM'])('POSIX %s cancellation preserves cooperative CLI cleanup', async signal => {
  const { child, running, handlers, assertCleanedUp } = start('linux')

  try {
    handlers[signal]()
    assert.deepEqual(child.kill.mock.calls, [[signal]])
    assert.equal(vi.mocked(execFileSync).mock.calls.length, 0)
    child.emit('close', signal === 'SIGINT' ? 130 : 143, null)
    await assert.rejects(running, /Isox worker failed/)
  } finally {
    child.emit('close', 1, null)
    await running.catch(() => {})
    assertCleanedUp()
  }
})

test('POSIX cancellation reaches Isox through the package manager', async () => {
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true)
  const { child, running, handlers, assertCleanedUp } = start('linux', {
    ...context,
    command: 'npx',
    args: ['@isox-sh/cli@latest']
  })

  try {
    assert.equal(vi.mocked(spawn).mock.calls[0][2].detached, true)
    handlers.SIGTERM()
    assert.deepEqual(kill.mock.calls, [[-1234, 'SIGTERM']])
    child.emit('close', 143, null)
    await assert.rejects(running, /Isox worker failed/)
  } finally {
    kill.mockRestore()
    child.emit('close', 143, null)
    await running.catch(() => {})
    assertCleanedUp()
  }
})

test('Windows cancellation reports process-tree cleanup failures', async () => {
  const { child, running, handlers, assertCleanedUp } = start('win32')
  const cause = new Error('taskkill failed')

  vi.mocked(execFileSync).mockImplementation(() => {
    throw cause
  })

  try {
    handlers.SIGTERM()
    assert.equal(child.kill.mock.calls.length, 1)
    child.emit('close', 1, null)
    await assert.rejects(running, {
      message: 'Failed to terminate the Isox process tree.',
      cause
    })
  } finally {
    child.emit('close', 1, null)
    await running.catch(() => {})
    assertCleanedUp()
  }
})

test.each(['exited', 'not spawned'])('Windows cancellation ignores a CLI that has %s', async state => {
  const { child, running, handlers, assertCleanedUp } = start('win32')

  try {
    if (state === 'exited') {
      child.exitCode = 0
    } else {
      child.pid = undefined
    }

    handlers.SIGINT()
    assert.equal(vi.mocked(execFileSync).mock.calls.length, 0)
    assert.equal(child.kill.mock.calls.length, 0)
    child.emit('close', 0, null)
    await running
  } finally {
    child.emit('close', 0, null)
    await running.catch(() => {})
    assertCleanedUp()
  }
})
