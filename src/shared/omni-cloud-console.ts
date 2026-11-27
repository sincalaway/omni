// The Omni web console, where team and admin settings are managed. The desktop only links to it;
// main opens the page in the system browser through a single-use ticket URL from auth.
import type { OmniProfileAuthStatus } from './omni-profiles/omni-profiles'

/** The capability auth sets for accounts that can use the web console. */
export const OMNI_CLOUD_CONSOLE_CAPABILITY = 'billing'

const OMNI_CLOUD_CONSOLE_SECTIONS = ['home'] as const
export type OmniCloudConsoleSection = (typeof OMNI_CLOUD_CONSOLE_SECTIONS)[number]

export type OmniCloudConsoleOpenArgs = { section: OmniCloudConsoleSection }

export type OmniCloudConsoleOpenResult =
  /** `ticketError`: a signed-in desktop's ticket failed or pointed off the allowed origins. */
  | { status: 'opened'; signedIn: boolean; ticketError?: 'failed' | 'rejected' }
  | { status: 'unconfigured' }
  | { status: 'failed'; error: string }

export function isOmniCloudConsoleSection(value: unknown): value is OmniCloudConsoleSection {
  return OMNI_CLOUD_CONSOLE_SECTIONS.some((section) => section === value)
}

/** UI only: the console re-checks access server side. */
export function isOmniCloudConsoleAvailable(auth: OmniProfileAuthStatus | null): boolean {
  return (
    auth?.state === 'connected' && auth.capabilities?.flags[OMNI_CLOUD_CONSOLE_CAPABILITY] === true
  )
}
