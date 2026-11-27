// How a bot's host that isn't signed in to Omni Cloud reads, and how it signs in. A headless Omni server has
// no Settings of its own: it signs in with `omni auth login` there, or from the bot's Connectors tab
// in Omni on the owner's computer, which runs the same sign-in on the server.

/**
 * Whether a host's link to Omni Cloud waits on its Omni sign-in: signed out, or signed in with a sign-in
 * Omni Cloud refuses (`needs-sign-in`). Either way nothing reaches its bots until it signs in again.
 */
export function omniCloudNeedsSignIn(status: string | null | undefined): boolean {
  return status === 'signed-out' || status === 'needs-sign-in'
}

/** The headless Omni server's hostname, as `omni auth login` and its approval page name it; null on a
 *  computer with Omni's window, which signs in from its own Settings; undefined when an older host
 *  didn't say which it is. */
export type OmniSignInServer = string | null | undefined

/** "This computer" or "This Omni server (box1)". */
export function thisHost(server: OmniSignInServer): string {
  return server ? `This Omni server (${server})` : 'This computer'
}

/** "This computer isn't signed in to Omni Cloud" (signed out, or a sign-in Omni Cloud refuses), or
 *  "This Omni server (box1) isn't signed in to Omni Cloud". */
export function hostNotSignedIn(server: OmniSignInServer): string {
  return `${thisHost(server)} isn't signed in to Omni Cloud`
}

/**
 * How a headless server signs in, for the bot to relay (`bot`) or for its owner to read (`owner`);
 * null on a computer with Omni's window. Only the owner signs in: whoever approves picks the account.
 */
export function serverSignInSteps(
  server: OmniSignInServer,
  botName: string,
  reader: 'bot' | 'owner'
): string | null {
  if (!server) {
    return null
  }
  // A sign-in Omni Cloud refuses is still signed in on the server, where only --switch starts again.
  const command = `\`omni auth login\` in a terminal on ${server} (\`omni auth login --switch\` if it says the server is already signed in)`
  return reader === 'bot'
    ? `Your owner can sign it in by running ${command}, or with Sign in on ${botName}'s Connectors tab in Omni on their computer.`
    : `Run ${command}, or use Sign in on ${botName}'s Connectors tab in Omni on your computer.`
}

/** For a host that didn't say whether it has a window (an older one): how it signs in if it has none. */
export function unknownHostSignInHint(server: OmniSignInServer): string | null {
  return server === undefined
    ? 'On a server with no Omni window, `omni auth login` on it signs it in.'
    : null
}

/** `text`, then how a headless server signs in when the host is one. */
export function withServerSignInSteps(
  text: string,
  server: OmniSignInServer,
  botName: string,
  reader: 'bot' | 'owner'
): string {
  const steps = serverSignInSteps(server, botName, reader)
  return steps ? `${text} ${steps}` : text
}
