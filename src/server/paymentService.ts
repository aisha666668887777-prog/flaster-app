/**
 * Flaster UAE • SMART SAVING. LESS WASTE.
 * Real Payment Gateway Integration:
 * 1. Ziina Payment Intent API v2 (https://api-v2.ziina.com/api/payment_intent)
 * 2. Stripe Checkout REST fallback (when STRIPE_SECRET_KEY is configured).
 * 3. Sandbox Mode (strictly only when neither ZIINA_API_TOKEN nor STRIPE_SECRET_KEY is set).
 * 4. Cash on Pickup / Direct Delivery Counter Ledger.
 *
 * Security Guarantees:
 * - Strictly integer UAE Fils (1 AED = 100 Fils), rejecting fractional inputs.
 * - Mandatory HMAC-SHA256 verification on Ziina & Stripe Webhooks (fail-closed if secret unset).
 * - Constant-time comparison (crypto.timingSafeEqual) on all signatures.
 */

import crypto from 'crypto';
import {
  activateMerchantSubscription,
  cancelMerchantSubscription,
  getMerchantBillingProviderRecord,
  getMerchantCommissionPercent,
  getPlatformSettings,
  saveMerchantBillingProviderRecord,
} from './financeService.ts';
import { filsToAed, type SubscriptionTierId } from '../config/platformConfig.ts';
import type { MerchantPartner } from '../types/index.ts';

export interface PaymentIntentRequest {
  idempotencyKey: string;
  orderId: string;
  amountFils: number;
  currency: 'AED';
  paymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash';
  customerInfo: {
    uid?: string;
    name: string;
    phone: string;
    email?: string;
  };
  merchantId?: string;
  stripeToken?: string;
}

export interface PaymentIntentResponse {
  success: boolean;
  transactionId: string;
  orderId: string;
  status: 'SUCCEEDED' | 'PENDING_CASH_COLLECTION' | 'FAILED';
  amountFils: number;
  amountAed: number;
  platformCommissionFils: number;
  merchantPayoutFils: number;
  paymentMethod: string;
  authorizationCode: string;
  receiptNumber: string;
  processedAt: string;
  gatewayProvider: 'Ziina UAE' | 'Stripe UAE' | 'Apple Pay Direct' | 'Cash Counter Ledger' | 'Sandbox Test';
  isLiveEnvironment: boolean;
  wioSettlementBatchId?: string;
  error?: string;
}

export interface HostedPaymentIntentRecord {
  intentId: string;
  orderId?: string;
  kind?: 'order' | 'subscription';
  merchantId?: string;
  targetTier?: SubscriptionTierId;
  autoRenew?: boolean;
  provider: 'ziina' | 'stripe' | 'sandbox';
  status: 'pending' | 'completed' | 'failed' | 'canceled';
  amountFils: number;
  currency: 'AED';
  paymentMethod: 'apple_pay' | 'credit_card';
  redirectUrl?: string;
  message: string;
  createdAt: string;
  verifiedAt?: string;
  testMode: boolean;
}

// Global In-memory idempotency transaction & intent registries
const processedPayments = new Map<string, PaymentIntentResponse>();
const hostedIntents = new Map<string, HostedPaymentIntentRecord>();

type WebhookOrderSyncListener = (params: {
  intentId: string;
  orderId?: string;
  status: 'completed' | 'failed' | 'canceled' | 'pending';
  amountFils?: number;
  provider: 'ziina' | 'stripe';
}) => Promise<void> | void;

let webhookOrderSyncListener: WebhookOrderSyncListener | null = null;

export function registerPaymentWebhookOrderSync(listener: WebhookOrderSyncListener): void {
  webhookOrderSyncListener = listener;
}

export function registerHostedIntentForTest(record: HostedPaymentIntentRecord): void {
  hostedIntents.set(record.intentId, record);
}

/**
 * Master server feature flag for online payments (Ziina / Stripe / subscriptions).
 * Defaults to FALSE when unset or set to anything other than "true".
 */
export function isOnlinePaymentsEnabled(): boolean {
  return (process.env.ONLINE_PAYMENTS_ENABLED || '').trim().toLowerCase() === 'true';
}

/**
 * Checks Gateway Production Configuration.
 * Test mode is controlled exclusively by ZIINA_TEST_MODE.
 */
export function getPaymentGatewayConfig() {
  if (!isOnlinePaymentsEnabled()) {
    return {
      enabled: false,
      onlinePaymentsEnabled: false,
      provider: 'Pay at Restaurant (Direct)',
      activeGateway: 'disabled' as const,
      hasLiveGateway: false,
      hasZiina: false,
      hasStripe: false,
      isLive: false,
      testMode: false,
      mode: 'disabled' as const,
      hasLiveStripeKey: false,
      hasPublishableKey: false,
      applePayConfigured: false,
      supportedPaymentMethods: ['pickup_cash'] as const,
      supportedCurrencies: ['AED'],
      commissionRatePercent: getPlatformSettings().defaultCommissionPercent,
      cashOnPickupSupported: true,
    };
  }

  const ziinaToken = (process.env.ZIINA_API_TOKEN || '').trim();
  const isTestMode = process.env.ZIINA_TEST_MODE === 'true';
  const stripeSecretKey = (process.env.STRIPE_SECRET_KEY || '').trim();
  const stripePublishableKey = (process.env.STRIPE_PUBLISHABLE_KEY || '').trim();

  const hasZiina = ziinaToken.length > 0;
  const hasStripe = stripeSecretKey.length > 0;
  const activeGateway: 'ziina' | 'stripe' | 'sandbox' = hasZiina
    ? 'ziina'
    : hasStripe
      ? 'stripe'
      : 'sandbox';

  const hasLiveGateway = (hasZiina || hasStripe) && !isTestMode;
  const isLive = hasLiveGateway;

  return {
    provider:
      activeGateway === 'ziina'
        ? 'Ziina UAE (Apple Pay & Cards)'
        : activeGateway === 'stripe'
          ? 'Stripe UAE (Apple Pay & Cards)'
          : 'Sandbox Test Mode (ZIINA_TEST_MODE)',
    activeGateway,
    hasLiveGateway,
    hasZiina,
    hasStripe,
    isLive,
    testMode: isTestMode,
    mode: hasZiina || hasStripe ? (isTestMode ? 'test' : 'live') : 'sandbox',
    hasLiveStripeKey: hasStripe && !isTestMode,
    hasPublishableKey: Boolean(stripePublishableKey),
    applePayConfigured: true,
    supportedPaymentMethods: ['credit_card', 'apple_pay', 'pickup_cash'] as const,
    supportedCurrencies: ['AED'],
    commissionRatePercent: getPlatformSettings().defaultCommissionPercent,
    cashOnPickupSupported: true,
  };
}

/**
 * Creates a real Ziina v2 or Stripe Checkout hosted payment session (or sandbox session if unconfigured)
 */
export async function createHostedPaymentIntent(params: {
  amountFils: number;
  paymentMethod: 'apple_pay' | 'credit_card';
  message: string;
  originUrl: string;
  customerEmail?: string;
  orderId?: string;
}): Promise<{
  success: boolean;
  provider: 'ziina' | 'stripe' | 'sandbox';
  mode: 'live' | 'test' | 'sandbox';
  intentId: string;
  redirectUrl?: string;
  status: 'pending' | 'completed';
  error?: string;
}> {
  if (!isOnlinePaymentsEnabled()) {
    return {
      success: false,
      provider: 'sandbox',
      mode: 'sandbox',
      intentId: '',
      status: 'pending',
      error: 'Online payments are not enabled. All orders are paid directly at the restaurant.',
    };
  }
  if (!Number.isInteger(params.amountFils) || params.amountFils < 200) {
    return {
      success: false,
      provider: 'sandbox',
      mode: 'sandbox',
      intentId: '',
      status: 'pending',
      error: 'المبلغ يجب أن يكون عدداً صحيحاً بالفلس ولا يقل عن 200 فلس (2.00 د.إ). / amountFils must be an integer >= 200.',
    };
  }

  const amountFils = params.amountFils;
  const config = getPaymentGatewayConfig();
  const baseUrl = (params.originUrl || process.env.APP_URL || 'https://flaster.ae').replace(/\/$/, '');

  // 1. Ziina Payment Intent API v2
  if (config.hasZiina) {
    const ziinaToken = process.env.ZIINA_API_TOKEN!.trim();
    const isTest = process.env.ZIINA_TEST_MODE === 'true';

    const successUrl = `${baseUrl}/?payment_status=success&provider=ziina&intent_id={PAYMENT_INTENT_ID}`;
    const cancelUrl = `${baseUrl}/?payment_status=cancel&provider=ziina&intent_id={PAYMENT_INTENT_ID}`;
    const failureUrl = `${baseUrl}/?payment_status=failed&provider=ziina&intent_id={PAYMENT_INTENT_ID}`;

    const res = await fetch('https://api-v2.ziina.com/api/payment_intent', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ziinaToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountFils,
        currency_code: 'AED',
        message: params.message.slice(0, 200),
        success_url: successUrl,
        cancel_url: cancelUrl,
        failure_url: failureUrl,
        test: isTest,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      redirect_url?: string;
      status?: string;
      message?: string;
      error?: string;
    };

    if (!res.ok || !data.id || !data.redirect_url) {
      throw new Error(
        data.message || data.error || `Ziina API error (${res.status}): failed to create payment intent`
      );
    }

    hostedIntents.set(data.id, {
      intentId: data.id,
      orderId: params.orderId,
      provider: 'ziina',
      status: 'pending',
      amountFils,
      currency: 'AED',
      paymentMethod: params.paymentMethod,
      redirectUrl: data.redirect_url,
      message: params.message,
      createdAt: new Date().toISOString(),
      testMode: isTest,
    });

    return {
      success: true,
      provider: 'ziina',
      mode: isTest ? 'test' : 'live',
      intentId: data.id,
      redirectUrl: data.redirect_url,
      status: 'pending',
    };
  }

  // 2. Stripe Checkout REST API (zero-SDK fetch integration)
  if (config.hasStripe) {
    const stripeKey = process.env.STRIPE_SECRET_KEY!.trim();
    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set(
      'success_url',
      `${baseUrl}/?payment_status=success&provider=stripe&intent_id={CHECKOUT_SESSION_ID}`
    );
    form.set('cancel_url', `${baseUrl}/?payment_status=cancel&provider=stripe`);
    form.set('currency', 'aed');
    form.set('line_items[0][price_data][currency]', 'aed');
    form.set('line_items[0][price_data][unit_amount]', String(amountFils));
    form.set('line_items[0][price_data][product_data][name]', params.message.slice(0, 120));
    form.set('line_items[0][quantity]', '1');
    if (params.orderId) {
      form.set('metadata[orderId]', params.orderId);
      form.set('client_reference_id', params.orderId);
    }
    if (params.customerEmail) {
      form.set('customer_email', params.customerEmail);
    }

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      url?: string;
      error?: { message?: string };
    };

    if (!res.ok || !data.id || !data.url) {
      throw new Error(data.error?.message || `Stripe API error (${res.status})`);
    }

    const isTest = process.env.ZIINA_TEST_MODE === 'true';
    hostedIntents.set(data.id, {
      intentId: data.id,
      orderId: params.orderId,
      provider: 'stripe',
      status: 'pending',
      amountFils,
      currency: 'AED',
      paymentMethod: params.paymentMethod,
      redirectUrl: data.url,
      message: params.message,
      createdAt: new Date().toISOString(),
      testMode: isTest,
    });

    return {
      success: true,
      provider: 'stripe',
      mode: isTest ? 'test' : 'live',
      intentId: data.id,
      redirectUrl: data.url,
      status: 'pending',
    };
  }

  // 3. Sandbox Mode (no gateway token configured yet)
  const sandboxId = `SBX-INT-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  hostedIntents.set(sandboxId, {
    intentId: sandboxId,
    orderId: params.orderId,
    provider: 'sandbox',
    status: 'pending',
    amountFils,
    currency: 'AED',
    paymentMethod: params.paymentMethod,
    message: params.message,
    createdAt: new Date().toISOString(),
    testMode: true,
  });

  return {
    success: true,
    provider: 'sandbox',
    mode: 'sandbox',
    intentId: sandboxId,
    status: 'pending',
  };
}

/**
 * Verifies a hosted payment intent directly against Ziina v2 or Stripe REST API
 */
export async function verifyHostedPaymentIntent(intentId: string): Promise<{
  success: boolean;
  paid: boolean;
  status: string;
  provider: 'ziina' | 'stripe' | 'sandbox' | 'disabled';
  amountFils?: number;
  intentId: string;
  error?: string;
}> {
  const existing = hostedIntents.get(intentId);
  const config = getPaymentGatewayConfig();
  if (!config.onlinePaymentsEnabled) {
    return {
      success: false,
      paid: false,
      status: 'disabled',
      provider: 'disabled',
      intentId,
      error: 'Online payments are not enabled.',
    };
  }

  // Check Ziina API v2 if token configured or intent is Ziina
  if (config.hasZiina && (!existing || existing.provider === 'ziina')) {
    const ziinaToken = process.env.ZIINA_API_TOKEN!.trim();
    const res = await fetch(`https://api-v2.ziina.com/api/payment_intent/${encodeURIComponent(intentId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${ziinaToken}`,
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      status?: string;
      amount?: number;
      message?: string;
    };

    if (!res.ok) {
      return {
        success: false,
        paid: false,
        status: 'error',
        provider: 'ziina',
        intentId,
        error: data.message || `Ziina verification failed (${res.status})`,
      };
    }

    const paid = data.status === 'completed';
    if (existing && paid) {
      existing.status = 'completed';
      existing.verifiedAt = new Date().toISOString();
      hostedIntents.set(intentId, existing);
    }

    return {
      success: true,
      paid,
      status: data.status || 'unknown',
      provider: 'ziina',
      amountFils: data.amount ?? existing?.amountFils,
      intentId,
    };
  }

  // Check Stripe Checkout Session
  if (config.hasStripe && (!existing || existing.provider === 'stripe')) {
    const stripeKey = process.env.STRIPE_SECRET_KEY!.trim();
    const res = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(intentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${stripeKey}`,
        },
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      payment_status?: string;
      status?: string;
      amount_total?: number;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        success: false,
        paid: false,
        status: 'error',
        provider: 'stripe',
        intentId,
        error: data.error?.message || `Stripe verification failed (${res.status})`,
      };
    }

    const paid = data.payment_status === 'paid';
    if (existing && paid) {
      existing.status = 'completed';
      existing.verifiedAt = new Date().toISOString();
      hostedIntents.set(intentId, existing);
    }

    return {
      success: true,
      paid,
      status: data.payment_status || data.status || 'unknown',
      provider: 'stripe',
      amountFils: data.amount_total ?? existing?.amountFils,
      intentId,
    };
  }

  // Sandbox lookup
  if (existing && existing.provider === 'sandbox') {
    return {
      success: true,
      paid: existing.status === 'completed',
      status: existing.status,
      provider: 'sandbox',
      amountFils: existing.amountFils,
      intentId,
    };
  }

  return {
    success: false,
    paid: false,
    status: 'not_found',
    provider: config.activeGateway,
    intentId,
    error: 'Payment intent not found',
  };
}

/**
 * Confirms a Sandbox test payment ONLY when no live gateway token is configured.
 * Strictly rejected (403) when ZIINA_API_TOKEN or STRIPE_SECRET_KEY is active.
 */
export function confirmSandboxPayment(params: {
  intentId?: string;
  amountFils: number;
  paymentMethod: 'apple_pay' | 'credit_card';
  cardLast4?: string;
}): {
  success: boolean;
  forbidden?: boolean;
  transactionId?: string;
  intentId?: string;
  status?: string;
  error?: string;
} {
  const config = getPaymentGatewayConfig();
  if (config.hasLiveGateway) {
    return {
      success: false,
      forbidden: true,
      error: 'Sandbox confirmation is disabled while a live payment gateway token is configured.',
    };
  }

  if (!Number.isInteger(params.amountFils) || params.amountFils < 200) {
    return {
      success: false,
      error: 'Invalid integer amountFils (minimum 200 fils)',
    };
  }

  const intentId = params.intentId || `SBX-INT-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();
  hostedIntents.set(intentId, {
    intentId,
    provider: 'sandbox',
    status: 'completed',
    amountFils: params.amountFils,
    currency: 'AED',
    paymentMethod: params.paymentMethod,
    message: `Sandbox ${params.paymentMethod}${params.cardLast4 ? ` (*${params.cardLast4})` : ''}`,
    createdAt: nowIso,
    verifiedAt: nowIso,
    testMode: true,
  });

  return {
    success: true,
    intentId,
    transactionId: `TXN-SBX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    status: 'completed',
  };
}

function timingSafeHexEqual(aRaw: string, bRaw: string): boolean {
  const cleanA = aRaw.replace(/^sha256=/i, '').trim().toLowerCase();
  const cleanB = bRaw.replace(/^sha256=/i, '').trim().toLowerCase();
  if (!cleanA || cleanA.length !== cleanB.length) return false;
  const bufA = Buffer.from(cleanA, 'utf8');
  const bufB = Buffer.from(cleanB, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * MANDATORY Ziina Webhook HMAC-SHA256 signature verification (fail-closed if secret missing)
 */
export async function handleZiinaWebhook(
  rawBody: string,
  hmacHeader: string | undefined,
  payload: { event?: string; data?: { id?: string; status?: string; amount?: number } }
): Promise<{
  valid: boolean;
  missingSecret?: boolean;
  updated: boolean;
  intentId?: string;
  error?: string;
}> {
  const secret = (process.env.ZIINA_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return {
      valid: false,
      missingSecret: true,
      updated: false,
      error: 'ZIINA_WEBHOOK_SECRET is not configured on server (fail-closed)',
    };
  }

  if (!hmacHeader || typeof hmacHeader !== 'string') {
    return { valid: false, updated: false, error: 'Missing X-Hmac-Signature header' };
  }

  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  if (!timingSafeHexEqual(hmacHeader, expected)) {
    return { valid: false, updated: false, error: 'Invalid Ziina webhook HMAC signature' };
  }

  const intentId = payload.data?.id;
  const newStatus = payload.data?.status;
  if (payload.event === 'payment_intent.status.updated' && intentId && newStatus) {
    const mappedStatus: HostedPaymentIntentRecord['status'] =
      newStatus === 'completed'
        ? 'completed'
        : newStatus === 'failed'
          ? 'failed'
          : newStatus === 'canceled'
            ? 'canceled'
            : 'pending';

    const existing = hostedIntents.get(intentId);
    if (existing) {
      if (
        typeof payload.data?.amount === 'number' &&
        payload.data.amount !== existing.amountFils
      ) {
        return {
          valid: false,
          updated: false,
          intentId,
          error: 'Webhook amount mismatch against recorded payment intent',
        };
      }

      existing.status = mappedStatus;
      if (mappedStatus === 'completed') {
        existing.verifiedAt = new Date().toISOString();
      }
      hostedIntents.set(intentId, existing);

      if (
        mappedStatus === 'completed' &&
        existing.kind === 'subscription' &&
        existing.merchantId &&
        existing.targetTier
      ) {
        await activateMerchantSubscription({
          merchantId: existing.merchantId,
          tier: existing.targetTier,
          paymentId: intentId,
          amountAed: filsToAed(existing.amountFils),
          provider: 'ziina',
          autoRenew: existing.autoRenew,
        });
      }
    }

    if (webhookOrderSyncListener) {
      await webhookOrderSyncListener({
        intentId,
        orderId: existing?.orderId,
        status: mappedStatus,
        amountFils: payload.data?.amount ?? existing?.amountFils,
        provider: 'ziina',
      });
    }

    return { valid: true, updated: Boolean(existing), intentId };
  }

  return { valid: true, updated: false, intentId };
}

/**
 * Registers the public HTTPS webhook endpoint with Ziina API v2 (POST https://api-v2.ziina.com/api/webhook)
 * using the configured ZIINA_API_TOKEN and ZIINA_WEBHOOK_SECRET.
 */
export async function registerZiinaWebhook(customBaseUrl?: string): Promise<{
  success: boolean;
  webhookUrl?: string;
  error?: string;
}> {
  if (!isOnlinePaymentsEnabled()) {
    return {
      success: false,
      error: 'Online payments are not enabled.',
    };
  }
  const ziinaToken = (process.env.ZIINA_API_TOKEN || '').trim();
  const webhookSecret = (process.env.ZIINA_WEBHOOK_SECRET || '').trim();

  if (!ziinaToken || !webhookSecret) {
    return {
      success: false,
      error: 'يرجى التأكد من إدخال ZIINA_API_TOKEN و ZIINA_WEBHOOK_SECRET في متغيرات البيئة أولاً.',
    };
  }

  const baseUrl = (customBaseUrl || process.env.APP_URL || 'https://flaster.ae').trim().replace(/\/$/, '');
  const webhookUrl = `${baseUrl}/api/ziina/webhook`;

  try {
    const res = await fetch('https://api-v2.ziina.com/api/webhook', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ziinaToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: webhookUrl,
        secret: webhookSecret,
      }),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      return {
        success: false,
        webhookUrl,
        error: errData.message || errData.error || `Ziina webhook registration failed (${res.status})`,
      };
    }

    return {
      success: true,
      webhookUrl,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      webhookUrl,
      error: msg,
    };
  }
}

/**
 * MANDATORY Stripe Webhook Signature verification (`Stripe-Signature: t=...,v1=...`)
 * Fail-closed if STRIPE_WEBHOOK_SECRET is missing or timestamp drift > 300 seconds.
 */
export async function handleStripeWebhook(
  rawBody: string,
  stripeSigHeader: string | undefined,
  payload: {
    type?: string;
    data?: {
      object?: {
        id?: string;
        payment_status?: string;
        status?: string;
        amount_total?: number;
        amount_received?: number;
        amount_paid?: number;
        client_reference_id?: string;
        subscription?: string;
        customer?: string;
        subscription_details?: {
          metadata?: {
            type?: string;
            merchantId?: string;
            tier?: string;
          };
        };
        lines?: {
          data?: Array<{
            metadata?: {
              type?: string;
              merchantId?: string;
              tier?: string;
            };
          }>;
        };
        metadata?: {
          orderId?: string;
          type?: string;
          merchantId?: string;
          tier?: string;
          autoRenew?: string;
        };
      };
    };
  }
): Promise<{
  valid: boolean;
  missingSecret?: boolean;
  updated: boolean;
  intentId?: string;
  error?: string;
}> {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!secret) {
    return {
      valid: false,
      missingSecret: true,
      updated: false,
      error: 'STRIPE_WEBHOOK_SECRET is not configured on server (fail-closed)',
    };
  }

  if (!stripeSigHeader || typeof stripeSigHeader !== 'string') {
    return { valid: false, updated: false, error: 'Missing Stripe-Signature header' };
  }

  const parts = stripeSigHeader.split(',').map((p) => p.trim());
  let timestampStr = '';
  const v1Sigs: string[] = [];
  for (const part of parts) {
    if (part.startsWith('t=')) timestampStr = part.slice(2);
    else if (part.startsWith('v1=')) v1Sigs.push(part.slice(3));
  }

  const timestampSec = Number(timestampStr);
  if (!Number.isInteger(timestampSec) || v1Sigs.length === 0) {
    return { valid: false, updated: false, error: 'Malformed Stripe-Signature header' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestampSec) > 300) {
    return { valid: false, updated: false, error: 'Stripe webhook timestamp tolerance exceeded' };
  }

  const signedPayload = `${timestampStr}.${rawBody}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const signatureMatched = v1Sigs.some((sig) => timingSafeHexEqual(sig, expectedSig));

  if (!signatureMatched) {
    return { valid: false, updated: false, error: 'Invalid Stripe webhook signature' };
  }

  const obj = payload.data?.object;
  const intentId = obj?.id;
  const eventType = payload.type || '';

  if (
    intentId &&
    (eventType === 'checkout.session.completed' ||
      eventType === 'payment_intent.succeeded' ||
      eventType === 'payment_intent.payment_failed' ||
      eventType === 'checkout.session.expired')
  ) {
    const mappedStatus: HostedPaymentIntentRecord['status'] =
      eventType === 'checkout.session.completed' || eventType === 'payment_intent.succeeded'
        ? 'completed'
        : eventType === 'payment_intent.payment_failed'
          ? 'failed'
          : 'canceled';

    const existing = hostedIntents.get(intentId);
    const payloadAmount = obj?.amount_total ?? obj?.amount_received;
    const orderId = obj?.metadata?.orderId || obj?.client_reference_id || existing?.orderId;

    if (existing) {
      if (typeof payloadAmount === 'number' && payloadAmount !== existing.amountFils) {
        return {
          valid: false,
          updated: false,
          intentId,
          error: 'Stripe webhook amount mismatch against recorded payment intent',
        };
      }
      existing.status = mappedStatus;
      if (mappedStatus === 'completed') {
        existing.verifiedAt = new Date().toISOString();
      }
      hostedIntents.set(intentId, existing);
    }

    // Activate merchant subscription automatically on verified Stripe Checkout / recurring payment
    const subMerchantId = obj?.metadata?.merchantId || existing?.merchantId;
    const rawSubTier = obj?.metadata?.tier || existing?.targetTier;
    const isSubscriptionEvent =
      obj?.metadata?.type === 'merchant_subscription' || existing?.kind === 'subscription';
    if (
      mappedStatus === 'completed' &&
      isSubscriptionEvent &&
      subMerchantId &&
      (rawSubTier === 'normal' || rawSubTier === 'pro' || rawSubTier === 'max')
    ) {
      const paidFils = typeof payloadAmount === 'number' ? payloadAmount : existing?.amountFils || 0;
      const newStripeSubId = typeof obj?.subscription === 'string' ? obj.subscription : undefined;
      const newStripeCustomerId = typeof obj?.customer === 'string' ? obj.customer : undefined;
      if (newStripeSubId) {
        await cancelPreviousStripeSubscriptionIfDifferent(subMerchantId, newStripeSubId);
        await saveMerchantBillingProviderRecord({
          merchantId: subMerchantId,
          tier: rawSubTier,
          stripeSubscriptionId: newStripeSubId,
          stripeCustomerId: newStripeCustomerId,
          autoRenew: true,
        });
      }
      await activateMerchantSubscription({
        merchantId: subMerchantId,
        tier: rawSubTier,
        paymentId: intentId,
        amountAed: filsToAed(paidFils),
        provider: 'stripe',
        autoRenew: true,
      });
    }

    if (webhookOrderSyncListener) {
      await webhookOrderSyncListener({
        intentId,
        orderId,
        status: mappedStatus,
        amountFils: payloadAmount ?? existing?.amountFils,
        provider: 'stripe',
      });
    }

    return { valid: true, updated: Boolean(existing || orderId || isSubscriptionEvent), intentId };
  }

  // Automatic monthly renewal charge on Stripe (Month 2, Month 3, ...)
  if (eventType === 'invoice.payment_succeeded' && obj) {
    const subMeta =
      obj.subscription_details?.metadata ||
      obj.lines?.data?.[0]?.metadata ||
      obj.metadata;
    const subMerchantId = subMeta?.merchantId;
    const rawSubTier = subMeta?.tier;
    if (
      subMeta?.type === 'merchant_subscription' &&
      subMerchantId &&
      (rawSubTier === 'normal' || rawSubTier === 'pro' || rawSubTier === 'max')
    ) {
      const paidFils = typeof obj.amount_paid === 'number' ? obj.amount_paid : 0;
      const subId = typeof obj.subscription === 'string' ? obj.subscription : undefined;
      const custId = typeof obj.customer === 'string' ? obj.customer : undefined;
      await saveMerchantBillingProviderRecord({
        merchantId: subMerchantId,
        tier: rawSubTier,
        stripeSubscriptionId: subId,
        stripeCustomerId: custId,
        autoRenew: true,
      });
      await activateMerchantSubscription({
        merchantId: subMerchantId,
        tier: rawSubTier,
        paymentId: obj.id || `INV-${Date.now()}`,
        amountAed: filsToAed(paidFils),
        provider: 'stripe',
        autoRenew: true,
      });
      return { valid: true, updated: true, intentId: obj.id };
    }
  }

  // Subscription ended/cancelled on Stripe
  if (eventType === 'customer.subscription.deleted' && obj) {
    const subMerchantId = obj.metadata?.merchantId;
    if (obj.metadata?.type === 'merchant_subscription' && subMerchantId) {
      await cancelMerchantSubscription({ merchantId: subMerchantId });
      return { valid: true, updated: true, intentId: obj.id };
    }
  }

  return { valid: true, updated: false, intentId };
}

/**
 * Prevents double-charging when a store switches from one monthly tier to another
 * (e.g. Max -> Pro or Max -> Normal): cancels the previous Stripe subscription automatically.
 */
async function cancelPreviousStripeSubscriptionIfDifferent(
  merchantId: string,
  newStripeSubscriptionId?: string
): Promise<void> {
  const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!stripeSecret) return;
  try {
    const prev = await getMerchantBillingProviderRecord(merchantId);
    const oldSubId = prev?.stripeSubscriptionId;
    if (!oldSubId || oldSubId === newStripeSubscriptionId) return;
    await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(oldSubId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${stripeSecret}`,
      },
    });
  } catch {
    // Non-blocking best-effort cleanup
  }
}

function sanitizeSafeOriginUrl(originUrl: string | undefined): string {
  const candidate = (originUrl || '').trim().replace(/\/$/, '');
  if (
    candidate.startsWith('https://') ||
    candidate.startsWith('http://localhost') ||
    candidate.startsWith('http://127.0.0.1')
  ) {
    return candidate;
  }
  return (process.env.APP_URL || 'https://flaster.ae').trim().replace(/\/$/, '');
}

/**
 * Creates a hosted partner subscription checkout session (Normal / Pro / Max).
 * - Stripe (`STRIPE_SECRET_KEY`): supports true recurring monthly subscriptions (`mode=subscription`)
 *   so the partner enters their card once and gets billed automatically every month.
 * - Ziina (`ZIINA_API_TOKEN`): creates an official Ziina v2 Payment Intent transferring funds
 *   automatically to the platform's Ziina account on every signup, upgrade, or renewal.
 * - Sandbox: strictly only when neither live gateway token is configured.
 */
export async function createSubscriptionCheckoutIntent(params: {
  merchantId: string;
  merchantName: string;
  tier: SubscriptionTierId;
  amountFils: number;
  autoRenew: boolean;
  originUrl: string;
  customerEmail?: string;
}): Promise<{
  success: boolean;
  provider: 'ziina' | 'stripe' | 'sandbox';
  mode: 'live' | 'test' | 'sandbox';
  recurringSupported: boolean;
  intentId: string;
  redirectUrl?: string;
  status: 'pending' | 'completed';
  error?: string;
}> {
  if (!isOnlinePaymentsEnabled()) {
    return {
      success: false,
      provider: 'sandbox',
      mode: 'sandbox',
      recurringSupported: false,
      intentId: '',
      status: 'pending',
      error: 'Online subscription payments are not enabled.',
    };
  }
  if (!Number.isInteger(params.amountFils) || params.amountFils < 200) {
    return {
      success: false,
      provider: 'sandbox',
      mode: 'sandbox',
      recurringSupported: false,
      intentId: '',
      status: 'pending',
      error: 'قيمة الاشتراك الإلكتروني يجب أن تكون 2 درهم على الأقل (200 فلس).',
    };
  }

  const ziinaToken = (process.env.ZIINA_API_TOKEN || '').trim();
  const isZiinaTestMode = process.env.ZIINA_TEST_MODE === 'true';
  const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
  const baseUrl = sanitizeSafeOriginUrl(params.originUrl);
  const tierLabel = params.tier.toUpperCase();
  const safeStoreName = (params.merchantName || params.merchantId).slice(0, 60);

  // 1. Primary Gateway: Ziina UAE API v2 (already connected with Flaster — instant Apple Pay & Card)
  if (ziinaToken) {
    try {
      const res = await fetch('https://api-v2.ziina.com/api/payment_intent', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ziinaToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountFils,
          currency_code: 'AED',
          message: `Flaster ${tierLabel} Monthly Plan - ${safeStoreName}`.slice(0, 120),
          success_url: `${baseUrl}/?subscription_payment=success&provider=ziina&intent_id={PAYMENT_INTENT_ID}&tier=${params.tier}&merchant_id=${encodeURIComponent(params.merchantId)}`,
          cancel_url: `${baseUrl}/?subscription_payment=cancel&provider=ziina&tier=${params.tier}`,
          failure_url: `${baseUrl}/?subscription_payment=failed&provider=ziina&tier=${params.tier}`,
          test: isZiinaTestMode,
          allow_tips: false,
        }),
      });

      const data = (await res.json()) as {
        id?: string;
        redirect_url?: string;
        message?: string;
        error?: string;
      };

      if (!res.ok || !data.id || !data.redirect_url) {
        return {
          success: false,
          provider: 'ziina',
          mode: isZiinaTestMode ? 'test' : 'live',
          recurringSupported: false,
          intentId: '',
          status: 'pending',
          error: data.message || data.error || `Ziina subscription checkout error (${res.status})`,
        };
      }

      hostedIntents.set(data.id, {
        intentId: data.id,
        kind: 'subscription',
        merchantId: params.merchantId,
        targetTier: params.tier,
        autoRenew: params.autoRenew,
        provider: 'ziina',
        status: 'pending',
        amountFils: params.amountFils,
        currency: 'AED',
        paymentMethod: 'apple_pay',
        redirectUrl: data.redirect_url,
        message: `Flaster ${tierLabel} Monthly Subscription`,
        createdAt: new Date().toISOString(),
        testMode: isZiinaTestMode,
      });

      return {
        success: true,
        provider: 'ziina',
        mode: isZiinaTestMode ? 'test' : 'live',
        recurringSupported: false,
        intentId: data.id,
        redirectUrl: data.redirect_url,
        status: 'pending',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        provider: 'ziina',
        mode: isZiinaTestMode ? 'test' : 'live',
        recurringSupported: false,
        intentId: '',
        status: 'pending',
        error: `تعذر الاتصال ببوابة الدفع Ziina: ${msg}`,
      };
    }
  }

  // 2. Optional Secondary Fallback: Stripe (only if Ziina token is not set)
  if (stripeSecret) {
    try {
      const formBody = new URLSearchParams();
      formBody.append('mode', 'subscription');
      formBody.append('payment_method_types[0]', 'card');
      formBody.append('line_items[0][price_data][currency]', 'aed');
      formBody.append(
        'line_items[0][price_data][product_data][name]',
        `Flaster Monthly Partner Plan — ${tierLabel} (${safeStoreName})`
      );
      formBody.append('line_items[0][price_data][unit_amount]', String(params.amountFils));
      formBody.append('line_items[0][price_data][recurring][interval]', 'month');
      formBody.append('line_items[0][quantity]', '1');
      formBody.append(
        'success_url',
        `${baseUrl}/?subscription_payment=success&provider=stripe&intent_id={CHECKOUT_SESSION_ID}&tier=${params.tier}&merchant_id=${encodeURIComponent(params.merchantId)}`
      );
      formBody.append(
        'cancel_url',
        `${baseUrl}/?subscription_payment=cancel&provider=stripe&tier=${params.tier}`
      );
      formBody.append('metadata[type]', 'merchant_subscription');
      formBody.append('metadata[merchantId]', params.merchantId);
      formBody.append('metadata[tier]', params.tier);
      formBody.append('metadata[autoRenew]', 'true');
      formBody.append('subscription_data[metadata][type]', 'merchant_subscription');
      formBody.append('subscription_data[metadata][merchantId]', params.merchantId);
      formBody.append('subscription_data[metadata][tier]', params.tier);
      if (params.customerEmail) {
        formBody.append('customer_email', params.customerEmail);
      }

      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecret}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody.toString(),
      });

      const data = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
      if (!res.ok || !data.id || !data.url) {
        return {
          success: false,
          provider: 'stripe',
          mode: 'live',
          recurringSupported: true,
          intentId: '',
          status: 'pending',
          error: data.error?.message || `Stripe subscription checkout error (${res.status})`,
        };
      }

      hostedIntents.set(data.id, {
        intentId: data.id,
        kind: 'subscription',
        merchantId: params.merchantId,
        targetTier: params.tier,
        autoRenew: params.autoRenew,
        provider: 'stripe',
        status: 'pending',
        amountFils: params.amountFils,
        currency: 'AED',
        paymentMethod: 'credit_card',
        redirectUrl: data.url,
        message: `Flaster ${tierLabel} Subscription`,
        createdAt: new Date().toISOString(),
        testMode: false,
      });

      return {
        success: true,
        provider: 'stripe',
        mode: 'live',
        recurringSupported: true,
        intentId: data.id,
        redirectUrl: data.url,
        status: 'pending',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        provider: 'stripe',
        mode: 'live',
        recurringSupported: true,
        intentId: '',
        status: 'pending',
        error: `تعذر الاتصال ببوابة Stripe: ${msg}`,
      };
    }
  }

  // 3. Sandbox Preview Mode (strictly only when neither Ziina nor Stripe token is configured)
  const sandboxId = `SUB-SANDBOX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  hostedIntents.set(sandboxId, {
    intentId: sandboxId,
    kind: 'subscription',
    merchantId: params.merchantId,
    targetTier: params.tier,
    autoRenew: params.autoRenew,
    provider: 'sandbox',
    status: 'pending',
    amountFils: params.amountFils,
    currency: 'AED',
    paymentMethod: 'credit_card',
    message: `Flaster ${tierLabel} Subscription`,
    createdAt: new Date().toISOString(),
    testMode: true,
  });

  return {
    success: true,
    provider: 'sandbox',
    mode: 'sandbox',
    recurringSupported: true,
    intentId: sandboxId,
    status: 'pending',
  };
}

/**
 * Verifies a subscription payment intent (directly with Ziina/Stripe when live, or sandbox strictly when unconfigured)
 * and activates the partner's new subscription tier immediately.
 */
export async function verifyAndActivateSubscriptionIntent(params: {
  intentId: string;
  merchantId?: string;
  callerRole: 'admin' | 'merchant';
  fallbackTier?: SubscriptionTierId;
}): Promise<{
  success: boolean;
  paid: boolean;
  forbidden?: boolean;
  merchant?: MerchantPartner;
  provider?: 'ziina' | 'stripe' | 'sandbox';
  error?: string;
}> {
  const cleanIntentId = (params.intentId || '').trim();
  if (!cleanIntentId || cleanIntentId.length > 160) {
    return { success: false, paid: false, error: 'Invalid subscription intentId' };
  }

  const record = hostedIntents.get(cleanIntentId);
  const gateway = getPaymentGatewayConfig();

  // Strictly enforce merchant isolation
  if (params.callerRole === 'merchant') {
    if (!params.merchantId) {
      return { success: false, paid: false, forbidden: true, error: 'Unauthorized merchant context' };
    }
    if (record?.merchantId && record.merchantId !== params.merchantId) {
      return {
        success: false,
        paid: false,
        forbidden: true,
        error: 'Forbidden: لا يمكنك تفعيل اشتراك يخص متجراً آخر.',
      };
    }
  }

  // Sandbox confirmation strictly blocked whenever a live gateway is active
  if (cleanIntentId.startsWith('SUB-SANDBOX-') || record?.provider === 'sandbox') {
    if (gateway.hasLiveGateway) {
      return {
        success: false,
        paid: false,
        forbidden: true,
        error: 'الدفع التجريبي معطّل أثناء تفعيل بوابة الدفع الحقيقية.',
      };
    }
    if (!record || record.kind !== 'subscription' || !record.merchantId || !record.targetTier) {
      return { success: false, paid: false, error: 'طلب الاشتراك التجريبي غير موجود أو منتهي الصلاحية.' };
    }
    record.status = 'completed';
    record.verifiedAt = new Date().toISOString();
    hostedIntents.set(cleanIntentId, record);

    const activated = await activateMerchantSubscription({
      merchantId: record.merchantId,
      tier: record.targetTier,
      paymentId: cleanIntentId,
      amountAed: filsToAed(record.amountFils),
      provider: 'sandbox',
      autoRenew: record.autoRenew,
    });
    if (!activated.success || !activated.merchant) {
      return { success: false, paid: false, error: activated.error || 'Failed to activate tier' };
    }
    return { success: true, paid: true, merchant: activated.merchant, provider: 'sandbox' };
  }

  // Live Ziina / Stripe verification directly against provider API (never trust client return URL alone)
  const verification = await verifyHostedPaymentIntent(cleanIntentId);
  if (!verification.success || !verification.paid) {
    return {
      success: false,
      paid: false,
      error: verification.error || 'لم يتم تأكيد اكتمال دفع الاشتراك لدى البوابة بعد.',
    };
  }

  const targetMerchantId = record?.merchantId || params.merchantId;
  const targetTier = record?.targetTier || params.fallbackTier;
  if (!targetMerchantId || !targetTier) {
    return {
      success: false,
      paid: false,
      error: 'تعذر مطابقة المتجر أو الباقة المرتبطة بعملية الدفع.',
    };
  }

  const planPriceAed =
    record?.amountFils != null
      ? filsToAed(record.amountFils)
      : getPlatformSettings().subscriptionPlans?.[targetTier]?.priceAed || 0;

  const activated = await activateMerchantSubscription({
    merchantId: targetMerchantId,
    tier: targetTier,
    paymentId: cleanIntentId,
    amountAed: planPriceAed,
    provider: verification.provider === 'stripe' ? 'stripe' : 'ziina',
    autoRenew: record?.autoRenew,
  });

  if (!activated.success || !activated.merchant) {
    return { success: false, paid: true, error: activated.error || 'Failed to activate subscription' };
  }

  return {
    success: true,
    paid: true,
    merchant: activated.merchant,
    provider: verification.provider === 'disabled' ? undefined : verification.provider,
  };
}

/**
 * Verifies a hosted Ziina/Stripe subscription checkout upon redirect return.
 * Security: Strictly rejects sandbox intents; relies exclusively on server-bound
 * intent metadata (merchantId, targetTier, autoRenew) and direct provider API verification.
 */
export async function verifySubscriptionReturnIntent(intentId: string): Promise<{
  success: boolean;
  paid: boolean;
  merchant?: MerchantPartner;
  provider?: 'ziina' | 'stripe';
  error?: string;
}> {
  const cleanIntentId = (intentId || '').trim();
  if (!cleanIntentId || cleanIntentId.length > 160 || cleanIntentId.startsWith('SUB-SANDBOX-')) {
    return { success: false, paid: false, error: 'معرف عملية الدفع غير صالح.' };
  }

  const record = hostedIntents.get(cleanIntentId);
  if (!record || record.kind !== 'subscription' || !record.merchantId || !record.targetTier) {
    return { success: false, paid: false, error: 'تعذر العثور على طلب الاشتراك المطابق على الخادم.' };
  }
  if (record.provider === 'sandbox') {
    return { success: false, paid: false, error: 'الدفع التجريبي يتطلب تأكيداً داخل جلسة المتجر.' };
  }

  const verification = await verifyHostedPaymentIntent(cleanIntentId);
  if (!verification.success || !verification.paid) {
    return {
      success: false,
      paid: false,
      error: verification.error || 'لم يتم تأكيد اكتمال الدفع لدى البوابة بعد.',
    };
  }

  const provider: 'ziina' | 'stripe' = verification.provider === 'stripe' ? 'stripe' : 'ziina';

  // If Stripe checkout created a recurring subscription, record it server-side and cancel any prior tier subscription
  if (provider === 'stripe') {
    const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
    if (stripeSecret) {
      try {
        const sRes = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(cleanIntentId)}`,
          { headers: { Authorization: `Bearer ${stripeSecret}` } }
        );
        if (sRes.ok) {
          const session = (await sRes.json()) as { subscription?: string; customer?: string };
          if (session.subscription) {
            await cancelPreviousStripeSubscriptionIfDifferent(record.merchantId, session.subscription);
            await saveMerchantBillingProviderRecord({
              merchantId: record.merchantId,
              tier: record.targetTier,
              stripeSubscriptionId: session.subscription,
              stripeCustomerId: typeof session.customer === 'string' ? session.customer : undefined,
              autoRenew: true,
            });
          }
        }
      } catch {
        // Non-blocking fallback
      }
    }
  }

  const activated = await activateMerchantSubscription({
    merchantId: record.merchantId,
    tier: record.targetTier,
    paymentId: cleanIntentId,
    amountAed: filsToAed(record.amountFils),
    provider,
    autoRenew: true,
  });

  if (!activated.success || !activated.merchant) {
    return { success: false, paid: true, error: activated.error || 'Failed to activate subscription' };
  }

  return {
    success: true,
    paid: true,
    merchant: activated.merchant,
    provider,
  };
}

/**
 * Stops monthly auto-renewal for a partner store.
 * When Stripe is active and a recurring subscription exists, marks it cancel_at_period_end=true on Stripe.
 */
export async function cancelMerchantRecurringSubscription(params: {
  merchantId: string;
}): Promise<{ success: boolean; merchant?: MerchantPartner; error?: string }> {
  const { merchantId } = params;
  if (!merchantId) return { success: false, error: 'merchantId is required' };

  const stripeSecret = (process.env.STRIPE_SECRET_KEY || '').trim();
  const billingRec = await getMerchantBillingProviderRecord(merchantId);

  if (stripeSecret && billingRec?.stripeSubscriptionId) {
    try {
      const body = new URLSearchParams();
      body.append('cancel_at_period_end', 'true');
      await fetch(
        `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(billingRec.stripeSubscriptionId)}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeSecret}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        }
      );
    } catch {
      // Proceed to update Firestore state cleanly
    }
  }

  return cancelMerchantSubscription({ merchantId });
}

/**
 * Processes payment intent ledger record with strict idempotency & integer Fils math
 */
export async function processPaymentIntent(req: PaymentIntentRequest): Promise<PaymentIntentResponse> {
  if (!Number.isInteger(req.amountFils) || req.amountFils < 0) {
    throw new Error('INVALID_AMOUNT: amountFils must be a non-negative integer');
  }

  if (processedPayments.has(req.idempotencyKey)) {
    return processedPayments.get(req.idempotencyKey)!;
  }

  const gatewayConfig = getPaymentGatewayConfig();
  const nowIso = new Date().toISOString();
  const receiptNumber = `RCP-FLS-${Date.now()}`;
  const authCode = String(crypto.randomInt(100000, 1000000));

  const commissionPercent = req.merchantId
    ? getMerchantCommissionPercent(req.merchantId)
    : gatewayConfig.commissionRatePercent;
  const platformCommissionFils = Math.round((req.amountFils * commissionPercent) / 100);
  const merchantPayoutFils = req.amountFils - platformCommissionFils;

  if (req.paymentMethod === 'pickup_cash') {
    const transactionId = `TXN-CASH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const response: PaymentIntentResponse = {
      success: true,
      transactionId,
      orderId: req.orderId,
      status: 'PENDING_CASH_COLLECTION',
      amountFils: req.amountFils,
      amountAed: filsToAed(req.amountFils),
      platformCommissionFils,
      merchantPayoutFils,
      paymentMethod: 'pickup_cash',
      authorizationCode: `CASH-${authCode}`,
      receiptNumber,
      processedAt: nowIso,
      gatewayProvider: 'Cash Counter Ledger',
      isLiveEnvironment: gatewayConfig.isLive,
      wioSettlementBatchId: `WIO-SETTLE-${new Date().toISOString().slice(0, 10)}`,
    };

    processedPayments.set(req.idempotencyKey, response);
    return response;
  }

  const transactionId = `TXN-${gatewayConfig.activeGateway.toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const response: PaymentIntentResponse = {
    success: true,
    transactionId,
    orderId: req.orderId,
    status: 'SUCCEEDED',
    amountFils: req.amountFils,
    amountAed: filsToAed(req.amountFils),
    platformCommissionFils,
    merchantPayoutFils,
    paymentMethod: req.paymentMethod,
    authorizationCode: `AUTH-${authCode}`,
    receiptNumber,
    processedAt: nowIso,
    gatewayProvider: gatewayConfig.hasZiina
      ? 'Ziina UAE'
      : gatewayConfig.hasStripe
        ? req.paymentMethod === 'apple_pay'
          ? 'Apple Pay Direct'
          : 'Stripe UAE'
        : 'Sandbox Test',
    isLiveEnvironment: gatewayConfig.isLive,
    wioSettlementBatchId: `WIO-SETTLE-${new Date().toISOString().slice(0, 10)}`,
  };

  processedPayments.set(req.idempotencyKey, response);
  return response;
}

/**
 * Retrieves transaction by ID
 */
export function getPaymentTransaction(transactionId: string): PaymentIntentResponse | null {
  for (const [, txn] of processedPayments.entries()) {
    if (txn.transactionId === transactionId) {
      return txn;
    }
  }
  return null;
}
