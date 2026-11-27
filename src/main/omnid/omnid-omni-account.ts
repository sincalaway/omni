import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { botAccountSwitchBlocker } from '../bots/bot-account-switch-blocker'
import { OmniAccountService } from '../omni-profiles/omni-account-service'
import { flushUnsavedCloudSessions } from '../omni-profiles/cloud-session/profile-cloud-session-owner'
import { installOmniServerSignIn, OmniServerSignIn } from '../omni-profiles/omni-server-sign-in'
import { GoogleConnect, installGoogleConnect } from '../google/google-connect'
import type { BotController } from '../bots/bot-controller'
import type { ConnectorCloud } from '../connector-cloud/connector-cloud'
import type { OmnidRelay } from './omnid-relay'
import type { BackendServiceCleanup } from '../backend/service-composition'
import { omnidServedProfileId } from './omnid-served-profile'
import type * as OmnidConnector from './omnid-connector'
import { scheduleTeamPolicyRefresh } from '../omni-profiles/cloud-auth/team-policy-refresh'

/** The daemon's relay host and its Omni account, which signs the relay in and out. */
export async function installOmnidRelayAndAccount(
  runtime: Parameters<typeof installOmnidOmniAccount>[0],
  registerCleanup: (cleanup: BackendServiceCleanup) => void
): Promise<OmnidRelay> {
  const { createOmnidRelay } = await import('./omnid-relay')
  const relay = createOmnidRelay(registerCleanup)
  installOmnidOmniAccount(runtime, relay, registerCleanup)
  return relay
}

/** The daemon's connector host, loaded on first use like its relay. */
export async function installOmnidConnectorHost(
  ...args: Parameters<typeof OmnidConnector.installOmnidConnector>
): Promise<ReturnType<typeof OmnidConnector.installOmnidConnector>> {
  const { installOmnidConnector } = await import('./omnid-connector')
  return installOmnidConnector(...args)
}

/** omnid's Omni account: signed in only through a client that relays the code, never a browser here. */
export function installOmnidOmniAccount(
  runtime: {
    bots: Pick<BotController, 'list'>
    serveOmniProfile: (profileId: string) => void
    getConnectorCloud: () => Pick<
      ConnectorCloud,
      'accountChanged' | 'signOutStarted' | 'signOutFinished' | 'signedIn'
    > | null
  },
  relay: Pick<OmnidRelay, 'accountChanged' | 'signOutStarted'>,
  registerCleanup: (cleanup: BackendServiceCleanup) => void,
  /** The profile omnid serves, chosen at startup. */
  profileId = omnidServedProfileId()
): void {
  if (profileId) {
    runtime.serveOmniProfile(profileId)
  }
  const account = new OmniAccountService({
    openBrowser: async () => {
      throw new Error(
        'This server has no browser. Sign it in from a paired client or `omni auth login`.'
      )
    },
    accountBoundLinks: botAccountSwitchBlocker({
      bots: () => runtime.bots,
      profileId: () => profileId
    }),
    // A sign-out or switch on this server stops its relay and connector at once, as on the desktop.
    hooks: {
      onAuthMutation: () => {
        relay.accountChanged()
        runtime.getConnectorCloud()?.accountChanged()
      },
      onSignedIn: () => runtime.getConnectorCloud()?.signedIn(),
      onBeforeSignOut: () => {
        relay.signOutStarted()
        runtime.getConnectorCloud()?.signOutStarted()
      },
      onAfterSignOut: () => runtime.getConnectorCloud()?.signOutFinished()
    }
  })
  const server = new OmniServerSignIn({ account })
  installOmniServerSignIn(server)
  server.startDailyRefresh()
  registerCleanup(scheduleTeamPolicyRefresh(account))
  // A rotation saved only in memory would be replayed after restart and end the session family.
  getAppEnvironment().onWillQuit(flushUnsavedCloudSessions)
  registerCleanup(() => installOmniServerSignIn(null))
  // No browser here: Google sign-in prints its link and takes the pasted address, or a paired desktop's.
  installGoogleConnect(new GoogleConnect())
  registerCleanup(() => installGoogleConnect(null))
}
