import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preflightProfileStateRuntime } from '../../persistence/profile-state/startup/profile-state-runtime-preflight'
import {
  OMNID_STARTUP_PREFLIGHT_FLAG,
  OMNID_PROFILE_PREFLIGHT_TIMEOUT_MS,
  parseOmnidProfilePreflight,
  omnidProfilePreflightResponseSchema,
  type OmnidProfilePreflightResponse
} from '../../../shared/remote-runtime/omnid-distribution/omnid-profile-preflight'
import { readOmnidArtifactIdentity } from '../artifact-slots/omnid-artifact-identity'
import { OMNID_EXIT_CONFIGURATION } from '../serve-startup/omnid-configuration-exit'
import {
  OMNID_SERVER_ENTRY_FILENAME,
  OMNID_VERSION_FILENAME
} from '../../../shared/remote-runtime/omnid-distribution/omnid-artifacts'
import { OMNID_NODE_RUNTIME_IDENTITY } from '../../../shared/remote-runtime/omnid-distribution/omnid-node-runtime-identity'
import { runProcess } from '@omni/process-host'
import { preflightOmnidNativeRuntime } from '../native-runtime/omnid-runtime-native-preflight'
import { omnidCompileCacheEnv } from './omnid-compile-cache'
import {
  consumeOmnidStartupQualification,
  discardOmnidStartupQualification,
  isQualifiableOmnidSlot,
  omnidStartupQualificationKey,
  recordOmnidStartupQualification
} from './omnid-startup-qualification'
import {
  isRunningAsBundledOmnidRuntime,
  OmnidBundledRuntimeError,
  resolveBundledOmnidSlot
} from './omnid-bundled-runtime'

let pendingQualification: { directory: string; key: string } | null = null
// The last marker write; recording fails open, so it never rejects.
let markerRecording: Promise<void> = Promise.resolve()

/** Qualify packaged startup before touching profile indexes, data-root locks or imports. */
export async function preflightBundledOmnidStartup(): Promise<boolean> {
  const directory = resolveBundledOmnidSlot()
  if (!isRunningAsBundledOmnidRuntime(directory)) {
    return false
  }
  const identity = await readInstalledVersion(directory)
  // Windows' child also proves the process identity table, which depends on host services.
  const key =
    process.platform === 'win32' || !isQualifiableOmnidSlot(directory)
      ? null
      : await omnidStartupQualificationKey(directory, identity).catch(() => null)
  if (key && (await consumeOmnidStartupQualification(directory, key))) {
    pendingQualification = { directory, key }
    return true
  }
  try {
    await runStartupPreflightChild(directory, identity)
  } catch (error) {
    if (key) {
      await discardOmnidStartupQualification(directory)
    }
    throw error
  }
  pendingQualification = key ? { directory, key } : null
  return false
}

/** node-pty failed to load at spawn: the next launch must re-probe and report why. */
export async function discardBundledOmnidStartupQualification(): Promise<void> {
  pendingQualification = null
  // A record still renaming its marker into place would recreate it after an earlier unlink.
  await markerRecording
  const directory = resolveBundledOmnidSlot()
  if (process.platform !== 'win32' && isQualifiableOmnidSlot(directory)) {
    await discardOmnidStartupQualification(directory)
  }
}

/** A launch whose node-pty probe did not pass must not let the next one skip either probe. */
export function forgetBundledOmnidStartupQualification(): void {
  pendingQualification = null
}

async function runStartupPreflightChild(directory: string, identity: string): Promise<void> {
  const nonce = randomUUID()
  // Keep disposable SQLite ownership and native state out of the serving process.
  const result = await runProcess({
    program: process.execPath,
    args: [join(directory, OMNID_SERVER_ENTRY_FILENAME), OMNID_STARTUP_PREFLIGHT_FLAG, nonce],
    // Reuse the serving runtime code cache for this identical bundle.
    env: { ...process.env, OMNI_BACKGROUND_LAUNCH: '1', ...omnidCompileCacheEnv(directory) },
    timeoutMs: OMNID_PROFILE_PREFLIGHT_TIMEOUT_MS,
    maxOutputBytes: 64 * 1024,
    terminationBarrier: true
  })
  if (result.code !== 0 || result.timedOut || result.outputTruncated) {
    const Failure = result.code === OMNID_EXIT_CONFIGURATION ? OmnidBundledRuntimeError : Error
    throw new Failure(`The bundled Omni runtime failed readiness: ${result.stderr}`)
  }
  try {
    parseOmnidProfilePreflight(result.stdout, nonce, OMNID_NODE_RUNTIME_IDENTITY, identity)
  } catch (cause) {
    throw new OmnidBundledRuntimeError('The bundled runtime returned invalid readiness identity', {
      cause
    })
  }
}

/** Call once readiness is published: only a launch that got there lets the next one skip. */
export async function confirmBundledOmnidStartupQualified(): Promise<void> {
  const qualified = pendingQualification
  pendingQualification = null
  if (qualified) {
    markerRecording = recordOmnidStartupQualification(qualified.directory, qualified.key)
    await markerRecording
  }
}

export async function runOmnidProfilePreflight(
  nonce: string | undefined,
  options: { nativeFeatures?: boolean; servedUserDataPath?: string } = {}
): Promise<void> {
  const checkedNonce = z.string().uuid().parse(nonce)
  const directory = resolveBundledOmnidSlot()
  let artifactVersion: string
  try {
    artifactVersion = await readOmnidArtifactIdentity(directory)
  } catch (cause) {
    throw new OmnidBundledRuntimeError('The bundled Omni artifacts are incomplete or altered', {
      cause
    })
  }
  const result = await preflightProfileStateRuntime()
  // Host Node rollback launchers do not serve the bundled slot.
  if (isRunningAsBundledOmnidRuntime(directory)) {
    await preflightOmnidNativeRuntime(options)
  }
  const response: OmnidProfilePreflightResponse = {
    type: 'omni_profile_state_ready',
    nonce: checkedNonce,
    runtime: 'node',
    runtimeVersion: process.versions.node,
    artifactVersion,
    ...result,
    ...(options.servedUserDataPath === undefined
      ? {}
      : { liveDaemonProtocols: await readServedDaemonProtocols(options.servedUserDataPath) })
  }
  console.log(JSON.stringify(response))
}

/** The served data root, never this probe's own, decides which daemons a restart must reach. */
async function readServedDaemonProtocols(servedUserDataPath: string): Promise<number[] | null> {
  // A failed probe leaves the crossing unverifiable; it must not fail the candidate itself.
  try {
    // Import lazily: startup preflight loads this module and needs no daemon code.
    const [{ listLiveDaemonProtocols }, { daemonRuntimeDirFor }, protocol] = await Promise.all([
      import('../../daemon/launch/daemon-generation-liveness'),
      import('../../daemon/endpoint/publication/daemon-runtime-dir'),
      import('../../daemon/protocol/daemon-protocol-version')
    ])
    return await listLiveDaemonProtocols(daemonRuntimeDirFor(servedUserDataPath), [
      protocol.PROTOCOL_VERSION,
      ...protocol.PREVIOUS_DAEMON_PROTOCOL_VERSIONS
    ])
  } catch {
    return null
  }
}

async function readInstalledVersion(directory: string): Promise<string> {
  try {
    return omnidProfilePreflightResponseSchema.shape.artifactVersion.parse(
      (await readFile(join(directory, OMNID_VERSION_FILENAME), 'utf8')).trim()
    )
  } catch (cause) {
    throw new OmnidBundledRuntimeError(
      'The installed Omni artifact version is missing or invalid',
      {
        cause
      }
    )
  }
}
