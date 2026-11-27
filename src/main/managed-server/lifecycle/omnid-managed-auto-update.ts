import {
  planManagedOmnidAutoUpdate,
  type ManagedOmnidAutoUpdateSkip
} from './omnid-managed-update-decision'
import { OmnidCrashLoopError } from './omnid-managed-crash-loop'
import { materializeOmnidArtifact } from '../../omnid/artifact-slots/omnid-artifact-materializer'
import {
  OmnidArtifactsUnavailableError,
  OmnidHostUnsupportedError
} from '../../omnid/diagnostics/omnid-host-unavailable'
import { findIncompleteManagedOmnidMigration } from './omnid-managed-migration-status'
import { OMNID_ACTIVATION_FENCE_BUSY_CODE } from '../activation/omnid-activation-fence-hold'
import { resolveLinkedOmnidContext } from './omnid-managed-runtime-context'
import { runManagedOmnidUpdate } from './omnid-runtime-maintenance'
import { withManagedOmnidLifecycle } from './omnid-managed-lifecycle'
import type { OmnidUpdateDeferCode } from '../activation/omnid-update-plan'
import { readLocalFullVersion } from '../install/remote-versioned-install'

export type ManagedOmnidAutoUpdateOutcome =
  | { outcome: 'skipped'; reason: ManagedOmnidAutoUpdateSkip }
  | { outcome: 'updated'; activeVersion: string }
  | { outcome: 'deferred'; code: string; reason: string }
  /** Candidate rejection or update failure; consult host state before assuming the incumbent serves. */
  | { outcome: 'failed'; reason: string }

const WAITING_CODES: ReadonlySet<string> = new Set<
  OmnidUpdateDeferCode | typeof OMNID_ACTIVATION_FENCE_BUSY_CODE
>([
  OMNID_ACTIVATION_FENCE_BUSY_CODE,
  'omnid_update_terminals_running',
  'omnid_update_terminal_census_unavailable',
  'omnid_update_strands_live_terminals',
  'omnid_update_daemon_protocol_unverifiable',
  'omnid_update_ends_in_process_terminals'
])

/** Temporary deferrals retry on later connects; interrupted activations require recovery. */
export function isWaitingOmnidUpdateDeferral(code: string): boolean {
  return WAITING_CODES.has(code)
}

export async function autoUpdateManagedOmnidEnvironment(
  userDataPath: string,
  args: {
    environmentId: string
    appVersion: string
    /** Read under the lifecycle lock to observe prior overlapping attempts. */
    failedBefore: () => boolean
    onUpdating: () => void
  }
): Promise<ManagedOmnidAutoUpdateOutcome> {
  return await withManagedOmnidLifecycle(userDataPath, args.environmentId, async (managed) => {
    // Restarting during migration would race cutover staging.
    if (findIncompleteManagedOmnidMigration(userDataPath, managed.environment.id)) {
      return { outcome: 'skipped', reason: 'migrating' }
    }
    const context = await resolveLinkedOmnidContext(managed.environment, managed.deployment)
    const candidateVersion = await bundledManagedOmnidVersion(context.serverTarget)
    const plan = planManagedOmnidAutoUpdate({
      record: context.activationRecord,
      candidateVersion,
      appVersion: args.appVersion,
      failedBefore: args.failedBefore()
    })
    if (plan.action === 'skip') {
      return { outcome: 'skipped', reason: plan.reason }
    }
    args.onUpdating()
    let lockedSkip: ManagedOmnidAutoUpdateSkip | null = null
    try {
      const result = await runManagedOmnidUpdate(userDataPath, managed, context, {
        // Another desktop may activate or stop a newer build during upload; recheck under the fence.
        admitRecord: (record) => {
          const locked = planManagedOmnidAutoUpdate({
            record,
            candidateVersion,
            appVersion: args.appVersion,
            failedBefore: false
          })
          if (locked.action === 'update') {
            return null
          }
          lockedSkip = locked.reason
          return `Auto-update skipped under the host fence: ${locked.reason}.`
        }
      })
      if (lockedSkip) {
        return { outcome: 'skipped', reason: lockedSkip }
      }
      if (result.outcome !== 'deferred') {
        return { outcome: 'updated', activeVersion: result.activeVersion }
      }
      return isWaitingOmnidUpdateDeferral(result.code)
        ? { outcome: 'deferred', code: result.code, reason: result.reason }
        : { outcome: 'failed', reason: result.reason }
    } catch (error) {
      // The host already runs this build; the brake's reason shows on its server status instead.
      if (error instanceof OmnidCrashLoopError) {
        return { outcome: 'skipped', reason: 'current' }
      }
      return { outcome: 'failed', reason: error instanceof Error ? error.message : String(error) }
    }
  })
}

type OmnidTarget = Parameters<typeof materializeOmnidArtifact>[0]

// Packaged templates cannot change during this session; avoid repeated hashing.
const bundledVersions = new Map<OmnidTarget, Promise<string | null>>()

/** This build's omnid version for `target`; null when the build bundles none for it. */
export function bundledManagedOmnidVersion(target: OmnidTarget): Promise<string | null> {
  let version = bundledVersions.get(target)
  if (!version) {
    version = materializeOmnidArtifact(target).then(readLocalFullVersion, (error: unknown) => {
      if (
        error instanceof OmnidHostUnsupportedError ||
        error instanceof OmnidArtifactsUnavailableError
      ) {
        return null
      }
      throw error
    })
    // A transient local failure must not stick for the session.
    version.catch(() => bundledVersions.delete(target))
    bundledVersions.set(target, version)
  }
  return version
}
