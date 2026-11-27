// Host-advertised: omniAccount.* lets a client sign this host's Omni account in and out.
export const OMNI_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY =
  'omni-account.server-sign-in.v1' as const

// Host-advertised: `omniAccount.signIn.start` takes `approveInBrowser`, so nothing is pasted back.
export const OMNI_ACCOUNT_APPROVE_IN_BROWSER_RUNTIME_CAPABILITY =
  'omni-account.server-sign-in.approve-in-browser.v1' as const
