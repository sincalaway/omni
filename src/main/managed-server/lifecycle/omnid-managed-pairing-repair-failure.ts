export const OMNID_PAIRING_REPAIR_FAILED_CODE = 'omnid_pairing_repair_failed'

export class OmnidManagedPairingRepairFailedError extends Error {
  readonly code = OMNID_PAIRING_REPAIR_FAILED_CODE
  constructor(reason: string) {
    super(
      `${OMNID_PAIRING_REPAIR_FAILED_CODE}: the Omni server on this host no longer accepts this ` +
        `computer, and Omni couldn't pair with it again over SSH: ${reason}. Nothing on the host ` +
        `was stopped; its terminals can't be verified until Omni pairs again. Connect again to retry.`
    )
    this.name = 'OmnidManagedPairingRepairFailedError'
  }
}
