import { findKeybindingActionsForBinding } from '../../../../../shared/keybindings/formatting'
import { getKeybindingDefinition } from '../../../../../shared/keybindings/definitions'
import type { KeybindingOverrides } from '../../../../../shared/keybindings/types'

/** Omni's own shortcuts a plugin binding would replace, by title. */
export function shadowedKeybindingTitles(
  binding: string,
  platform: NodeJS.Platform,
  overrides?: KeybindingOverrides
): string[] {
  return findKeybindingActionsForBinding(binding, platform, overrides).map(
    (actionId) => getKeybindingDefinition(actionId)?.title ?? actionId
  )
}
