export const OMNI_RUNTIME_RPC_FEATURE_INTERACTION_SOURCE_KEY = '__omniFeatureInteractionSource'

export const OMNI_RUNTIME_RPC_BROWSER_UI_SOURCE = 'browser-pane-ui'

export function withBrowserPaneUiRuntimeRpcSource(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {
      [OMNI_RUNTIME_RPC_FEATURE_INTERACTION_SOURCE_KEY]: OMNI_RUNTIME_RPC_BROWSER_UI_SOURCE
    }
  }
  return {
    ...value,
    [OMNI_RUNTIME_RPC_FEATURE_INTERACTION_SOURCE_KEY]: OMNI_RUNTIME_RPC_BROWSER_UI_SOURCE
  }
}

export function isBrowserPaneUiRuntimeRpcParams(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>)[OMNI_RUNTIME_RPC_FEATURE_INTERACTION_SOURCE_KEY] ===
      OMNI_RUNTIME_RPC_BROWSER_UI_SOURCE
  )
}
