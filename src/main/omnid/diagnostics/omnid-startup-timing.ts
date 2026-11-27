/** Startup phase timing for the real-distro lane; inert unless its launch env sets the variable. */
export const OMNID_STARTUP_TIMING_ENV = 'OMNI_E2E_OMNID_STARTUP_TIMING'

export const OMNID_STARTUP_TIMING_PREFIX = '[omnid] startup timing '

/** Each phase's start and end, in ms since this process started. */
type OmnidStartupPhase = [name: string, startMs: number, endMs: number]

export function createOmnidStartupTiming(
  env: NodeJS.ProcessEnv = process.env,
  now: () => number = () => performance.now(),
  write: (line: string) => void = (line) => console.error(line)
) {
  const enabled = env[OMNID_STARTUP_TIMING_ENV] === '1'
  const phases: OmnidStartupPhase[] = []
  return {
    async time<T>(name: string, run: () => Promise<T>): Promise<T> {
      if (!enabled) {
        return run()
      }
      const startMs = now()
      try {
        return await run()
      } finally {
        phases.push([name, Math.round(startMs), Math.round(now())])
      }
    },
    /** One stderr line, so it lands in the slot log and never in the readiness stdout. */
    report(): void {
      if (enabled) {
        write(
          `${OMNID_STARTUP_TIMING_PREFIX}${JSON.stringify({ readyMs: Math.round(now()), phases })}`
        )
      }
    }
  }
}
