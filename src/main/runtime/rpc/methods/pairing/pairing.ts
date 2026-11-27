import { defineMethod } from '../../core'
import {
  DECLARE_OMNI_ACCOUNT_METHOD,
  DeclareOmniAccountParamsSchema
} from '../../../../../shared/remote-runtime/pairing/paired-desktop-account-contract'
import {
  pairedCreatorInstanceOfTerminal,
  pairedCreatorOfTerminal
} from '../../server/pairing/paired-terminal-creators'
import {
  DELEGATED_MOBILE_DEVICE_SYNC_METHOD,
  DelegatedMobileDeviceSyncParamsSchema
} from '../../../../../shared/remote-runtime/pairing/delegated-mobile-device-contract'
import {
  OMNID_DECLARE_CLIENT_METHOD,
  OMNID_PEER_DESKTOPS_METHOD,
  OmnidDeclareClientParamsSchema,
  OmnidPeerDesktopsParamsSchema
} from '../../../../../shared/remote-runtime/omnid-lifecycle/omnid-peer-desktops-contract'
import { RegisterDeviceKeyParamsSchema } from '../../../../../shared/remote-runtime/pairing/device-key-registration-contract'
import { REGISTER_DEVICE_KEY_METHOD } from '../../../../../shared/remote-runtime/pairing/device-key-capability'
import { EXCHANGE_PAIRING_TICKET_METHOD } from '../../../../../shared/remote-runtime/pairing/ticket-exchange-capability'
import { ExchangePairingTicketParamsSchema } from '../../../../../shared/remote-runtime/pairing/ticket-exchange-contract'
import {
  PairingGetEndpointsParamsSchema,
  PairingProvisionRelayParamsSchema
} from '../../../../../shared/remote-runtime/relay/mobile-relay-credential-contract'
import {
  PAIRING_CREATE_OFFER_METHOD,
  PairingCreateOfferParamsSchema
} from '../../../../../shared/remote-runtime/pairing/pairing-create-offer-contract'

export const PAIRING_METHODS = [
  defineMethod({
    name: PAIRING_CREATE_OFFER_METHOD,
    // Only this host's owner CLI gets the context; paired clients and phones never hold pairing-admin.
    permission: 'pairing-admin',
    params: PairingCreateOfferParamsSchema,
    handler: async (params, ctx) => {
      if (!ctx.pairingOffers) {
        throw new Error('pairing_context_unavailable')
      }
      const { callerTerminalHandle, ...offer } = params
      return await ctx.pairingOffers.create(
        offer,
        pairedCreatorOfTerminal(callerTerminalHandle),
        pairedCreatorInstanceOfTerminal(callerTerminalHandle)
      )
    }
  }),
  defineMethod({
    name: 'pairing.getEndpoints',
    permission: 'pairing-admin',
    params: PairingGetEndpointsParamsSchema,
    handler: async (params, ctx) => {
      if (!ctx.pairing) {
        throw new Error('pairing_context_unavailable')
      }
      return await ctx.pairing.getEndpoints(params)
    }
  }),
  defineMethod({
    name: 'pairing.provisionRelay',
    permission: 'pairing-admin',
    params: PairingProvisionRelayParamsSchema,
    handler: async (params, ctx) => {
      if (!ctx.pairing) {
        throw new Error('pairing_context_unavailable')
      }
      return await ctx.pairing.provisionRelay(params)
    }
  }),
  defineMethod({
    name: REGISTER_DEVICE_KEY_METHOD,
    permission: 'device-self',
    params: RegisterDeviceKeyParamsSchema,
    handler: (params, ctx) => {
      if (!ctx.deviceSelf) {
        throw new Error('device_key_registration_unavailable')
      }
      return ctx.deviceSelf.registerDeviceKey(params)
    }
  }),
  defineMethod({
    name: DECLARE_OMNI_ACCOUNT_METHOD,
    permission: 'device-self',
    params: DeclareOmniAccountParamsSchema,
    handler: (params, ctx) => {
      ctx.deviceSelf?.declareOmniAccount(params.account, params.clientInstanceId)
      return {}
    }
  }),
  defineMethod({
    name: EXCHANGE_PAIRING_TICKET_METHOD,
    permission: 'device-self',
    params: ExchangePairingTicketParamsSchema,
    handler: (params, ctx) => {
      if (!ctx.deviceSelf) {
        throw new Error('pairing_ticket_exchange_unavailable')
      }
      return ctx.deviceSelf.exchangePairingTicket(params)
    }
  }),
  defineMethod({
    name: OMNID_PEER_DESKTOPS_METHOD,
    // Paired desktops lack pairing-admin; they learn only other desktops' names, never credentials.
    permission: 'workspace',
    params: OmnidPeerDesktopsParamsSchema,
    handler: (params, ctx) => {
      if (!ctx.peerDesktops) {
        throw new Error('runtime_device_required')
      }
      return ctx.peerDesktops.list(params.clientInstanceId)
    }
  }),
  defineMethod({
    name: OMNID_DECLARE_CLIENT_METHOD,
    permission: 'workspace',
    params: OmnidDeclareClientParamsSchema,
    handler: (params, ctx) => {
      if (!ctx.peerDesktops) {
        throw new Error('runtime_device_required')
      }
      ctx.peerDesktops.declare(params.clientInstanceId)
      return {}
    }
  }),
  defineMethod({
    name: DELEGATED_MOBILE_DEVICE_SYNC_METHOD,
    // Paired desktops lack pairing-admin but must manage their children within rpc-caller-scope.
    permission: 'workspace',
    params: DelegatedMobileDeviceSyncParamsSchema,
    handler: (params, ctx) => {
      if (!ctx.delegatedMobileDevices) {
        throw new Error('runtime_device_required')
      }
      return ctx.delegatedMobileDevices.sync(params.phones)
    }
  })
]
