import { spawn } from 'node:child_process'

import type { ChildProcess } from 'node:child_process'

export interface ProcessCleanup {
  (): void
  /** Resolves after cancellation has finished terminating the process tree. */
  finished: Promise<void>
}

/** Attach process-tree cancellation to a child spawned with detached: true on POSIX. */
export function handleProcessCancellation(
  child: ChildProcess,
  signal: AbortSignal | undefined,
  onError: (error: unknown) => void,
  gracePeriodMs = 2_000,
): ProcessCleanup {
  let deadline: ReturnType<typeof setTimeout> | undefined
  let poll: ReturnType<typeof setInterval> | undefined
  let resolveFinished!: () => void
  const finished = new Promise<void>(resolve => {
    resolveFinished = resolve
  })

  const finish = () => {
    clearTimeout(deadline)
    clearInterval(poll)
    deadline = undefined
    resolveFinished()
  }

  const kill = async (force = false) => {
    if (!child.pid) {
      return
    }

    try {
      if (process.platform === 'win32') {
        await new Promise<void>(resolve => {
          const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
          killer.once('error', () => {
            child.kill()
            resolve()
          })
          killer.once('close', () => resolve())
        })
      } else {
        process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM')
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
        onError(error)
      }
    }
  }

  const abort = () => {
    if (process.platform === 'win32' || !child.pid) {
      void kill().finally(finish)

      return
    }

    void kill()
    deadline = setTimeout(() => {
      if (processGroupExited(child)) {
        finish()
      } else {
        void kill(true).finally(finish)
      }
    }, gracePeriodMs)
  }

  signal?.addEventListener('abort', abort, { once: true })

  if (signal?.aborted) {
    abort()
  }

  const cleanup = () => {
    signal?.removeEventListener('abort', abort)
    if (!signal?.aborted || processGroupExited(child)) {
      finish()
    } else if (deadline !== undefined && poll === undefined) {
      // The launcher has closed, so there is no event for the remaining group members.
      poll = setInterval(() => {
        if (processGroupExited(child)) {
          finish()
        }
      }, 50)
    }
  }

  return Object.assign(cleanup, { finished })
}

function processGroupExited(child: ChildProcess): boolean {
  if (process.platform === 'win32' || !child.pid) {
    return false
  }

  // The launcher can close before its descendants exit. Keep the kill timer while any remain.
  try {
    process.kill(-child.pid, 0)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH'
  }

  return false
}
