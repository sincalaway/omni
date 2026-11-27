import { test } from '../desktop/electron-fixtures/omni-app'
import { expect } from '@stablyai/playwright-test'
import {
  configureGoldenStubAgent,
  getGoldenStubAgentLaunchEnv,
  GOLDEN_STUB_EXIT_MARKER,
  launchGoldenStubAgentFromNewTab
} from './golden-stub-agent'
import {
  ensureTerminalVisible,
  waitForActiveWorktree,
  waitForSessionReady
} from '../desktop/renderer-probes/store'
import { waitForRestoredTerminalInputReady } from '../terminal/readiness/restored-terminal-input-readiness'
import { focusActiveTerminalInput, waitForActivePanePtyId } from '../terminal/input/terminal'
import { waitForTerminalOutput } from '../terminal/layout/terminal-pane-operations'

test.use({ launchEnv: getGoldenStubAgentLaunchEnv() })

// Split the marker so terminal input echo cannot impersonate successful shell execution.
function buildSplitMarkerEcho(prefix: string, suffix: string): { command: string; marker: string } {
  const command =
    process.platform === 'win32'
      ? `Write-Output ('${prefix}' + '${suffix}')`
      : `echo "${prefix}""${suffix}"`
  return { command, marker: `${prefix}${suffix}` }
}

test('opens a clean live shell after an agent exits', async ({ omniPage }) => {
  await waitForSessionReady(omniPage)
  await waitForActiveWorktree(omniPage)
  await ensureTerminalVisible(omniPage)
  await configureGoldenStubAgent(omniPage)
  await launchGoldenStubAgentFromNewTab(omniPage)

  await omniPage.keyboard.type('exit')
  await omniPage.keyboard.press('Enter')
  await waitForTerminalOutput(omniPage, GOLDEN_STUB_EXIT_MARKER, 15_000)

  const tabsBeforeShell = await omniPage.locator('[data-testid="sortable-tab"]').count()
  await omniPage.getByRole('button', { name: 'New tab' }).click({ force: true })
  await omniPage
    .getByRole('menu')
    .getByRole('button', { name: /New Terminal/i })
    .first()
    .click({ force: true })
  await expect(omniPage.locator('[data-testid="sortable-tab"]')).toHaveCount(tabsBeforeShell + 1)
  const shellPtyId = await waitForActivePanePtyId(omniPage)
  // A bound pane can precede transport readiness; wait or marker keystrokes may be dropped.
  expect(await waitForRestoredTerminalInputReady(omniPage, shellPtyId)).toBe(true)

  const afterAgent = buildSplitMarkerEcho('after-', 'agent')
  await focusActiveTerminalInput(omniPage)
  await omniPage.keyboard.type(afterAgent.command)
  await omniPage.keyboard.press('Enter')
  await waitForTerminalOutput(omniPage, afterAgent.marker, 15_000)

  const afterShiftEnter = buildSplitMarkerEcho('after-shift-', 'enter')
  await omniPage.keyboard.press('Shift+Enter')
  await omniPage.keyboard.type(afterShiftEnter.command)
  await omniPage.keyboard.press('Enter')
  await waitForTerminalOutput(omniPage, afterShiftEnter.marker, 15_000)
  await expect(omniPage.locator('[data-testid="sortable-tab"]')).toHaveCount(tabsBeforeShell + 1)
})
