// Composition for an internal Edge entrypoint. No secrets, scheduler or public route are installed here.
import {makeProductionBuyerVerifier} from './production-buyer-auth.mjs';
import {makeProductionPixRoutes} from './production-wallet-routes.mjs';
import {makePrivatePixReservations} from './production-reservations.mjs';
import {makeProductionOrderReceiver} from './production-webhook.mjs';
import {makePrivateOrderInbox} from './production-inbox.mjs';
import {makeProductionReconciliation} from './production-reconciliation.mjs';
import {makePrivateCreditWorker} from './production-credit.mjs';
import {makeProductionDeliveryDrain} from './production-delivery-worker.mjs';

export function makeProductionWalletStack({config,db,authOrigin,publicAuthKey,marketplaceToken,webhookSecret,checkBuyerEligibility,renderQr,transport=fetch,clock=Date.now}={}){
 const cfg={...config,origin:'https://69babo.com.br'};
 const reconcilerEnabled=cfg.environment==='production'&&cfg.bindingConfirmed===true&&cfg.privateSettlementEnabled===true&&
  typeof webhookSecret==='string'&&webhookSecret.length>=32&&typeof marketplaceToken==='string'&&marketplaceToken.length>=32;
 const reconciliation=makeProductionReconciliation({config:{...cfg,enabled:reconcilerEnabled},accessToken:marketplaceToken,transport});
 const credit=makePrivateCreditWorker({db,reconcile:reconciliation,enabled:reconcilerEnabled});
 const verifyBuyer=makeProductionBuyerVerifier({authOrigin,publicAuthKey,eligibility:checkBuyerEligibility,transport,clock});
 const wallet=makeProductionPixRoutes({config:{...cfg,enabled:reconcilerEnabled&&cfg.publicOrdersEnabled===true},accessToken:marketplaceToken,db:makePrivatePixReservations(db),
  verifyBuyer,reconcile:credit,renderQr,transport,clock});
 const webhook=makeProductionOrderReceiver({configuration:{...cfg,enabled:reconcilerEnabled},webhookSecret,inbox:makePrivateOrderInbox(db),clock});
 return {wallet,webhook,drain:makeProductionDeliveryDrain({db,creditWorker:credit,enabled:reconcilerEnabled})};
}
