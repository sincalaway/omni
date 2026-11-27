import { once } from 'node:events'
import { homedir } from 'node:os'
import { app, ipcMain, shell } from 'electron'
import { spawnDetachedWithoutInheritance } from '@omni/process-host/isolated-detached-spawn'
import {
  OMNI_UNINSTALL_STEPS,
  type OmniUninstallFinishAction,
  type OmniUninstallPlan,
  type OmniUninstallRunStepArgs
} from '../../shared/uninstall/omni-uninstall-types'
import { getClaudeAgentViewService } from '../claude/agent-view/agent-view-service'
import type { Store } from '../persistence/loading-store/store'
import { getLinuxRootPackageType } from '../updater/linux-package/linux-update-package-type'
import {
  findWindowsUninstaller,
  resolveOmniInstallIdentity
} from '../uninstall/omni-install-identity'
import {
  buildOmniUninstallPlan,
  runOmniUninstallStep,
  type OmniUninstallHost
} from '../uninstall/omni-uninstall-cleanup'
import {
  listOmniUninstallSshHosts,
  removeOmniUninstallSshHostHooks
} from '../uninstall/omni-uninstall-ssh-hosts'
import { stopTerminalDaemonsForUninstall } from '../daemon/providers/lifecycle/daemon-uninstall-shutdown'
import { isLocalTerminalDaemonLive } from '../daemon/launch/local-terminal-daemon-stop'
import { readLocalCliInstallStatus, removeLocalCliRegistration } from './cli'

async function createHost(store: Store): Promise<OmniUninstallHost> {
  const userDataPath = app.getPath('userData')
  return {
    platform: process.platform,
    homeDir: homedir(),
    userDataPath,
    uid: process.getuid?.() ?? 0,
    identity: await resolveOmniInstallIdentity({
      platform: process.platform,
      isPackaged: app.isPackaged,
      exePath: app.getPath('exe'),
      homeDir: homedir(),
      env: process.env,
      linuxPackageType: process.platform === 'linux' ? getLinuxRootPackageType() : null
    }),
    disableAgentStatusHooks: async () => {
      await store.updateSettingsAndFlush(
        { agentStatusHooksEnabled: false },
        { notifyListeners: true }
      )
      // Settle the agent-view disable so it can't rewrite the marker after cleanup deletes it.
      await getClaudeAgentViewService().reconcile(store.getSettings())
    },
    getCliStatus: readLocalCliInstallStatus,
    removeCli: removeLocalCliRegistration,
    listHosts: () => listOmniUninstallSshHosts(userDataPath),
    removeHostHooks: (hostId) => removeOmniUninstallSshHostHooks(userDataPath, hostId),
    isTerminalDaemonLive: () => isLocalTerminalDaemonLive(userDataPath),
    stopTerminalDaemon: () => stopTerminalDaemonsForUninstall(userDataPath)
  }
}

async function openWindowsUninstaller(appPath: string | null): Promise<void> {
  const uninstaller =
    process.platform === 'win32' && appPath ? await findWindowsUninstaller(appPath) : null
  if (!appPath || !uninstaller) {
    throw new Error('The Omni uninstaller was not found.')
  }
  const child = spawnDetachedWithoutInheritance({ program: uninstaller, args: [], cwd: appPath })
  child.unref()
  // Quit only once it starts; a refused launch rejects to Settings' error toast.
  await once(child, 'spawn')
}

export function registerOmniUninstallHandlers(store: Store): void {
  // Steps update the plan the renderer last read, so retries keep earlier results.
  let current: OmniUninstallPlan | null = null

  ipcMain.handle('omniUninstall:getPlan', async (): Promise<OmniUninstallPlan> => {
    current = await buildOmniUninstallPlan(await createHost(store))
    return current
  })

  ipcMain.handle(
    'omniUninstall:runStep',
    async (_event, args: OmniUninstallRunStepArgs): Promise<OmniUninstallPlan> => {
      if (!OMNI_UNINSTALL_STEPS.includes(args?.step)) {
        throw new Error(`Unknown uninstall step: ${String(args?.step)}`)
      }
      const only = Array.isArray(args.only)
        ? args.only.filter((id): id is string => typeof id === 'string')
        : undefined
      const host = await createHost(store)
      current = await runOmniUninstallStep(
        current ?? (await buildOmniUninstallPlan(host)),
        args.step,
        host,
        only
      )
      return current
    }
  )

  ipcMain.handle(
    'omniUninstall:finish',
    async (_event, action: OmniUninstallFinishAction): Promise<void> => {
      const appPath = current?.appPath ?? (await createHost(store)).identity.appPath
      if (action === 'reveal-app') {
        if (appPath) {
          shell.showItemInFolder(appPath)
        }
        return
      }
      if (action === 'open-windows-uninstaller') {
        await openWindowsUninstaller(appPath)
        app.quit()
        return
      }
      if (action === 'quit') {
        app.quit()
      }
    }
  )
}
