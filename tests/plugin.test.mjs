import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

import { test } from 'vitest'

const require = createRequire(import.meta.url)
const { defineExecutor } = require('../dist/plugin')

test('coerces executor flags using referenced and alternative property types', async () => {
  const executor = defineExecutor({
    schema: {
      type: 'object',
      definitions: { port: { type: 'integer' } },
      properties: {
        'http/port': { $ref: '#/definitions/port' },
        retries: {
          oneOf: [
            { type: 'integer' },
            {
              type: 'string',
              pattern: '^auto$'
            }
          ]
        },
        continuous: { anyOf: [{ type: 'boolean' }, { const: 'auto' }] },
        threshold: { type: ['number', 'null'] },
        label: { type: ['string', 'integer'] },
        name: {
          type: 'string',
          default: 'serve'
        }
      }
    },
    execute() {
      return { success: true }
    }
  })
  const flags = {
    'http/port': '3000',
    retries: '2',
    continuous: 'false',
    threshold: '3.5',
    label: '01'
  }
  const prepared = executor.prepareOptions(flags, {})

  assert.deepEqual(prepared, {
    'http/port': 3000,
    retries: 2,
    continuous: false,
    threshold: 3.5,
    label: '01',
    name: 'serve'
  })
  assert.equal(flags['http/port'], '3000')
  assert.throws(() => executor.prepareOptions({ 'http/port': 'not a port' }, {}), /must be integer/)
  await assert.rejects(executor(flags, {}), /must be integer/)
  assert.deepEqual(await executor(prepared, {}), { success: true })
})
