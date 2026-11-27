import { defineMethod, defineStreamingMethod, type RpcContext } from '../core'
import { rpcCallerOperationKey } from '../callers/rpc-caller-identity'
import {
  getOmniServerSignIn,
  type OmniServerSignIn
} from '../../../omni-profiles/omni-server-sign-in'
import {
  OmniAccountSelectOrgParams,
  OmniAccountSignInCompleteParams,
  OmniAccountSignInFlowParams,
  OmniAccountSignInStartParams,
  OmniAccountSignInWaitParams,
  OmniAccountUnsubscribeParams
} from '../../../../shared/rpc-contract/omni-account-params'

// Per-process counter: same-millisecond subscriptions must not evict each other's cleanup.
let subscriptionSeq = 0

function server(): OmniServerSignIn {
  const installed = getOmniServerSignIn()
  if (!installed) {
    throw new Error('Signing in to Omni is not available on this host. Update Omni on it.')
  }
  return installed
}

function flowOwner({ caller }: Pick<RpcContext, 'caller'>): string {
  if (!caller) {
    throw new Error('This client cannot sign this host in.')
  }
  return rpcCallerOperationKey(caller)
}

// `workspace`: anyone who can run commands here could run the sign-in in a terminal anyway.
export const OMNI_ACCOUNT_METHODS = [
  defineMethod({
    name: 'omniAccount.status',
    permission: 'workspace',
    params: null,
    handler: async () => server().status()
  }),
  defineMethod({
    name: 'omniAccount.signIn.start',
    permission: 'workspace',
    params: OmniAccountSignInStartParams,
    handler: async ({ switchAccount, approveInBrowser }, ctx) =>
      server().startSignIn(flowOwner(ctx), switchAccount ? 'switch-account' : 'sign-in', {
        approveInBrowser
      })
  }),
  defineMethod({
    name: 'omniAccount.signIn.wait',
    permission: 'workspace',
    params: OmniAccountSignInWaitParams,
    handler: async ({ flowId, afterRevision }, ctx) =>
      server().waitSignIn(flowOwner(ctx), flowId, afterRevision, ctx.signal)
  }),
  defineMethod({
    name: 'omniAccount.signIn.complete',
    permission: 'workspace',
    params: OmniAccountSignInCompleteParams,
    handler: async ({ flowId, code, state, redirectUri }, ctx) =>
      server().completeSignIn(flowOwner(ctx), flowId, { code, state, redirectUri })
  }),
  defineMethod({
    name: 'omniAccount.signIn.cancel',
    permission: 'workspace',
    params: OmniAccountSignInFlowParams,
    handler: async ({ flowId }, ctx) => server().cancelSignIn(flowOwner(ctx), flowId)
  }),
  defineMethod({
    name: 'omniAccount.selectOrg',
    permission: 'workspace',
    params: OmniAccountSelectOrgParams,
    handler: async ({ orgId }) => server().selectOrg(orgId)
  }),
  defineMethod({
    name: 'omniAccount.signOut',
    permission: 'workspace',
    params: null,
    handler: async () => server().signOut()
  }),
  defineStreamingMethod({
    name: 'omniAccount.subscribe',
    permission: 'workspace',
    params: null,
    handler: async (_params, { runtime, connectionId }, emit) => {
      const account = server()
      await new Promise<void>((resolve) => {
        const unsubscribe = account.onChanged((status) => emit({ type: 'status', status }))
        const subscriptionId = `omni-account-${connectionId ?? 'inproc'}-${++subscriptionSeq}`
        runtime.registerSubscriptionCleanup(
          subscriptionId,
          () => {
            unsubscribe()
            emit({ type: 'end' })
            resolve()
          },
          connectionId
        )
        emit({ type: 'ready', subscriptionId, status: account.status() })
      })
    }
  }),
  defineMethod({
    name: 'omniAccount.unsubscribe',
    permission: 'workspace',
    params: OmniAccountUnsubscribeParams,
    handler: async ({ subscriptionId }, { runtime }) => {
      runtime.cleanupSubscription(subscriptionId)
      return { unsubscribed: true }
    }
  })
]
