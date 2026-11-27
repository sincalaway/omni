import { hasModernAutomationLaunchSetup } from '../../../../shared/automations/launch/automation-launch-setup'
import { automationCanonicalLaunchSetup } from '../../../../shared/automations/launch/automation-canonical-launch-setup'
import { AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY } from '../../../../shared/automations/automation-runtime-capabilities'
import {
  parseOmnidMigrationCatalogAbortResult,
  parseOmnidMigrationCatalogState
} from '../../../../shared/omnid-migration/omnid-migration-catalog-state'

import type {
  OmnidMigrationCatalogAbortResult,
  OmnidMigrationCatalogState,
  OmnidMigrationManifest
} from '../../../../shared/omnid-migration/omnid-migration-manifest'

import {
  findUnsupportedMigrationBlobKind,
  omnidMigrationBlobKindUnsupportedBlocker
} from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'

import type { OmnidMigrationBlobDescriptor } from '../../../../shared/omnid-migration/omnid-migration-blob-transfer'
import { omnidMigrationManifestBlobs } from '../../../../shared/omnid-migration/omnid-migration-automation-run-history'
import { parsePairingCode } from '../../../../shared/remote-runtime/pairing/pairing'
import { assertOmnidMigrationRequestFits } from './omnid-migration-request-budget'
import { hasExtraAgentArgs } from '../../../../shared/agent-launch/startup/automation-extra-agent-args'
import { requiredOmnidMigrationSourceCapability } from '../../../../shared/omnid-migration/omnid-migration-source-kind'
import type { CatalogRequestOptions } from './omnid-migration-request'
import { sendSupportedMigrationRequest } from './omnid-migration-request'

type OmnidCatalogMigrationOperation = 'abort' | 'commit' | 'stage' | 'state'

const METHOD_BY_OPERATION: Record<OmnidCatalogMigrationOperation, string> = {
  abort: 'omnid.migration.abortCatalog',
  commit: 'omnid.migration.commitCatalog',
  stage: 'omnid.migration.stageCatalog',
  state: 'omnid.migration.catalogState'
}

export function stageRemoteOmnidMigrationCatalog(
  pairingCode: string,
  manifest: OmnidMigrationManifest,
  options: CatalogRequestOptions = {}
): Promise<OmnidMigrationCatalogState> {
  return requestCatalogState(pairingCode, 'stage', manifest, options)
}

/** Expected blobs make the destination refuse incomplete commits. */
export async function commitRemoteOmnidMigrationCatalog(
  pairingCode: string,
  manifest: OmnidMigrationManifest,
  options: CatalogRequestOptions & {
    expectedBlobs?: readonly OmnidMigrationBlobDescriptor[]
  } = {}
): Promise<OmnidMigrationCatalogState> {
  const result = await request(pairingCode, 'commit', manifest, options, options.expectedBlobs)
  return parseOmnidMigrationCatalogState(result, manifest)
}

export function readRemoteOmnidMigrationCatalogState(
  pairingCode: string,
  manifest: OmnidMigrationManifest,
  options: CatalogRequestOptions = {}
): Promise<OmnidMigrationCatalogState> {
  return requestCatalogState(pairingCode, 'state', manifest, options)
}

export async function abortRemoteOmnidMigrationCatalog(
  pairingCode: string,
  manifest: OmnidMigrationManifest,
  options: CatalogRequestOptions = {}
): Promise<OmnidMigrationCatalogAbortResult> {
  const result = await request(pairingCode, 'abort', manifest, options)
  const parsed = parseOmnidMigrationCatalogAbortResult(result, manifest)
  // Older already-absent replies prove no durability, unlike real aborts.
  if (parsed.state === 'absent' && !parsed.aborted && parsed.durableAbsent !== true) {
    throw new Error('omnid_migration_abort_durability_unverifiable:destination_update_required')
  }
  return parsed
}

async function requestCatalogState(
  pairingCode: string,
  operation: Exclude<OmnidCatalogMigrationOperation, 'abort'>,
  manifest: OmnidMigrationManifest,
  options: CatalogRequestOptions
): Promise<OmnidMigrationCatalogState> {
  const result = await request(pairingCode, operation, manifest, options)
  return parseOmnidMigrationCatalogState(result, manifest)
}

async function request(
  pairingCode: string,
  operation: OmnidCatalogMigrationOperation,
  manifest: OmnidMigrationManifest,
  options: CatalogRequestOptions,
  expectedBlobs: readonly OmnidMigrationBlobDescriptor[] = []
): Promise<unknown> {
  const pairing = parsePairingCode(pairingCode)
  if (!pairing) {
    throw new Error('omnid_migration_pairing_code_invalid')
  }
  // Preserve exact { manifest } wire shape for blob-free and SSH moves.
  const params = expectedBlobs.length > 0 ? { manifest, expectedBlobs } : { manifest }
  // Validation-size limits can exceed sealed-frame capacity; reject before the host closes the socket.
  assertOmnidMigrationRequestFits(params)
  const imports = operation === 'stage' || operation === 'commit'
  const carriesExtraAgentArgs =
    imports &&
    (manifest.payload.dormantState?.automations ?? []).some((automation) =>
      hasExtraAgentArgs(automation.extraAgentArgs)
    )
  // An older host would drop the blob a manifest names and import without its rows.
  const requiredBlobs = imports
    ? [...expectedBlobs, ...omnidMigrationManifestBlobs(manifest)]
    : expectedBlobs
  const response = await sendSupportedMigrationRequest(
    pairing,
    METHOD_BY_OPERATION[operation],
    params,
    options,
    carriesExtraAgentArgs,
    // Recheck source capabilities on every operation; older hosts may misparse non-SSH sources.
    requiredOmnidMigrationSourceCapability(manifest.source),
    // Hosts without blob capability would strip expectedBlobs and commit unchecked.
    (capabilities) => {
      if (
        imports &&
        (manifest.payload.dormantState?.automations ?? []).some((automation) =>
          hasModernAutomationLaunchSetup(automationCanonicalLaunchSetup(automation))
        ) &&
        !capabilities.includes(AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY)
      ) {
        throw new Error(
          'Update Omni on the destination host to keep automation agent launch settings.'
        )
      }
      const unsupported = findUnsupportedMigrationBlobKind(requiredBlobs, capabilities)
      if (unsupported) {
        throw new Error(omnidMigrationBlobKindUnsupportedBlocker(unsupported))
      }
    }
  )
  if (!response.ok) {
    throw new Error(`omnid_migration_${operation}_failed:${response.error.message}`)
  }
  return response.result
}
