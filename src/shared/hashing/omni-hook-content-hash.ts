import { sha256 } from './sha256'

/** An omni.yaml script's trust hash: SHA-256 hex of its trimmed text, as hosts compute it. */
export function hashOmniHookContent(content: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(content.trim())))
}

/** Pins "no shared setup": a create carrying it skips any setup the created branch adds. */
export const EMPTY_OMNI_HOOK_CONTENT_HASH = hashOmniHookContent('')

export function bytesToHex(view: Uint8Array): string {
  let hex = ''
  for (const byte of view) {
    hex += byte.toString(16).padStart(2, '0')
  }
  return hex
}
