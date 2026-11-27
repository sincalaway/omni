// Fsync staged appends, verify retried ranges, and commit digest-checked files by hard link.
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  rmSync,
  statSync,
  writeSync
} from 'node:fs'
import { join } from 'node:path'
import type { OmnidMigrationManifest } from '../../../../shared/omnid-migration/omnid-migration-manifest'
import { syncDirectoryDurablySync } from '../../../filesystem/durable-file-write'

export const OMNID_MIGRATION_STAGING_DIRECTORY = '.omnid-migration-staging'

/** Selects error codes such as omnid_migration_<channel>_offset_invalid. */
export type OmnidMigrationStagingChannel = 'snapshot' | 'blob'

export type OmnidMigrationRequestIdentity = { migrationId: string; manifestSha256: string }

export type OmnidMigrationStagedContent = { sha256: string; byteLength: number }

export type OmnidMigrationStagedChunk = {
  channel: OmnidMigrationStagingChannel
  path: string
  offset: number
  bytes: Buffer
  byteLength: number
}

/** Retried ranges must match; returns staged size. */
export function appendOmnidMigrationStagedChunk(chunk: OmnidMigrationStagedChunk): number {
  const { channel, path, offset, bytes } = chunk
  const descriptorFd = openStagedFile(path)
  try {
    const size = statSync(path).size
    if (offset > size || offset + bytes.length > chunk.byteLength) {
      throw new Error(`omnid_migration_${channel}_offset_invalid`)
    }
    if (offset < size) {
      if (offset + bytes.length > size) {
        throw new Error(`omnid_migration_${channel}_offset_invalid`)
      }
      const existing = Buffer.alloc(bytes.length)
      const read = readSync(descriptorFd, existing, 0, existing.length, offset)
      if (read !== bytes.length || !existing.equals(bytes)) {
        throw new Error(`omnid_migration_${channel}_retry_mismatch`)
      }
      return size
    }
    const written = writeSync(descriptorFd, bytes, 0, bytes.length, offset)
    if (written !== bytes.length) {
      throw new Error(`omnid_migration_${channel}_write_incomplete`)
    }
    fsyncSync(descriptorFd)
    return size + bytes.length
  } finally {
    closeSync(descriptorFd)
  }
}

export function omnidMigrationStagedFileSize(path: string, byteLength: number): number {
  try {
    return Math.min(statSync(path).size, byteLength)
  } catch {
    return 0
  }
}

export function omnidMigrationFileMatches(
  path: string,
  expected: OmnidMigrationStagedContent
): boolean {
  try {
    const bytes = readFileSync(path)
    return (
      bytes.length === expected.byteLength &&
      createHash('sha256').update(bytes).digest('hex') === expected.sha256
    )
  } catch {
    return false
  }
}

export function inspectOmnidMigrationFinalFile(
  path: string | null,
  expected: OmnidMigrationStagedContent
): 'absent' | 'matching' | 'conflict' {
  if (!path || !existsSync(path)) {
    return 'absent'
  }
  return omnidMigrationFileMatches(path, expected) ? 'matching' : 'conflict'
}

/** An identical final file makes a retried hard-link commit succeed; different bytes refuse. */
export function linkOmnidMigrationStagedFile(args: {
  stagedPath: string
  finalPath: string
  expected: OmnidMigrationStagedContent
  conflictError: string
}): void {
  if (inspectOmnidMigrationFinalFile(args.finalPath, args.expected) !== 'matching') {
    try {
      linkSync(args.stagedPath, args.finalPath)
    } catch (error) {
      const finalStatus = inspectOmnidMigrationFinalFile(args.finalPath, args.expected)
      if (finalStatus === 'conflict') {
        throw new Error(args.conflictError)
      }
      if (finalStatus !== 'matching') {
        throw error
      }
    }
  }
  rmSync(args.stagedPath, { force: true })
}

export function omnidMigrationStagingDirectory(
  root: string,
  manifest: OmnidMigrationManifest
): string {
  return join(root, OMNID_MIGRATION_STAGING_DIRECTORY, omnidMigrationStagingKey(manifest))
}

export function ensureOmnidMigrationDirectory(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 })
}

export function removeOmnidMigrationStagingDirectory(
  root: string,
  manifest: OmnidMigrationManifest
): void {
  rmSync(omnidMigrationStagingDirectory(root, manifest), { recursive: true, force: true })
  syncDirectoryDurablySync(join(root, OMNID_MIGRATION_STAGING_DIRECTORY))
}

export function pruneOmnidMigrationStagingDirectories(
  root: string,
  stagedManifests: readonly OmnidMigrationManifest[]
): void {
  pruneOmnidMigrationKeyedDirectories(
    join(root, OMNID_MIGRATION_STAGING_DIRECTORY),
    stagedManifests
  )
}

export function pruneOmnidMigrationKeyedDirectories(
  parent: string,
  retainedMigrations: readonly OmnidMigrationRequestIdentity[]
): void {
  const retained = new Set(retainedMigrations.map(omnidMigrationStagingKey))
  let entries: string[]
  try {
    entries = readdirSync(parent)
  } catch {
    return
  }
  for (const entry of entries) {
    if (/^[a-f0-9]{32}$/.test(entry) && !retained.has(entry)) {
      rmSync(join(parent, entry), { recursive: true, force: true })
    }
  }
}

/** Refuse through the channel's error if its staged manifest does not match. */
export function requireStagedOmnidMigrationManifest(
  staged: OmnidMigrationManifest | null,
  request: OmnidMigrationRequestIdentity,
  notStagedError: string
): OmnidMigrationManifest {
  if (
    !staged ||
    staged.migrationId !== request.migrationId ||
    staged.manifestSha256 !== request.manifestSha256
  ) {
    throw new Error(notStagedError)
  }
  return staged
}

export function omnidMigrationStagingKey(manifest: OmnidMigrationRequestIdentity): string {
  return createHash('sha256')
    .update(`${manifest.migrationId}\0${manifest.manifestSha256}`)
    .digest('hex')
    .slice(0, 32)
}

function openStagedFile(path: string): number {
  try {
    return openSync(path, 'r+')
  } catch {
    try {
      return openSync(path, 'wx+', 0o600)
    } catch {
      return openSync(path, 'r+')
    }
  }
}
