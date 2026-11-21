import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { detectPackageManager } from './package-manager.mjs'

const require = createRequire(import.meta.url)

export function input(name, fallback = '') {
  return process.env[`INPUT_${name.toUpperCase()}`]?.trim() || fallback
}

export function booleanInput(name, fallback) {
  const value = input(name, String(fallback))

  if (value !== 'true' && value !== 'false') {
    throw new Error(`${name} must be true or false.`)
  }

  return value === 'true'
}

export function readJson(value, label) {
  try {
    return JSON.parse(value)
  } catch {
    throw new Error(`${label} must contain valid JSON.`)
  }
}

export function packageManagerCommand(command, args) {
  // GitHub's Windows runners provide Git Bash, which can launch npm and Corepack shims.
  if (process.platform === 'win32') {
    return {
      command: 'bash',
      args: ['-c', 'MSYS2_ARG_CONV_EXCL="*" exec "$@"', '_', command, ...args]
    }
  }

  return {
    command,
    args
  }
}

function registryCli(cwd, version) {
  if (!/^\w[\w.+-]*$/.test(version)) {
    throw new Error('isoxVersion must be an npm version or distribution tag.')
  }

  const pkg = `@isox-sh/cli@${version}`
  const { name } = detectPackageManager(cwd)

  if (name === 'pnpm') {
    return packageManagerCommand('pnpm', ['--silent', 'dlx', pkg])
  }

  if (name === 'yarn') {
    const yarn = packageManagerCommand('yarn', ['--version'])
    const yarnVersion = execFileSync(yarn.command, yarn.args, {
      cwd,
      encoding: 'utf8'
    }).trim()

    if (!yarnVersion.startsWith('1.')) {
      return packageManagerCommand('yarn', ['dlx', '--quiet', '--package', pkg, 'isox'])
    }
  }

  return packageManagerCommand('npx', ['--yes', '--loglevel=error', pkg])
}

export function cliContext(cwd = resolve(process.env.GITHUB_WORKSPACE || process.cwd(), input('workingDirectory', '.'))) {
  const customCli = input('cliPath')
  const version = input('isoxVersion')

  if (customCli) {
    return {
      cwd,
      command: process.execPath,
      args: [resolve(cwd, customCli)]
    }
  }

  if (version) {
    return {
      cwd,
      ...registryCli(cwd, version)
    }
  }

  let manifest

  try {
    manifest = require.resolve('@isox-sh/cli/package.json', { paths: [cwd] })
  } catch {
    throw new Error('Install @isox-sh/cli in the workspace, set isoxVersion, or provide cliPath to a built CLI entry point.')
  }

  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.isox

  if (!bin) {
    throw new Error('The installed @isox-sh/cli package does not declare an isox binary.')
  }

  return {
    cwd,
    command: process.execPath,
    args: [resolve(dirname(manifest), bin)]
  }
}

export function captureCli(context, args) {
  return execFileSync(context.command, [...context.args, ...args], {
    cwd: context.cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 8 * 1024 * 1024,
  })
}

export async function runCli(context, args) {
  // The package manager can sit between this action and Isox. Signal its whole process group.
  const processGroup = process.platform !== 'win32' && context.command !== process.execPath
  const child = spawn(context.command, [...context.args, ...args], {
    cwd: context.cwd,
    stdio: 'inherit',
    detached: processGroup
  })
  let cancelling = false
  let cancellationError
  const cancel = signal => {
    if (process.platform !== 'win32') {
      if (processGroup && child.pid) {
        try {
          process.kill(-child.pid, signal)
        } catch (error) {
          if (error.code !== 'ESRCH') {
            child.kill(signal)
          }
        }
      } else {
        child.kill(signal)
      }

      return
    }

    if (cancelling || !child.pid || child.exitCode !== null || child.signalCode !== null) {
      return
    }

    cancelling = true

    try {
      // Windows kill() bypasses the CLI's abort handlers. Kill descendants while
      // their parent still exists, and finish cleanup before handling CLI close.
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true
      })
    } catch (error) {
      cancellationError = new Error('Failed to terminate the Isox process tree.', { cause: error })
      child.kill()
    }
  }

  const interrupt = () => cancel('SIGINT')
  const terminate = () => cancel('SIGTERM')

  process.once('SIGINT', interrupt)
  process.once('SIGTERM', terminate)

  try {
    await new Promise((resolveRun, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => {
        if (cancellationError) {
          reject(cancellationError)
        } else if (code === 0) {
          resolveRun()
        } else {
          reject(new Error(`Isox worker failed (${signal || `exit ${code}`}).`))
        }
      })
    })
  } finally {
    process.removeListener('SIGINT', interrupt)
    process.removeListener('SIGTERM', terminate)
  }
}

export function setOutput(name, value) {
  if (!process.env.GITHUB_OUTPUT) {
    throw new Error('GITHUB_OUTPUT is required when running an Isox action.')
  }

  const encoded = typeof value === 'string' ? value : JSON.stringify(value)

  if (/[\r\n]/.test(encoded)) {
    throw new Error(`Action output ${name} must fit on one line.`)
  }

  appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${encoded}\n`)
}

export function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
  }
}

export function actionMain(url, main) {
  if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === url) {
    Promise.resolve().then(main).catch(error => {
      // Escape workflow-command characters in externally supplied error messages.
      const message = (error instanceof Error ? error.message : String(error))
        .replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')

      process.stderr.write(`::error::${message}\n`)
      process.exitCode = 1
    })
  }
}
