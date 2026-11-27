import { errorMessage } from '../../../shared/errors/error-message'
import {
  OmnidPreflightUnansweredError,
  preflightInstalledOmnid
} from '../install/omnid-remote-preflight'

type OmnidCandidatePreflightFailure = {
  // A failed preflight is remembered as host incompatibility; an unanswered one is retried next connect.
  code: 'omnid_candidate_preflight_failed' | 'omnid_candidate_preflight_unanswered'
  failure: string
}

/** Preflight before any stop; asked to, the candidate also names the daemon generations under the served data root. */
export async function preflightOmnidCandidate(
  options: Omit<Parameters<typeof preflightInstalledOmnid>[0], 'probeDaemonsUnder'> & {
    userDataDir: string
  },
  probeDaemons: boolean
): Promise<
  { hostDaemonProtocols: readonly number[] | undefined } | OmnidCandidatePreflightFailure
> {
  try {
    const answer = await preflightInstalledOmnid({
      ...options,
      ...(probeDaemons ? { probeDaemonsUnder: options.userDataDir } : {})
    })
    return { hostDaemonProtocols: answer.liveDaemonProtocols ?? undefined }
  } catch (error) {
    options.signal?.throwIfAborted()
    return {
      code:
        error instanceof OmnidPreflightUnansweredError
          ? 'omnid_candidate_preflight_unanswered'
          : 'omnid_candidate_preflight_failed',
      failure: `Candidate profile preflight failed; the incumbent was not stopped: ${errorMessage(error)}`
    }
  }
}
