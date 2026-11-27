// Consume clean idle-stop evidence once; discard failed stops so later crashes cannot inherit it.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { readNodeFileSyncWithinLimit } from '../../../../shared/file-content/node-bounded-file-reader'
import { writeDurableSecureJsonFile } from '../../../../shared/secure-storage/secure-file'
import {
  OMNID_IDLE_STOP_RECORD_FILENAME,
  OmnidIdleStopRecordSchema,
  type OmnidIdleStopRecord
} from '../../../../shared/remote-runtime/omnid-lifecycle/omnid-idle-exit'
import type { OmnidIdleExitEvidence } from './omnid-idle-exit-monitor'
import { hasErrorCode } from '../../../daemon/endpoint/identity/daemon-process-inspection'

const RECORD_MAX_BYTES = 16 * 1024

export function omnidIdleStopRecordPath(userDataPath: string): string {
  return join(userDataPath, OMNID_IDLE_STOP_RECORD_FILENAME)
}

export function writeOmnidIdleStopRecord(
  userDataPath: string,
  evidence: OmnidIdleExitEvidence,
  version: string
): void {
  const record: OmnidIdleStopRecord = {
    schemaVersion: 1,
    kind: 'omnid_idle_stop',
    pid: process.pid,
    version,
    quietSince: new Date(evidence.quietSince).toISOString(),
    stoppedAt: new Date(evidence.stoppedAt).toISOString(),
    idleTimeoutMs: evidence.timeoutMs
  }
  if (!writeDurableSecureJsonFile(omnidIdleStopRecordPath(userDataPath), record)) {
    throw new Error('omnid_idle_stop_record_permissions_unconfirmed')
  }
}

export function consumeOmnidIdleStopRecord(userDataPath: string): OmnidIdleStopRecord | null {
  const path = omnidIdleStopRecordPath(userDataPath)
  let record: OmnidIdleStopRecord | null = null
  try {
    const raw = readNodeFileSyncWithinLimit(path, RECORD_MAX_BYTES).buffer.toString('utf8')
    record = OmnidIdleStopRecordSchema.parse(JSON.parse(raw))
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) {
      return null
    }
    console.error('[omnid] ignoring an unreadable idle-stop record:', error)
  }
  rmSync(path, { force: true })
  return record
}

export function discardOmnidIdleStopRecord(userDataPath: string): void {
  rmSync(omnidIdleStopRecordPath(userDataPath), { force: true })
}
