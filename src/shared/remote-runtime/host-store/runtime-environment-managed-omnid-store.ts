import type * as core from './runtime-environment-managed-omnid-operations'
import { submitEnvironmentStoreCommand } from './runtime-environment-store-worker-client'

export async function addManagedOmnidEnvironment(
  ...args: Parameters<typeof core.addManagedOmnidEnvironment>
): Promise<ReturnType<typeof core.addManagedOmnidEnvironment>> {
  const reply = await submitEnvironmentStoreCommand({
    operation: 'addManagedOmnidEnvironment',
    args
  })
  if (reply.operation !== 'addManagedOmnidEnvironment') {
    throw new Error('Unexpected environment store response')
  }
  return reply.value
}

export async function removeManagedOmnidEnvironment(
  ...args: Parameters<typeof core.removeManagedOmnidEnvironment>
): Promise<ReturnType<typeof core.removeManagedOmnidEnvironment>> {
  const reply = await submitEnvironmentStoreCommand({
    operation: 'removeManagedOmnidEnvironment',
    args
  })
  if (reply.operation !== 'removeManagedOmnidEnvironment') {
    throw new Error('Unexpected environment store response')
  }
  return reply.value
}

export async function refreshManagedOmnidPairing(
  ...args: Parameters<typeof core.refreshManagedOmnidPairing>
): Promise<ReturnType<typeof core.refreshManagedOmnidPairing>> {
  const reply = await submitEnvironmentStoreCommand({
    operation: 'refreshManagedOmnidPairing',
    args
  })
  if (reply.operation !== 'refreshManagedOmnidPairing') {
    throw new Error('Unexpected environment store response')
  }
  return reply.value
}

export async function moveManagedOmnidLocalPort(
  ...args: Parameters<typeof core.moveManagedOmnidLocalPort>
): Promise<ReturnType<typeof core.moveManagedOmnidLocalPort>> {
  const reply = await submitEnvironmentStoreCommand({
    operation: 'moveManagedOmnidLocalPort',
    args
  })
  if (reply.operation !== 'moveManagedOmnidLocalPort') {
    throw new Error('Unexpected environment store response')
  }
  return reply.value
}

export async function recordManagedOmnidMigration(
  ...args: Parameters<typeof core.recordManagedOmnidMigration>
): Promise<ReturnType<typeof core.recordManagedOmnidMigration>> {
  const reply = await submitEnvironmentStoreCommand({
    operation: 'recordManagedOmnidMigration',
    args
  })
  if (reply.operation !== 'recordManagedOmnidMigration') {
    throw new Error('Unexpected environment store response')
  }
  return reply.value
}
