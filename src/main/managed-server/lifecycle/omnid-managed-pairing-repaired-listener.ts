let listener: (environmentId: string) => void | Promise<void> = () => {}

export function setManagedOmnidPairingRepairedListener(
  next: (environmentId: string) => void | Promise<void>
): void {
  listener = next
}

export function notifyManagedOmnidPairingRepaired(environmentId: string): void | Promise<void> {
  return listener(environmentId)
}
