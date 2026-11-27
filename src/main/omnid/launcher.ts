import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { OMNID_SERVER_ENTRY_FILENAME } from '../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import {
  assertOmnidServerRuntime,
  handoffToBundledOmnid
} from './runtime-launch/omnid-bundled-runtime'
import { OMNID_EXIT_CONFIGURATION } from './serve-startup/omnid-configuration-exit'
import { enableManagedOmnidCompileCache } from './runtime-launch/omnid-compile-cache'

declare const OMNID_SERVER_SHA256: string

let loadServer: (() => void) | undefined

try {
  if (!handoffToBundledOmnid()) {
    assertOmnidServerRuntime()
    const entry = realpathSync(process.argv[1] ?? __filename)
    const server = join(dirname(entry), OMNID_SERVER_ENTRY_FILENAME)
    if (createHash('sha256').update(readFileSync(server)).digest('hex') !== OMNID_SERVER_SHA256) {
      throw new Error('The Omni server does not match its launcher')
    }
    loadServer = () => {
      enableManagedOmnidCompileCache(dirname(entry))
      createRequire(entry)(server)
    }
  }
} catch (error) {
  console.error('omnid: failed to launch:', error)
  process.exit(OMNID_EXIT_CONFIGURATION)
}

loadServer?.()
