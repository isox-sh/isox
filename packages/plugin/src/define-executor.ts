import { readFileSync } from 'node:fs'

import { Ajv } from 'ajv'

import type { Executor, ExecutorContext } from '@isox-sh/core'
import type { AnySchemaObject } from 'ajv'

export interface ExecutorDefinition<Options> {
  /** A JSON Schema object or the path to a JSON Schema file. */
  schema: AnySchemaObject | string
  shouldCache?: Executor<Options>['shouldCache']
  execute: Executor<Options>
}

/** Define a native executor whose JSON Schema is applied before the task cache is consulted. */
export function defineExecutor<Options>({ schema: source, shouldCache, execute }: ExecutorDefinition<Options>): Executor<Options> {
  const schema: AnySchemaObject = typeof source === 'string' ? JSON.parse(readFileSync(source, 'utf8')) : source
  // Use a fresh validator for each definition so independent plugins may use the same schema ID.
  const ajv = new Ajv({
    allErrors: true,
    useDefaults: true
  })

  const validate = ajv.compile(schema)

  function validateOptions(options: unknown, context: ExecutorContext): void {
    if (!validate(options)) {
      const name = context?.command?.executor ?? schema.title ?? 'executor'
      const errors = ajv.errorsText(validate.errors, { dataVar: 'options' })
      throw new Error(`Invalid options for ${name}: ${errors}`)
    }
  }

  const executor: Executor<Options> = (options, context) => {
    let validated: Options

    try {
      validated = structuredClone(options)
      validateOptions(validated, context)
    } catch (error) {
      return Promise.reject(error)
    }

    return execute(validated, context)
  }

  executor.prepareOptions = (options, context) => {
    const validated = structuredClone(options)
    if (validate(validated)) {
      return validated
    }

    // Let the validator follow references and alternatives before retrying string flags.
    const typeErrors = new Set(validate.errors?.filter(error => error.keyword === 'type').map(error => error.instancePath))
    const normalized = structuredClone(options)
    for (const [key, value] of Object.entries(options)) {
      const path = '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')
      if (typeof value !== 'string' || !typeErrors.has(path)) {
        continue
      }

      try {
        const parsed: unknown = JSON.parse(value)
        if (parsed === null || typeof parsed === 'boolean' || typeof parsed === 'number') {
          normalized[key] = parsed
        }
      } catch {
        // Let JSON Schema report the invalid option.
      }
    }

    validateOptions(normalized, context)

    return normalized
  }

  if (shouldCache) {
    executor.shouldCache = shouldCache
  }

  return executor
}
