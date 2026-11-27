import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  getManagedOmnidFenceEnvironmentId,
  managedOmnidServerName
} from '../../../shared/remote-runtime/ssh/managed-omnid-ssh-owner'
import { listEnvironments } from '../../../shared/remote-runtime/host-store/runtime-environment-store'
import { findOmnidMigrationSourceCutoverForTarget } from '../../persistence/migrating-omnid-catalog/cutover-journals/omnid-migration-cutover-journal'
import { abandonOmnidConversion } from '../../managed-server/migration/cutover/omnid-conversion-abandon'
import { retainOmnidMigrationSource } from '../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-source-retention'
import { enableMovedOmnidAutomationsForTarget } from '../../persistence/migrating-omnid-catalog/retained-source/omnid-migration-moved-automations'
import { hasOmnidTemplate } from '../../omnid/artifact-slots/omnid-artifact-materializer'
import { isOmnidHostUnavailableFixableOnHost } from '../../omnid/diagnostics/omnid-host-unavailable'
import { managedServerUpdateDeps } from '../../ssh/host-server/managed-server-update-deps'
import { ensureOmnidManagedTunnel } from '../../managed-server/lifecycle/omnid-managed-tunnel'
import { verifyOmnidManagedServing } from '../../managed-server/lifecycle/omnid-managed-serving-verify'
import { convertSshTargetToManagedOmnid } from '../../managed-server/lifecycle/omnid-runtime-conversion'
import {
  omnidMigrationDestinationFor,
  omnidServerAutomationEnablerFor,
  omnidServerFolderCatalogFor,
  omnidServerRepositoriesFor
} from '../../managed-server/lifecycle/omnid-runtime-conversion-wiring'
import { createManagedOmnidEnvironment } from '../../managed-server/lifecycle/omnid-runtime-deployment'
import type { HostServerOnConnectDeps } from '../../ssh/host-server/ssh-host-server-on-connect'
import {
  censusSshHostRelaysBeforeSession,
  relayTerminalsOnConnect
} from '../../ssh/legacy-relay/endpoints/ssh-host-relay-terminals-on-connect'
import { requireManagedOmnidInfrastructure } from '../../managed-server/lifecycle/omnid-managed-runtime-context'
import { censusHostRelayTerminalsFor } from '../../ssh/legacy-relay/endpoints/ssh-host-relay-census-for-target'
import { setSshHostServerStatus } from '../../ssh/host-server/ssh-host-server-status'
import { trackSshHostServerEvent } from '../../ssh/host-server/ssh-host-server-telemetry'
import { knownSshHostPlatform } from '../../ssh/remote-host/ssh-host-platform-memo'
import { knownOmnidTunnelTransport } from '../../managed-server/lifecycle/omnid-tunnel-transport-memo'
import { getSshTargetRegistryStore } from '../../ssh/targets/ssh-target-registry'
import { releaseUnreachableOmnidSetup } from '../../managed-server/migration/cutover/omnid-unreachable-setup-release'
import { broadcastSshState } from './ssh-renderer-broadcast'
import { connectInFlight } from './ssh-connect-attempt-registry'
import { startLegacyRelayBridge } from '../../ssh/legacy-relay/bridge/legacy-relay-bridge-registry'
import { isBridgeableLease } from '../../ssh/legacy-relay/bridge/legacy-relay-bridge-leases'

export function hostServerOnConnectDeps(userDataPath: string): HostServerOnConnectDeps {
  const registry = getSshTargetRegistryStore()!
  const claims = registry.getOmnidRuntimeClaims()
  const store = registry.getOmnidMigrationSource()
  const appVersion = getAppEnvironment().getVersion()
  const isRegistered = async (environmentId: string): Promise<boolean> =>
    (await listEnvironments(userDataPath)).some((entry) => entry.id === environmentId)
  return {
    // A fence alone may be unfinished setup; only registered servers count.
    managedEnvironmentId: async (target) => {
      const environmentId = getManagedOmnidFenceEnvironmentId(target)
      return environmentId && (await isRegistered(environmentId)) ? environmentId : null
    },
    ensureTunnel: async (environmentId) => {
      await ensureOmnidManagedTunnel(userDataPath, environmentId)
    },
    ensureServing: (environmentId) => verifyOmnidManagedServing(userDataPath, environmentId),
    retainCommittedSource: async (target) => {
      const head = findOmnidMigrationSourceCutoverForTarget(userDataPath, target.id)
      if (head?.phase !== 'destination-committed') {
        return 0
      }
      await retainOmnidMigrationSource(userDataPath, head.migrationId, store)
      // Retry what earlier connects could not reach the server to re-enable.
      const environment = (await listEnvironments(userDataPath)).find(
        (entry) => entry.id === head.destinationEnvironmentId
      )
      return environment
        ? enableMovedOmnidAutomationsForTarget(
            userDataPath,
            target.id,
            omnidServerAutomationEnablerFor(environment)
          )
        : 0
    },
    hasTemplate: hasOmnidTemplate,
    recordedUnavailable: (target) =>
      target.managedServerUnavailable?.appVersion === appVersion
        ? target.managedServerUnavailable.reason
        : null,
    recordUnavailable: (target, reason) => {
      if (!isOmnidHostUnavailableFixableOnHost(reason)) {
        registry.updateTarget(target.id, { managedServerUnavailable: { reason, appVersion } })
      }
    },
    ...managedServerUpdateDeps(userDataPath),
    isEmptyHost: (target) => {
      // An interrupted empty-host deploy passes its own claim, recorded by its provisioning intent.
      const environmentId = getManagedOmnidFenceEnvironmentId(target)
      return claims.preflight(
        target.id,
        environmentId
          ? { environmentId, recorded: target.omnidProvisioning !== undefined }
          : undefined
      ).claimable
    },
    relayTerminals: (target) =>
      relayTerminalsOnConnect({
        store,
        targetId: target.id,
        censusHost: async () =>
          censusSshHostRelaysBeforeSession(
            await requireManagedOmnidInfrastructure().connectionManager.connect(target),
            target.id
          )
      }),
    deploy: (target) =>
      createManagedOmnidEnvironment(userDataPath, {
        name: target.omnidProvisioning?.name ?? managedOmnidServerName(target),
        sshTargetId: target.id
      }),
    convert: async (target, hostProof) => {
      // COMPAT(legacy-relay-bridge): find the panes old relays still run before the tabs remount.
      if (hostProof?.bridged) {
        await startLegacyRelayBridge(target.id)
      }
      const converted = await convertSshTargetToManagedOmnid(userDataPath, {
        sshTargetId: target.id,
        name: managedOmnidServerName(target),
        // The connect's own census already answered; a conversion before any session reuses it.
        censusHost: (host) =>
          hostProof ? Promise.resolve(hostProof) : censusHostRelayTerminalsFor(host)(),
        isBridgedPaneLease: isBridgeableLease,
        // Releasing the direct session here would cancel the connect that requested conversion.
        destinationFor: omnidMigrationDestinationFor,
        serverRepositoriesFor: omnidServerRepositoriesFor,
        serverFolderCatalogFor: omnidServerFolderCatalogFor,
        serverAutomationEnablerFor: omnidServerAutomationEnablerFor
      })
      // A quiet retry's refusal is not the user's attempt, so it keeps their consent.
      const quiet = connectInFlight.get(target.id)?.quiet?.active === true
      if (converted.outcome === 'converted' || (converted.outcome === 'refused' && !quiet)) {
        // Move-anyway consent covers one attempt; retain it on failure so held-fence verification can resume.
        registry.updateTarget(target.id, { managedServerLeaveBehind: undefined })
      }
      return converted
    },
    abandonDeploy: async (target) => {
      const environmentId =
        getManagedOmnidFenceEnvironmentId(target) ??
        getManagedOmnidFenceEnvironmentId(registry.getTarget(target.id))
      if (environmentId && !(await isRegistered(environmentId))) {
        claims.release(target.id, environmentId)
        await claims.flush()
      }
    },
    hasUnfinishedConversion: (target) => {
      const head = findOmnidMigrationSourceCutoverForTarget(userDataPath, target.id)
      return (
        head !== null &&
        !head.supersedesMigrationId &&
        (head.phase === 'source-fenced' || head.phase === 'destination-staged')
      )
    },
    abandonConversion: async (target) => {
      await abandonOmnidConversion({
        userDataPath,
        store,
        claims,
        targetId: target.id,
        destinationFor: omnidMigrationDestinationFor
      })
    },
    isFencedBeforeStaging: (target) =>
      findOmnidMigrationSourceCutoverForTarget(userDataPath, target.id)?.phase === 'source-fenced',
    releaseUnreachableSetup: (target) =>
      releaseUnreachableOmnidSetup({ userDataPath, claims, targetId: target.id }),
    // Read at report time: a deploy or conversion learns the platform while the decision runs.
    report: (target, event) =>
      trackSshHostServerEvent(
        event,
        knownSshHostPlatform(target.id),
        knownOmnidTunnelTransport(target.id)
      ),
    progress: (target, phase) => {
      // Cancelled decisions keep running; their progress must not revive connection status.
      const attempt = connectInFlight.get(target.id)
      if (!attempt || attempt.quiet?.active) {
        return
      }
      setSshHostServerStatus(target.id, { kind: 'setting-up', phase })
      broadcastSshState(target.id, {
        targetId: target.id,
        status: 'connecting',
        error: null,
        reconnectAttempt: 0
      })
    }
  }
}
