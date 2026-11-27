/** Managed launches alone enable idle exit and name the activation fence that keeps updates/rollbacks alive.
 * Dependency-free so the omnid launcher can read it. */
export const OMNID_MANAGED_ACTIVATION_ROOT_ENV = 'OMNI_OMNID_MANAGED_ACTIVATION_ROOT'

/** Host login env naming a machine's own managed-server data on a shared home; clones copy /etc/machine-id. */
export const OMNI_MACHINE_NAME_ENV = 'OMNI_MACHINE_NAME'
