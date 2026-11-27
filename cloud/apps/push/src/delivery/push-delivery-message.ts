import { createHash } from 'node:crypto'
import type { PushNotification } from '@omni-cloud/push-contract/send-messages'

export type PushOmniData = {
  kind?: 'alert' | 'dismiss' | 'badge'
  hostFingerprint: string
  worktreeId?: string
  paneKey?: string
  executionHost?: string
  notificationId?: string
  notificationSeq: number
  notificationEpoch: string
  source: string
  agentState: string | null
}

export type PushDelivery = {
  expiresAt: number
  sound?: boolean
  /** The phone's total across hosts, filled in at send time for the badge kind. */
  badge?: number
  registrationId: string
  hostFingerprint: string
  title: string
  body: string
  collapseId: string
  omni: PushOmniData
}

export function collapseIdFor(notification: PushNotification, hostFingerprint: string): string {
  const identity =
    notification.notificationId === undefined
      ? [notification.notificationEpoch, notification.notificationSeq]
      : notification.notificationId
  return createHash('sha256')
    .update(JSON.stringify([hostFingerprint, identity]))
    .digest('hex')
}

export function buildPushDelivery(input: {
  expiresAt: number
  registrationId: string
  hostFingerprint: string
  notification: PushNotification
}): PushDelivery {
  const { notification, hostFingerprint } = input
  return {
    ...(notification.sound === false ? { sound: false } : {}),
    expiresAt: input.expiresAt,
    registrationId: input.registrationId,
    hostFingerprint,
    title: notification.title,
    body: notification.body,
    collapseId: collapseIdFor(notification, hostFingerprint),
    omni: {
      ...(notification.kind ? { kind: notification.kind } : {}),
      hostFingerprint,
      ...(notification.paneKey === undefined ? {} : { paneKey: notification.paneKey }),
      ...(notification.worktreeId === undefined ? {} : { worktreeId: notification.worktreeId }),
      ...(notification.executionHost === undefined
        ? {}
        : { executionHost: notification.executionHost }),
      ...(notification.notificationId === undefined
        ? {}
        : { notificationId: notification.notificationId }),
      notificationSeq: notification.notificationSeq,
      notificationEpoch: notification.notificationEpoch,
      source: notification.source,
      agentState: notification.agentState
    }
  }
}

export function omniDataStrings(omni: PushOmniData): Record<string, string> {
  return Object.fromEntries(
    Object.entries(omni)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => [
        key,
        typeof value === 'object' ? JSON.stringify(value) : String(value)
      ])
  )
}
