// The Omni profile this omnid opened at startup, which it serves for the process's life.

let served: string | null = null

export function recordOmnidServedProfile(profileId: string): void {
  served = profileId
}

/** Null before a profile opens: nothing is served yet. */
export function omnidServedProfileId(): string | null {
  return served
}
