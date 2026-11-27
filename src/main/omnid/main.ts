import '../memory/host-malloc-tunables-claim'
import '../ipc/pty/host-env/inherited-omni-identity-claim'
import process from 'node:process'
import { main } from './serve-startup/omnid-command-startup'
import { resolveOmnidExitCode } from './serve-startup/omnid-exit-code'
import { reserveServeStdoutForReadiness } from '../server/serve-stdout-boundary'
import { runOmnidNativePreflightVerdict } from './native-runtime/omnid-native-preflight'
import {
  OMNID_PROFILE_PREFLIGHT_FLAG,
  OMNID_STARTUP_PREFLIGHT_FLAG
} from '../../shared/remote-runtime/omnid-distribution/omnid-profile-preflight'
import { onNodePtyLoadFailure } from '../providers/pty/node-pty-load-failure'
import {
  confirmBundledOmnidStartupQualified,
  discardBundledOmnidStartupQualification,
  forgetBundledOmnidStartupQualification,
  preflightBundledOmnidStartup,
  runOmnidProfilePreflight
} from './runtime-launch/omnid-profile-preflight'
import { assertOmnidServerRuntime } from './runtime-launch/omnid-bundled-runtime'
import {
  formatOmnidNativePreflightReport,
  OMNID_NATIVE_PREFLIGHT_FLAG
} from '../../shared/remote-runtime/omnid-distribution/omnid-native-preflight-report'
import {
  OMNID_CANCEL_MANAGED_STOP_FLAG,
  OMNID_COMPLETE_MANAGED_STOP_FLAG
} from '../../shared/remote-runtime/omnid-lifecycle/omnid-stop-request'
import {
  OMNID_WINDOWS_BREAKAWAY_CONTRACT,
  WINDOWS_BREAKAWAY_LAUNCH_FLAG
} from '../../shared/remote-runtime/omnid-lifecycle/windows-breakaway-launch'
import { runWindowsBreakawayLaunchIfRequested } from './runtime-launch/windows-breakaway-launcher'
import { parseArgs } from './serve-startup/omnid-command-arguments'
import { OMNID_RECLAIM_STALE_LOCK_FLAG } from '../../shared/remote-runtime/omnid-lifecycle/omnid-stale-lock-reclaim'
import { installFatalSignalListenerGuard } from '../crash-reporting/fatal-signal-listener-guard'

// A fatal V8 trap must crash, never spin on a JS fault-signal listener.
installFatalSignalListenerGuard()

function failStartup(error: unknown): void {
  console.error('omnid: failed to start:', error)
  // Distinguish configuration refusals so supervisors cannot restart-spin on them.
  process.exit(resolveOmnidExitCode(error))
}

// A resolved plain-Node module graph proves the build guard; skip probes, ports and data-root locks.
if (process.argv.includes('--omnid-smoke-load-check')) {
  // Activation loads lazily at startup; load it here so the guard still covers its graph.
  void import('../backend/core-runtime-activation').then(() => process.exit(0), failStartup)
} else if (process.argv[2] === '--omnid-structured-provider-load-check') {
  // One-shot launch and stop commands must skip server startup and preflights.
  void import('./native-runtime/omnid-structured-provider-smoke')
    .then(({ smokeLoadOmnidStructuredProviders }) => smokeLoadOmnidStructuredProviders())
    .then(() => process.exit(0))
    .catch(failStartup)
} else if (process.argv[2] === WINDOWS_BREAKAWAY_LAUNCH_FLAG) {
  runWindowsBreakawayLaunchIfRequested(OMNID_WINDOWS_BREAKAWAY_CONTRACT, process.argv)
} else if (
  process.argv[2] === OMNID_COMPLETE_MANAGED_STOP_FLAG ||
  process.argv[2] === OMNID_CANCEL_MANAGED_STOP_FLAG
) {
  void import('./host-lifecycle/managed-stop/omnid-managed-stop-command').then(
    ({ runOmnidManagedStopCommandAndExit }) =>
      runOmnidManagedStopCommandAndExit(process.argv.slice(2))
  )
} else if (process.argv[2] === OMNID_RECLAIM_STALE_LOCK_FLAG) {
  void import('./instance-lock/omnid-stale-lock-reclaim').then(
    ({ runOmnidStaleLockReclaimCommandAndExit }) =>
      runOmnidStaleLockReclaimCommandAndExit(process.argv.slice(2))
  )
} else {
  startOmnidProcess()
}

function startOmnidProcess(): void {
  try {
    const argv = process.argv.slice(2)
    if ((argv.includes('--help') || argv.includes('-h')) && parseArgs(argv).help) {
      void main(argv).catch(failStartup)
      return
    }
    assertOmnidServerRuntime()
    const flag = process.argv[2]
    if (flag === OMNID_NATIVE_PREFLIGHT_FLAG && process.argv.length === 3) {
      void import('./native-runtime/node-pty-precondition').then(({ checkNodePtyPrecondition }) => {
        const verdict = checkNodePtyPrecondition()
        const report = formatOmnidNativePreflightReport(verdict.status, verdict.reason ?? null)
        process.stdout.write(`${report}\n`, () => process.exit(0))
      }, failStartup)
    } else if (
      (flag === OMNID_STARTUP_PREFLIGHT_FLAG && process.argv.length === 4) ||
      (flag === OMNID_PROFILE_PREFLIGHT_FLAG &&
        (process.argv.length === 4 || process.argv.length === 5))
    ) {
      void runOmnidProfilePreflight(process.argv[3], {
        nativeFeatures: flag === OMNID_PROFILE_PREFLIGHT_FLAG,
        servedUserDataPath: process.argv[4]
      })
        // The owner reads EOF; lingering native handles must not keep this probe alive.
        .then(() => process.stdout.write('', () => process.exit(0)))
        .catch(failStartup)
    } else {
      // Stdout is the readiness API; send incidental diagnostics to stderr.
      reserveServeStdoutForReadiness()
      void preflightBundledOmnidStartup()
        .then((qualified) => {
          onNodePtyLoadFailure(() => void discardBundledOmnidStartupQualification())
          // Probe before deferred node-pty loading can crash this process; a slot qualified on this
          // unchanged host passed it on its last launch.
          if (runOmnidNativePreflightVerdict({ qualified }) !== 'ok') {
            forgetBundledOmnidStartupQualification()
          }
          return main()
        })
        .then(confirmBundledOmnidStartupQualified)
        .catch(failStartup)
    }
  } catch (error) {
    failStartup(error)
  }
}
