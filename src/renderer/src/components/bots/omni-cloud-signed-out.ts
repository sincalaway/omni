// Whether a bot's Omni Cloud features wait on this window's Omni sign-in.
import { useAppStore } from '@/store'
import { useBotHostConnectorStatus } from '@/lib/bot-catalog'
import { omniCloudNeedsSignIn } from '../../../../shared/bots/host-omni-sign-in'
import type { OmniProfileAuthStatus } from '../../../../shared/omni-profiles/omni-profiles'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'

function signedOut(status: OmniProfileAuthStatus | null): boolean {
  return status?.state === 'local' || status?.state === 'reconnect-required'
}

/** `useOmniCloudSignedOut` for code outside React. */
export function readOmniCloudSignedOut(hostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID): boolean {
  return (
    hostId === LOCAL_EXECUTION_HOST_ID && signedOut(useAppStore.getState().omniProfileAuthStatus)
  )
}

/**
 * Whether Omni Cloud features of `hostId`'s bots wait on this window's sign-in. Only this computer's:
 * Sign in here signs in this desktop, never a paired server.
 */
export function useOmniCloudSignedOut(hostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID): boolean {
  return useAppStore(
    (state) => hostId === LOCAL_EXECUTION_HOST_ID && signedOut(state.omniProfileAuthStatus)
  )
}

/**
 * Whether this computer's bots wait on its Omni sign-in: signed out, or signed in with a sign-in Omni
 * Cloud refuses (its bots.list connector status), which only signing in again fixes.
 */
export function useOmniCloudNeedsSignIn(): boolean {
  const signedOut = useOmniCloudSignedOut(LOCAL_EXECUTION_HOST_ID)
  const connector = useBotHostConnectorStatus(LOCAL_EXECUTION_HOST_ID)
  return signedOut || omniCloudNeedsSignIn(connector)
}
