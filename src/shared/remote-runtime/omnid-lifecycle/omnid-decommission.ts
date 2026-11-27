import type { OmnidManagedRefusal } from './omnid-managed-runtime'
import type { OmnidDaemonRetirementVerdict } from './omnid-stop-request'

export type OmnidDecommissionResult =
  | {
      outcome: 'decommissioned'
      version: string
      /** The daemon's fate: `retired`, or kept with its terminals (`live`/`unverifiable`). */
      retirement: OmnidDaemonRetirementVerdict
    }
  | OmnidManagedRefusal
