import { OmnidWindowsLaunchFailedError } from '../install/omnid-remote-launch-windows'
import { OmnidLaunchReadinessError } from './omnid-active-readiness'

/** A launch that ended a run: it never became ready, or the host reported it could not start. */
export function isOmnidLaunchFailure(error: unknown): error is Error {
  return (
    error instanceof OmnidLaunchReadinessError || error instanceof OmnidWindowsLaunchFailedError
  )
}

/** Only a readiness failure had a running omnid, whose death the next omnid will report. */
export function omnidLaunchFailureRanProcess(error: Error): boolean {
  return error instanceof OmnidLaunchReadinessError
}
