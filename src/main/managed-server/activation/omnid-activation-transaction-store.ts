import {
  omnidActivationTransactionPath,
  parseOmnidActivationTransaction,
  serializeOmnidActivationTransaction,
  type OmnidActivationTransaction
} from './omnid-activation-transaction'
import {
  readBoundedOmnidRemoteRecord,
  writeAtomicOmnidRemoteRecord
} from '../install/omnid-remote-record-file'
import type { OmnidRemoteExecTarget } from '../install/omnid-remote-runtime-control'
import { currentOmnidFence } from './omnid-activation-fence-scope'

const OMNID_ACTIVATION_TRANSACTION_MAX_BYTES = 64 * 1024

type OmnidActivationTransactionStoreOptions = OmnidRemoteExecTarget & { remoteHome: string }

/** Only verified absence returns null; unreadable journals retain the fence. */
export async function readOmnidActivationTransaction(
  options: OmnidActivationTransactionStoreOptions
): Promise<OmnidActivationTransaction | null> {
  const read = await readBoundedOmnidRemoteRecord(
    options,
    omnidActivationTransactionPath(options.host, options.remoteHome),
    OMNID_ACTIVATION_TRANSACTION_MAX_BYTES
  )
  const parsed = parseOmnidActivationTransaction(read.state === 'present' ? read.raw : null)
  if (parsed.state === 'unreadable') {
    throw new Error(`Cannot read this host's omnid activation transaction: ${parsed.reason}`)
  }
  return parsed.state === 'ok' ? parsed.transaction : null
}

/** Stamp each write with its fence generation so release cannot delete another holder's journal. */
export function writeOmnidActivationTransaction(
  options: OmnidActivationTransactionStoreOptions,
  transaction: OmnidActivationTransaction
): Promise<void> {
  const fenceToken = currentOmnidFence()?.token
  return writeAtomicOmnidRemoteRecord(
    options,
    omnidActivationTransactionPath(options.host, options.remoteHome),
    serializeOmnidActivationTransaction(fenceToken ? { ...transaction, fenceToken } : transaction)
  )
}
