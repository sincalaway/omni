// Always report available to prevent plaintext fallback; throw on seal/unseal when the key is unavailable.
import type { SecretStore } from '../../../shared/secure-storage/secret-store'
import { sweepStaleRecordStaging } from './omnid-secret-key-record'
import {
  omnidSecretStatePath,
  resolveState,
  type OmnidSecretStorePrepareOptions,
  type StoreState
} from './omnid-secret-key-resolution'
import { openOmnidSecret, sealOmnidSecret } from './omnid-secret-sealing'
import { describeOmnidHostKeyGap } from './omnid-secret-protection-gap'

export type OmnidSecretStore = SecretStore & {
  prepare(options: OmnidSecretStorePrepareOptions): Promise<boolean>
}

export function createOmnidSecretStore(
  log: (message: string) => void = (message) => console.warn(message)
): OmnidSecretStore {
  let state: StoreState = { kind: 'pending' }
  const readyKey = (): Buffer => {
    if (state.kind === 'ready') {
      return state.key
    }
    throw new Error(
      state.kind === 'unavailable'
        ? state.message
        : 'omnid_secret_store_not_prepared — the headless secret store has not loaded its key yet'
    )
  }
  return {
    isEncryptionAvailable: () => state.kind !== 'plaintext',
    encryptString: (plainText) => sealOmnidSecret(readyKey(), plainText),
    decryptString: (cipher) => openOmnidSecret(readyKey(), cipher),
    describeProtectionGap: () => {
      switch (state.kind) {
        case 'ready':
          return state.gap
        case 'unavailable':
          return state.message
        case 'plaintext':
          return state.reason
        case 'pending':
          return "Omni's headless server has not loaded its credential key yet."
      }
    },
    describeSealing: () => {
      switch (state.kind) {
        case 'ready':
          return { kind: 'host-key', warning: state.gap ?? describeOmnidHostKeyGap(false) }
        case 'unavailable':
          return { kind: 'none', reason: state.message }
        case 'plaintext':
          return { kind: 'none', reason: state.reason }
        case 'pending':
          return {
            kind: 'none',
            reason: "Omni's headless server has not loaded its credential key yet."
          }
      }
    },
    async prepare(next) {
      sweepStaleRecordStaging(omnidSecretStatePath(next))
      state = await resolveState(next, log)
      return state.kind === 'ready'
    }
  }
}
