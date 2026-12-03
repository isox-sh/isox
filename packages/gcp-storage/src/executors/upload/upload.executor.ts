import { join, resolve, sep } from 'node:path'

import { runProcess } from '@isox-sh/core'
import { commandArgs, defineExecutor, flag, requireDirectory } from '@isox-sh/plugin'

export interface UploadOptions {
  bucket: string
  directory?: string
  directories?: string[]
  gzip?: boolean
  gzipExtensions?: string
}

interface DirectoryMapping {
  directory: string
  prefix: string
}

function directoryMappings({ directory, directories = [] }: UploadOptions): DirectoryMapping[] {
  if (directory !== undefined) {
    return [{
      directory,
      prefix: ''
    }]
  }

  return directories.map(mapping => {
    const driveSeparator = sep === '\\' && /^[A-Za-z]:/.test(mapping) ? mapping.indexOf(':', 2) : -1
    const separator = driveSeparator === -1 ? mapping.indexOf(':') : driveSeparator
    if (separator <= 0) {
      throw new Error(`Invalid upload mapping "${mapping}". Use "localPath:bucketPrefix".`)
    }

    return {
      directory: mapping.slice(0, separator),
      prefix: mapping.slice(separator + 1)
    }
  })
}

export default defineExecutor<UploadOptions>({
  schema: join(__dirname, 'upload.schema.json'),
  async execute(options, { workspaceRoot, signal, logger }) {
    const { bucket, gzip, gzipExtensions } = options
    const extensions = gzip ? gzipExtensions?.split(',').map(extension => extension.trim().replace(/^\./, '')).join(',') : undefined
    const args = commandArgs('storage', 'rsync', '--recursive', flag('gzip-in-flight', extensions))

    const uploads = directoryMappings(options).map(({ directory, prefix }) => {
      if (!directory.trim() || directory.includes('\0')) {
        throw new Error('Each upload source must be a local directory path.')
      }

      if (/[\0\r\n*?[\]]/.test(prefix)) {
        throw new Error('Each upload destination must be a literal bucket prefix.')
      }

      const source = resolve(workspaceRoot, directory)
      const bucketPath = prefix.replace(/^\//, '')
      const bucketPrefix = bucketPath && !bucketPath.endsWith('/') ? `${bucketPath}/` : bucketPath
      const destination = `gs://${bucket}/${bucketPrefix}`

      return {
        source,
        destination
      }
    })

    for (const { source } of uploads) {
      await requireDirectory(source, 'Upload source')
    }

    for (const { source, destination } of uploads) {
      logger.info(`Uploading ${source} to ${destination}`)

      // Gcloud interprets wildcard characters in its source operand.
      const result = await runProcess('gcloud', [...args, '.', destination], {
        cwd: source,
        signal
      })

      if (!result.success) {
        return result
      }
    }

    return { success: true }
  }
})
