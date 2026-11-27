/** Main → renderer: a WSL distro's omnid started an agent without the selected managed account,
 *  because it predates `agent-session.account-env.v1`. Sent at most once per distro per run. */
export const WSL_OMNID_ACCOUNT_NOT_APPLIED_CHANNEL = 'runtimeEnvironments:wslAccountNotApplied'

export type WslOmnidAccountNotAppliedEvent = { distro: string }
