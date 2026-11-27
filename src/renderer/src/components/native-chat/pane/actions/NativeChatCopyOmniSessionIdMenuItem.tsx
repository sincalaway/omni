import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

export type CopyOmniIdMenuItemCopy = {
  label: string
  tooltip: string
  copied: string
  failed: string
}

// Module level: React Compiler can't lower try/catch/finally inside a component.
async function copyOmniId(
  resolveOmniSessionId: () => Promise<string | null>,
  copy: CopyOmniIdMenuItemCopy,
  onSettled: (() => void) | undefined
): Promise<void> {
  try {
    const omniSessionId = await resolveOmniSessionId()
    if (omniSessionId) {
      await window.api.ui.writeClipboardText(omniSessionId)
      toast.success(copy.copied)
    } else {
      toast.error(copy.failed)
    }
  } catch {
    toast.error(copy.failed)
  } finally {
    onSettled?.()
  }
}

/** Copies an Omni id the host resolves at click, `omni_session_id:<id>`; null resolves as a failure. */
export function CopyOmniIdMenuItem({
  resolveOmniSessionId,
  copy,
  onSettled
}: {
  resolveOmniSessionId: () => Promise<string | null>
  copy: CopyOmniIdMenuItemCopy
  onSettled?: () => void
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuItem onSelect={() => void copyOmniId(resolveOmniSessionId, copy, onSettled)}>
          <Copy />
          {copy.label}
        </DropdownMenuItem>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={8} className="max-w-[220px]">
        {copy.tooltip}
      </TooltipContent>
    </Tooltip>
  )
}

/** Copies the chat's Omni session ID from the host: `omni_session_id:<root>`, which `/clear` keeps. */
export function NativeChatCopyOmniSessionIdMenuItem({
  resolveOmniSessionId
}: {
  resolveOmniSessionId: () => Promise<string | null>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <CopyOmniIdMenuItem
      resolveOmniSessionId={resolveOmniSessionId}
      copy={{
        label: t('components.native-chat.contextMenu.copyOmniSessionId', 'Copy Omni Session ID'),
        tooltip: t(
          'components.native-chat.contextMenu.omniSessionIdTooltip',
          "Omni's ID for this chat, separate from the agent CLI's own session ID. Agents use it to refer to each other through Omni."
        ),
        copied: t(
          'components.native-chat.contextMenu.omniSessionIdCopied',
          'Omni session ID copied'
        ),
        failed: t(
          'components.native-chat.contextMenu.omniSessionIdCopyFailed',
          'Unable to copy Omni session ID'
        )
      }}
    />
  )
}
