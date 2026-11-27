// Unreadable activation records must fail closed; treating them as absent could overwrite a live install and its rollback target.
import type { OmnidHostTransport } from '../install/omnid-host-transport'
import { RELAY_REMOTE_DIR } from '../install/remote-install-root'
import {
  OMNID_ACTIVATION_FILENAME,
  emptyOmnidActivationRecord,
  parseOmnidActivationRecord,
  serializeOmnidActivationRecord,
  type OmnidActivationReadResult,
  type OmnidActivationRecord
} from './omnid-activation-record'
import { joinRemotePath, type RemoteHostPlatform } from '../../ssh/remote-host/ssh-remote-platform'
import {
  readBoundedOmnidRemoteRecord,
  writeAtomicOmnidRemoteRecord
} from '../install/omnid-remote-record-file'

const OMNID_ACTIVATION_RECORD_MAX_BYTES = 64 * 1024

type ActivationRecordTarget = {
  conn: OmnidHostTransport
  host: RemoteHostPlatform
  remoteHome: string
  signal?: AbortSignal
}

export function omnidActivationPath(host: RemoteHostPlatform, remoteHome: string): string {
  return joinRemotePath(host, remoteHome, RELAY_REMOTE_DIR, OMNID_ACTIVATION_FILENAME)
}

async function readActivationRecordState(
  options: ActivationRecordTarget
): Promise<OmnidActivationReadResult> {
  const read = await readBoundedOmnidRemoteRecord(
    options,
    omnidActivationPath(options.host, options.remoteHome),
    OMNID_ACTIVATION_RECORD_MAX_BYTES
  )
  return read.state === 'absent' ? read : parseOmnidActivationRecord(read.raw)
}

export async function readOmnidActivationRecord(
  options: ActivationRecordTarget
): Promise<OmnidActivationRecord> {
  const parsed = await readActivationRecordState(options)
  if (parsed.state === 'ok') {
    return parsed.record
  }
  if (parsed.state === 'unreadable') {
    throw new Error(`Cannot read this host's omnid activation record: ${parsed.reason}`)
  }
  return emptyOmnidActivationRecord()
}

/** Refuse replacement of unreadable records, including schemas written by newer clients. */
export async function writeOmnidActivationRecord(
  options: ActivationRecordTarget,
  record: OmnidActivationRecord
): Promise<void> {
  const existing = await readActivationRecordState(options)
  if (existing.state === 'unreadable') {
    throw new Error(`Refusing to overwrite this host's omnid activation record: ${existing.reason}`)
  }
  await writeAtomicOmnidRemoteRecord(
    options,
    omnidActivationPath(options.host, options.remoteHome),
    serializeOmnidActivationRecord(record)
  )
}
