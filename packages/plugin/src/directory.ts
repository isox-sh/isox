import { stat } from 'node:fs/promises'

/** Verify that a path identifies an existing directory, following directory symlinks. */
export async function requireDirectory(path: string, label = 'Path'): Promise<void> {
  const entry = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
      throw error
    }
  })

  if (!entry?.isDirectory()) {
    throw new Error(`${label} must be an existing directory: ${path}`)
  }
}
