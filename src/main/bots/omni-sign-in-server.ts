import { hostname } from 'node:os'
import type { OmniSignInServer } from '../../shared/bots/host-omni-sign-in'

/** This host's name for its signed-out copy when it is a headless Omni server (`omni serve`, omnid),
 *  as `omni auth login` names it; null on a computer with Omni's window. */
export function omniSignInServer(runtime: { servesWithoutWindow(): boolean }): OmniSignInServer {
  return runtime.servesWithoutWindow() ? hostname().slice(0, 256) : null
}
