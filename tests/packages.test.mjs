import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { createWorkspace } from '@isox-sh/e2e'
import { test } from 'vitest'

const require = createRequire(import.meta.url)

test('the JS package infers the native compiler alias from the workspace root', () => {
  const source = require('../packages/js/package.json')
  const root = require('../package.json')
  const generated = require('../dist/js/package.json')

  assert.equal(source.dependencies['@typescript/native'], undefined)
  assert.equal(generated.dependencies['@typescript/native'], root.devDependencies['@typescript/native'])
})

test('published packages retain internal dependencies removed from source manifests', () => {
  const core = require('../dist/core/package.json')

  for (const name of [
    'cli', 'js', 'eslint', 'vitest', 'playwright', 'rspack', 'next', 'nx', 'e2e',
    'gcp-cloud-run', 'gcp-functions', 'gcp-storage', 'pulumi', 'react-email', 'vercel',
  ]) {
    const source = require(`../packages/${name}/package.json`)
    const generated = require(`../dist/${name}/package.json`)

    assert.equal(source.dependencies?.['@isox-sh/core'], undefined)
    assert.equal(generated.dependencies['@isox-sh/core'], core.version, name)
  }

  assert.equal(core.dependencies['@isox-sh/nx'], undefined, 'The optional Nx adapter must remain a workspace-selected plugin')
})

test('the published JS package translates the optional ESLint workspace peer to its release version', () => {
  const source = require('../packages/js/package.json')
  const generated = require('../dist/js/package.json')
  const eslint = require('../dist/eslint/package.json')

  assert.equal(source.peerDependencies['@isox-sh/eslint'], 'workspace:*')
  assert.equal(generated.peerDependencies['@isox-sh/eslint'], eslint.version)
  assert.equal(generated.peerDependenciesMeta['@isox-sh/eslint'].optional, true)
  assert.equal(generated.dependencies['@isox-sh/eslint'], undefined)
})

test('the Google Cloud plugins ship their build dependencies and migration entries', () => {
  const { version } = require('../dist/js/package.json')

  for (const name of ['gcp-cloud-run', 'gcp-functions']) {
    const manifest = require(`../dist/${name}/package.json`)
    const { executors } = require(`../dist/${name}/${manifest.executors}`)
    const { migrations } = require(`../dist/${name}/${manifest.migrations}`)

    assert.equal(manifest.dependencies['@isox-sh/js'], version, name)
    assert.equal(typeof require(`../dist/${name}/${executors.build.implementation}`).default, 'function', name)
    for (const { implementation } of Object.values(migrations)) {
      assert.equal(typeof require(`../dist/${name}/${implementation}`).default, 'function', name)
    }
  }
})

test('a scaffolded Cloud Function builds multiple modules using the entry in its package manifest', async t => {
  const workspace = await createWorkspace({
    cliDirectory: 'dist/cli',
    plugins: { '@isox-sh/gcp-functions': 'dist/gcp-functions' }
  })
  t.onTestFinished(workspace.cleanup)

  await writeFile(join(workspace.root, 'isox.json'), '{"version":"0.0.1"}')
  await workspace.runIsox(['init', '@isox-sh/gcp-functions', 'apps/hello', '--project=fixture', '--region=us-central1'])
  const project = join(workspace.root, 'apps/hello')
  await writeFile(join(project, 'src/message.ts'), "export const message = 'Hello from a second module'\n")
  await writeFile(join(project, 'src/index.ts'), "import { message } from './message.js'; export const handler = () => message\n")
  await workspace.runIsox(['build', 'hello'])

  const output = join(project, 'dist')
  const manifest = require(join(output, 'package.json'))
  assert.equal(manifest.main, './index.js')
  assert.ok(manifest.dependencies['@google-cloud/functions-framework'])
  assert.equal(require(join(output, manifest.main)).handler(), 'Hello from a second module')
})
