import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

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
