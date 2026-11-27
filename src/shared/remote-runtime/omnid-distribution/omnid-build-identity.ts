import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { OMNID_LAUNCHER_FILENAME, OMNID_SERVER_ENTRY_FILENAME } from './omnid-artifacts'

export const OMNID_BUILD_HASH_LENGTH = 16

/** The launcher embeds its server digest, keeping the hash older clients calculate. */
export function hashOmnidLauncher(entryPath: string): string {
  const entry = realpathSync(entryPath)
  const launcher =
    basename(entry) === OMNID_SERVER_ENTRY_FILENAME
      ? join(dirname(entry), OMNID_LAUNCHER_FILENAME)
      : entry
  return createHash('sha256')
    .update(readFileSync(launcher))
    .digest('hex')
    .slice(0, OMNID_BUILD_HASH_LENGTH)
}
