import { detectPackageManager } from '../shared/package-manager.mjs'
import { actionMain, setOutput } from '../shared/runtime.mjs'

actionMain(import.meta.url, () => {
  const { name, corepackFallback = '' } = detectPackageManager(process.cwd())

  setOutput('name', name)
  setOutput('corepackFallback', corepackFallback)
})
