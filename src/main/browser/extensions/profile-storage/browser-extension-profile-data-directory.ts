import { app } from 'electron'
import { join } from 'node:path'

let omniProfileDirectory: string | null = null

/** Browser profile ids repeat across Omni profiles ("default"), so their extension data lives per Omni profile. */
export function configureBrowserExtensionProfileDataDirectory(profileDirectory: string): void {
  omniProfileDirectory = profileDirectory
}

/** Root of the per-browser-profile extension stores (sync storage, grants and state, DNR). */
export function getBrowserExtensionProfileDataDirectory(): string {
  return join(omniProfileDirectory ?? app.getPath('userData'), 'browser-extensions')
}
