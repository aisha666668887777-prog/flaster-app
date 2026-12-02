import { adminDb, getPickupSecretPepper, timingSafeStringEqual } from './adminAuth.ts';
import fs from 'fs';
import path from 'path';
import type {
  FirestoreSurplusItem,
  FulfillmentType,
  Order,
  OrderWorkflowStatus,
  RefundAuditLog,
  SurplusItem,
} from '../types/index.ts';
import { INITIAL_SURPLUS_ITEMS } from '../data/mockData.ts';
import crypto from 'crypto';
import { redeemPointsForOrder, refundRedeemedPoints, awardPurchaseReward } from './loyaltyService.ts';
import {
  CUSTOMER_SERVICE_FEE_AED,
  CUSTOMER_SERVICE_FEE_FILS,
  filsToAed,
  formatSequentialInvoiceNumber,
} from '../config/platformConfig.ts';
import {
  calculateOrderFinancials,
  getMerchantDeliverySettings,
  getNextSequentialInvoiceNumber,
  getMerchantCommissionPercent,
  getMerchantSubscriptionTier,
  isMerchantStoreOpen,
  updateTransactionLedgerStatus,
} from './financeService.ts';
import { isOnlinePaymentsEnabled, registerPaymentWebhookOrderSync } from './paymentService.ts';

export interface OrderItemRequest {
  itemId: string;
  quantity: number;
}

export interface CreateOrderParams {
  customerId: string;
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  merchantId: string;
  items: OrderItemRequest[];
  fulfillmentType: FulfillmentType;
  paymentMethod?: 'apple_pay' | 'credit_card' | 'pickup_cash';
  paymentStatus?: 'paid' | 'pending_cash' | 'sandbox_paid' | 'failed';
  paymentTransactionId?: string;
  paymentGateway?: string;
  idempotencyKey: string;
  pointsToRedeem?: number;
}

export interface CreateOrderResult {
  success: boolean;
  conflict?: boolean;
  orderId?: string;
  invoiceNumber?: string;
  code?: string;
  pickupCode?: string;
  totalFils?: number;
  serviceFeeFils?: number;
  deliveryFeeFils?: number;
  subtotalFils?: number;
  pointsRedeemed?: number;
  pointsDiscountFils?: number;
  stockUpdated?: { itemId: string; newStock: number; status: string }[];
  order?: Order;
  error?: string;
  idempotentReplay?: boolean;
}

export interface StoredServerOrder {
  id: string;
  invoiceNumber: string;
  code: string;
  pickupCode?: string;
  pickupCodeHash?: string;
  pickupFailedAttempts?: number;
  pickupLockedUntil?: string;
  pickupConsumed?: boolean;
  customerId: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  merchantId: string;
  subtotalFils: number;
  serviceFeeFils: number;
  deliveryFeeFils: number;
  pointsDiscountFils: number;
  pointsRedeemed: number;
  totalFils: number;
  commissionPercentAtOrder?: number;
  platformCommissionFils?: number;
  merchantEarningsFils?: number;
  subscriptionTierAtOrder?: 'normal' | 'pro' | 'max' | 'custom';
  fulfillmentType: FulfillmentType;
  paymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash';
  paymentStatus?: 'paid' | 'pending_cash' | 'sandbox_paid' | 'failed' | 'refunded';
  paymentTransactionId?: string;
  paymentGateway?: string;
  status: string;
  workflowStatus: OrderWorkflowStatus;
  quantity: number;
  item: SurplusItem;
  refundStatus?: 'none' | 'requested' | 'refunded' | 'rejected';
  refundReason?: string;
  refundedAt?: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// In-memory idempotency, catalog & security locks fallback when Firestore ADC is unavailable locally
const serverIdempotencyCache = new Map<
  string,
  { customerId: string; payloadHash: string; result: CreateOrderResult }
>();
const inMemoryStockOverrides = new Map<string, number>();
const serverCatalogItems = new Map<string, SurplusItem>(
  INITIAL_SURPLUS_ITEMS.map((it) => [it.id, it])
);
const activeRefundLocks = new Set<string>();
const refundedOrderIds = new Set<string>();

export function registerServerCatalogItem(item: SurplusItem): void {
  if (item?.id) {
    serverCatalogItems.set(item.id, item);
  }
}

export function getServerCatalogItem(itemId: string): SurplusItem | undefined {
  return serverCatalogItems.get(itemId);
}

export function getMerchantCatalogItems(merchantId?: string): SurplusItem[] {
  const all = Array.from(serverCatalogItems.values());
  if (!merchantId) return all;
  return all.filter((it) => it.merchant?.id === merchantId);
}

let cachedFirebaseWebConfig: { projectId: string; firestoreDatabaseId: string } | null | undefined;

function getFirebaseRestConfig(): { projectId: string; firestoreDatabaseId: string } | null {
  if (cachedFirebaseWebConfig !== undefined) return cachedFirebaseWebConfig;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      cachedFirebaseWebConfig = null;
      return null;
    }
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (raw.projectId && raw.firestoreDatabaseId) {
      cachedFirebaseWebConfig = {
        projectId: String(raw.projectId).trim(),
        firestoreDatabaseId: String(raw.firestoreDatabaseId).trim(),
      };
      return cachedFirebaseWebConfig;
    }
  } catch {
    // ignore
  }
  cachedFirebaseWebConfig = null;
  return null;
}

function readFsFieldStr(fields: Record<string, Record<string, unknown>>, key: string, fallback = ''): string {
  const f = fields[key];
  if (!f) return fallback;
  if (typeof f.stringValue === 'string') return f.stringValue;
  return fallback;
}

function readFsFieldNum(fields: Record<string, Record<string, unknown>>, key: string, fallback = 0): number {
  const f = fields[key];
  if (!f) return fallback;
  if (typeof f.integerValue === 'string' || typeof f.integerValue === 'number') {
    const n = Number(f.integerValue);
    return Number.isFinite(n) ? n : fallback;
  }
  if (typeof f.doubleValue === 'number') {
    return Number.isFinite(f.doubleValue) ? f.doubleValue : fallback;
  }
  return fallback;
}

function readFsFieldBool(fields: Record<string, Record<string, unknown>>, key: string, fallback = true): boolean {
  const f = fields[key];
  if (!f) return fallback;
  if (typeof f.booleanValue === 'boolean') return f.booleanValue;
  return fallback;
}

/**
 * Authoritatively reads a publicly readable /surplus_items/{itemId} document via
 * the official Firestore REST API when Firebase Admin IAM credentials are unavailable
 * on Starter Tier / after a server restart.
 */
async function fetchSurplusItemFromFirestoreRest(
  itemId: string
): Promise<{ item: SurplusItem; status: string } | null> {
  if (!/^[a-zA-Z0-9_\-+]{1,128}$/.test(itemId)) return null;
  const cfg = getFirebaseRestConfig();
  if (!cfg) return null;

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/surplus_items/${encodeURIComponent(itemId)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;

    const docJson = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    const fields = docJson.fields;
    if (!fields) return null;

    const discountedPriceFils = Math.max(1, Math.round(readFsFieldNum(fields, 'discountedPriceFils', 0)));
    const originalPriceFils = Math.max(
      discountedPriceFils,
      Math.round(readFsFieldNum(fields, 'originalPriceFils', discountedPriceFils))
    );
    const stockRemaining = Math.max(0, Math.round(readFsFieldNum(fields, 'stockRemaining', 1)));
    const status = readFsFieldStr(fields, 'status', 'active');
    const titleAr = readFsFieldStr(fields, 'titleAr', 'صنف طعام طازج');
    const titleEn = readFsFieldStr(fields, 'titleEn', titleAr);
    const merchantId = readFsFieldStr(fields, 'merchantId', 'flaster-partner');
    const merchantName = readFsFieldStr(fields, 'merchantName', 'Flaster Partner');
    const merchantNameAr = readFsFieldStr(fields, 'merchantNameAr', merchantName);
    const imageUrl = readFsFieldStr(fields, 'imageUrl', '');
    const category = (readFsFieldStr(fields, 'category', 'restaurants_cafeterias') ||
      'restaurants_cafeterias') as SurplusItem['category'];
    const offerType = readFsFieldStr(fields, 'offerType', 'surplus') === 'discounted' ? 'discounted' : 'surplus';

    const hydratedItem: SurplusItem = {
      id: readFsFieldStr(fields, 'id', itemId),
      title: { en: titleEn, ar: titleAr },
      merchant: {
        id: merchantId,
        name: merchantName,
        nameAr: merchantNameAr,
        verified: true,
        rating: 4.9,
        reviewsCount: 1,
        neighborhood: 'Ras Al Khaimah',
        neighborhoodAr: 'رأس الخيمة',
        distanceKm: 1.5,
        avatar: imageUrl,
        address: 'Ras Al Khaimah, UAE',
        addressAr: 'رأس الخيمة، الإمارات',
        lat: 25.7925,
        lng: 55.9555,
      },
      category,
      offerType,
      imageUrl,
      discountPercent:
        originalPriceFils > 0
          ? Math.round(((originalPriceFils - discountedPriceFils) / originalPriceFils) * 100)
          : 0,
      originalPrice: filsToAed(originalPriceFils),
      discountedPrice: filsToAed(discountedPriceFils),
      originalPriceFils,
      discountedPriceFils,
      stockRemaining,
      pickupStart: readFsFieldStr(fields, 'pickupStart', '18:00'),
      pickupEnd: readFsFieldStr(fields, 'pickupEnd', '22:00'),
      pickupDate: (readFsFieldStr(fields, 'pickupDate', 'today') === 'tomorrow' ? 'tomorrow' : 'today'),
      expiryTime: readFsFieldStr(fields, 'expiryTime', '') || undefined,
      co2SavedKg: readFsFieldNum(fields, 'co2SavedKg', 2.5),
      description: {
        en: readFsFieldStr(fields, 'descriptionEn', ''),
        ar: readFsFieldStr(fields, 'descriptionAr', ''),
      },
      possibleContents: { en: [], ar: [] },
      allergens: [],
      isHalal: readFsFieldBool(fields, 'isHalal', true),
      deliveryAvailable: readFsFieldBool(fields, 'deliveryAvailable', true),
      tags: ['Flaster'],
    };

    // Cache in server memory so subsequent orders are instant
    serverCatalogItems.set(hydratedItem.id, hydratedItem);
    return { item: hydratedItem, status };
  } catch {
    return null;
  }
}

function createEmptyFallbackItem(merchantId = 'flaster-partner'): SurplusItem {
  return {
    id: `fallback-${merchantId}`,
    title: { en: 'Fresh Food Item', ar: 'صنف طعام طازج' },
    merchant: {
      id: merchantId,
      name: 'Flaster Partner',
      nameAr: 'شريك فلاستر',
      verified: true,
      rating: 5.0,
      reviewsCount: 0,
      neighborhood: 'Ras Al Khaimah',
      neighborhoodAr: 'رأس الخيمة',
      distanceKm: 0,
      avatar: '',
      address: 'Ras Al Khaimah, UAE',
      addressAr: 'رأس الخيمة، الإمارات',
      lat: 25.7925,
      lng: 55.9555,
    },
    category: 'gourmet',
    imageUrl: '',
    discountPercent: 50,
    originalPrice: 0,
    discountedPrice: 0,
    stockRemaining: 0,
    pickupStart: '20:00',
    pickupEnd: '22:00',
    pickupDate: 'today',
    co2SavedKg: 2.5,
    description: { en: '', ar: '' },
    possibleContents: { en: [], ar: [] },
    allergens: [],
    isHalal: true,
    tags: [],
  };
}

// Production clean slate: starts with zero fake demo orders
const serverOrdersCache = new Map<string, StoredServerOrder>();
const refundAuditLogs: RefundAuditLog[] = [];

// Sync order payment status when verified Ziina/Stripe webhooks arrive
registerPaymentWebhookOrderSync(async ({ intentId, orderId, status, provider }) => {
  let targetOrder = orderId ? serverOrdersCache.get(orderId) : undefined;
  if (!targetOrder) {
    for (const ord of serverOrdersCache.values()) {
      if (ord.paymentTransactionId === intentId) {
        targetOrder = ord;
        break;
      }
    }
  }
  if (!targetOrder) return;

  const nowIso = new Date().toISOString();
  targetOrder.paymentStatus =
    status === 'completed' ? 'paid' : status === 'failed' || status === 'canceled' ? 'failed' : 'paid';
  targetOrder.paymentGateway = provider === 'ziina' ? 'Ziina UAE' : 'Stripe UAE';
  targetOrder.updatedAt = nowIso;
  serverOrdersCache.set(targetOrder.id, targetOrder);

  try {
    await adminDb.collection('orders').doc(targetOrder.id).set(
      {
        paymentStatus: targetOrder.paymentStatus,
        paymentGateway: targetOrder.paymentGateway,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('[OrderSync] Deferred Firestore webhook sync (offline/local):', err instanceof Error ? err.message : err);
  }
});

export function registerOrderInServerCache(order: StoredServerOrder): void {
  serverOrdersCache.set(order.id, order);
}

export function getServerOrder(orderId: string): StoredServerOrder | undefined {
  return serverOrdersCache.get(orderId);
}

export function getAllServerOrdersSnapshot(): Array<{
  id: string;
  customerId: string;
  customerPhone: string;
  merchantId: string;
  merchantName: string;
  status: string;
  createdAt: string;
  acceptedAt?: string;
  items: Array<{ itemId: string; title: string; quantity: number }>;
}> {
  return Array.from(serverOrdersCache.values()).map((o) => ({
    id: o.id,
    customerId: o.customerId,
    customerPhone: o.customerPhone,
    merchantId: o.merchantId,
    merchantName: o.item?.merchant?.nameAr || o.item?.merchant?.name || o.merchantId,
    status: o.workflowStatus || o.status,
    createdAt: o.createdAt,
    acceptedAt: o.acceptedAt,
    items: [
      {
        itemId: o.item?.id || '',
        title: o.item?.title?.ar || o.item?.title?.en || '',
        quantity: o.quantity || 1,
      },
    ],
  }));
}

export function getRefundAuditLogs(): RefundAuditLog[] {
  return [...refundAuditLogs];
}

function toUiOrder(stored: StoredServerOrder): Order {
  const wf = stored.workflowStatus || (stored.status as OrderWorkflowStatus) || 'placed';
  const isCollected =
    wf === 'completed' || wf === 'collected' || stored.status === 'collected';
  const isCancelled = wf === 'cancelled' || stored.status === 'cancelled';

  return {
    id: stored.id,
    code: stored.code,
    pickupCode: stored.pickupCode,
    invoiceNumber: stored.invoiceNumber,
    receiptNumber: stored.invoiceNumber,
    customerId: stored.customerId,
    customerName: stored.customerName,
    customerPhone: stored.customerPhone,
    deliveryAddress: stored.deliveryAddress,
    subtotalFils: stored.subtotalFils,
    serviceFeeFils: stored.serviceFeeFils ?? CUSTOMER_SERVICE_FEE_FILS,
    deliveryFeeFils: stored.deliveryFeeFils ?? 0,
    pointsDiscountFils: stored.pointsDiscountFils,
    pointsRedeemed: stored.pointsRedeemed,
    totalFils: stored.totalFils,
    commissionPercentAtOrder: stored.commissionPercentAtOrder,
    platformCommissionFils: stored.platformCommissionFils,
    merchantEarningsFils: stored.merchantEarningsFils,
    subscriptionTierAtOrder: stored.subscriptionTierAtOrder,
    item: stored.item,
    quantity: stored.quantity || 1,
    totalAed: filsToAed(stored.totalFils),
    serviceFeeAed: filsToAed(stored.serviceFeeFils ?? CUSTOMER_SERVICE_FEE_FILS),
    deliveryFeeAed: filsToAed(stored.deliveryFeeFils ?? 0),
    pointsDiscountAed: filsToAed(stored.pointsDiscountFils),
    co2SavedKg: Number(((stored.item?.co2SavedKg || 2.5) * (stored.quantity || 1)).toFixed(1)),
    createdAt: stored.createdAt,
    acceptedAt: stored.acceptedAt,
    pickupStart: stored.item?.pickupStart || '20:00',
    pickupEnd: stored.item?.pickupEnd || '22:30',
    pickupDate: stored.item?.pickupDate || 'today',
    status: isCancelled ? 'cancelled' : isCollected ? 'collected' : 'active',
    workflowStatus: wf,
    fulfillmentType: stored.fulfillmentType === 'delivery' ? 'delivery' : 'pickup',
    paymentMethod: stored.paymentMethod || 'pickup_cash',
    paymentStatus: stored.paymentStatus,
    paymentTransactionId: stored.paymentTransactionId,
    paymentGateway: stored.paymentGateway,
    refundStatus: stored.refundStatus || 'none',
    refundReason: stored.refundReason,
    refundedAt: stored.refundedAt,
  };
}

/**
 * Returns synchronized orders merged across Firestore & Server Cache (scoped by caller identity).
 */
export async function getAllOrdersSynced(filter?: {
  customerId?: string;
  merchantId?: string;
  includeAll?: boolean;
}): Promise<Order[]> {
  try {
    const snap = await adminDb
      .collection('orders')
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();

    snap.forEach((docSnap: any) => {
      const data = docSnap.data() as Record<string, unknown>;
      const id = String(data.id || docSnap.id);
      const existing = serverOrdersCache.get(id);

      if (existing) {
        const remoteStatus = String(data.status || existing.status);
        existing.status = remoteStatus;
        existing.workflowStatus = (data.workflowStatus ||
          remoteStatus ||
          existing.workflowStatus) as OrderWorkflowStatus;
        if (data.refundStatus) {
          existing.refundStatus = data.refundStatus as StoredServerOrder['refundStatus'];
          if (data.refundStatus === 'refunded') refundedOrderIds.add(id);
        }
        if (data.updatedAt) {
          existing.updatedAt = String(data.updatedAt);
        }
        serverOrdersCache.set(id, existing);
      } else {
        const itemsArr = Array.isArray(data.items)
          ? (data.items as Array<{ itemId?: string; quantity?: number }>)
          : [];
        const firstItem = itemsArr[0];
        const matchedCatalogItem =
          (data.itemSnapshot as SurplusItem | undefined) ||
          (firstItem?.itemId ? serverCatalogItems.get(firstItem.itemId) : undefined) ||
          INITIAL_SURPLUS_ITEMS.find((it) => it.merchant.id === data.merchantId) ||
          createEmptyFallbackItem(String(data.merchantId || 'flaster-partner'));

        const remoteStatus = String(data.status || 'placed');
        const totalFils = Number(data.totalFils || matchedCatalogItem.discountedPriceFils || 0);
        const stored: StoredServerOrder = {
          id,
          invoiceNumber: String(data.invoiceNumber || formatSequentialInvoiceNumber(1001)),
          code: String(data.code || `RAK-${id.slice(-4).toUpperCase()}`),
          pickupCode: data.pickupCode ? String(data.pickupCode) : undefined,
          pickupCodeHash: data.pickupCodeHash ? String(data.pickupCodeHash) : undefined,
          customerId: String(data.customerId || 'customer'),
          customerName: String(data.customerName || 'عميل فلاستر'),
          customerPhone: String(data.customerPhone || ''),
          deliveryAddress: String(data.deliveryAddress || ''),
          merchantId: String(data.merchantId || matchedCatalogItem.merchant.id || 'flaster-partner'),
          subtotalFils: Number(data.subtotalFils || totalFils),
          serviceFeeFils:
            typeof data.serviceFeeFils === 'number'
              ? Number(data.serviceFeeFils)
              : CUSTOMER_SERVICE_FEE_FILS,
          deliveryFeeFils: typeof data.deliveryFeeFils === 'number' ? Math.max(0, Math.round(Number(data.deliveryFeeFils))) : 0,
          pointsDiscountFils: Number(data.pointsDiscountFils || 0),
          pointsRedeemed: Number(data.pointsRedeemed || 0),
          totalFils,
          commissionPercentAtOrder:
            typeof data.commissionPercentAtOrder === 'number'
              ? Number(data.commissionPercentAtOrder)
              : undefined,
          platformCommissionFils:
            typeof data.platformCommissionFils === 'number'
              ? Math.round(Number(data.platformCommissionFils))
              : undefined,
          merchantEarningsFils:
            typeof data.merchantEarningsFils === 'number'
              ? Math.round(Number(data.merchantEarningsFils))
              : undefined,
          subscriptionTierAtOrder:
            data.subscriptionTierAtOrder === 'normal' ||
            data.subscriptionTierAtOrder === 'pro' ||
            data.subscriptionTierAtOrder === 'max' ||
            data.subscriptionTierAtOrder === 'custom'
              ? data.subscriptionTierAtOrder
              : undefined,
          fulfillmentType: data.fulfillmentType === 'delivery' ? 'delivery' : 'pickup',
          paymentMethod:
            (data.paymentMethod as 'apple_pay' | 'credit_card' | 'pickup_cash') || 'pickup_cash',
          paymentStatus: data.paymentStatus as StoredServerOrder['paymentStatus'],
          paymentTransactionId: data.paymentTransactionId
            ? String(data.paymentTransactionId)
            : undefined,
          paymentGateway: data.paymentGateway ? String(data.paymentGateway) : undefined,
          status: remoteStatus,
          workflowStatus: (data.workflowStatus || remoteStatus) as OrderWorkflowStatus,
          quantity: Number(firstItem?.quantity || 1),
          item: matchedCatalogItem,
          refundStatus: (data.refundStatus as StoredServerOrder['refundStatus']) || 'none',
          refundReason: data.refundReason ? String(data.refundReason) : undefined,
          refundedAt: data.refundedAt ? String(data.refundedAt) : undefined,
          acceptedAt: data.acceptedAt ? String(data.acceptedAt) : undefined,
          createdAt: String(data.createdAt || new Date().toISOString()),
          updatedAt: String(data.updatedAt || data.createdAt || new Date().toISOString()),
        };
        if (stored.refundStatus === 'refunded') refundedOrderIds.add(id);
        serverOrdersCache.set(id, stored);
      }
    });
  } catch (err) {
    console.warn('[Orders] Using serverOrdersCache (Firestore Admin offline):', err instanceof Error ? err.message : err);
  }

  let list = Array.from(serverOrdersCache.values());
  if (!filter?.includeAll) {
    if (filter?.merchantId) {
      list = list.filter((o) => o.merchantId === filter.merchantId);
    } else if (filter?.customerId) {
      list = list.filter((o) => o.customerId === filter.customerId);
    } else {
      list = [];
    }
  }

  return list
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map(toUiOrder);
}

/**
 * Validates whether an order status is eligible for customer cancellation/refund.
 */
export function isOrderRefundableStatus(status: string): boolean {
  const normalized = String(status || '').toLowerCase().trim();
  return normalized === 'placed' || normalized === 'pending' || normalized === 'new';
}

/**
 * Server-side Refund & Cancellation Validator + Logger.
 * Security Guarantees:
 * - Atomic concurrency lock prevents double-refund race conditions.
 * - Strictly rejects duplicate refunds (refundStatus === 'refunded').
 * - Strictly enforces refund amount <= order.totalFils (never exceeds order total).
 * - Server order record ALWAYS overrides any external status/amount hint when present.
 */
export async function validateAndProcessOrderRefund(params: {
  orderId: string;
  customerId: string;
  requestedBy: string;
  reason: string;
  currentStatusOverride?: string;
  amountFilsOverride?: number;
  allowMissingOrderForTest?: boolean;
}): Promise<{
  success: boolean;
  notFound?: boolean;
  orderId: string;
  refundStatus: 'refunded' | 'rejected';
  refundedAmountFils?: number;
  auditLog: RefundAuditLog;
  messageAr: string;
  messageEn: string;
  error?: string;
}> {
  const {
    orderId,
    customerId,
    requestedBy,
    reason,
    currentStatusOverride,
    amountFilsOverride,
    allowMissingOrderForTest = false,
  } = params;
  const nowIso = new Date().toISOString();

  if (activeRefundLocks.has(orderId)) {
    const lockLog: RefundAuditLog = {
      id: `RLOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
      orderId,
      customerId,
      requestedBy,
      amountFils: 0,
      orderStatusAtRequest: 'locked',
      outcome: 'REJECTED',
      reason: reason || 'Concurrent refund attempt',
      rejectionReason: 'CONCURRENT_REFUND_IN_PROGRESS',
      timestamp: nowIso,
    };
    refundAuditLogs.unshift(lockLog);
    return {
      success: false,
      orderId,
      refundStatus: 'rejected',
      auditLog: lockLog,
      messageAr: 'طلب الاسترداد قيد المعالجة بالفعل.',
      messageEn: 'Refund is already being processed for this order.',
      error: lockLog.rejectionReason,
    };
  }

  activeRefundLocks.add(orderId);
  try {
    let cachedOrder = serverOrdersCache.get(orderId);
    try {
      const orderDoc = await adminDb.collection('orders').doc(orderId).get();
      if (orderDoc.exists) {
        const data = orderDoc.data()!;
        const fallbackItem =
          cachedOrder?.item ||
          (data.itemSnapshot as SurplusItem | undefined) ||
          createEmptyFallbackItem(String(data.merchantId || 'flaster-partner'));
        cachedOrder = {
          id: orderId,
          invoiceNumber: data.invoiceNumber || `INV-2026-01001`,
          code: data.code || 'RAK-0000',
          pickupCode: data.pickupCode || cachedOrder?.pickupCode,
          customerId: data.customerId || customerId,
          customerName: data.customerName || '',
          customerPhone: data.customerPhone || '',
          deliveryAddress: data.deliveryAddress || '',
          merchantId: data.merchantId || '',
          subtotalFils: Number(data.subtotalFils || 0),
          serviceFeeFils:
            typeof data.serviceFeeFils === 'number'
              ? Number(data.serviceFeeFils)
              : CUSTOMER_SERVICE_FEE_FILS,
          deliveryFeeFils: 0,
          pointsDiscountFils: Number(data.pointsDiscountFils || 0),
          pointsRedeemed: Number(data.pointsRedeemed || 0),
          totalFils: Number(data.totalFils || 0),
          fulfillmentType: data.fulfillmentType === 'delivery' ? 'delivery' : 'pickup',
          paymentMethod: data.paymentMethod || 'pickup_cash',
          status: data.status || 'placed',
          workflowStatus: (data.workflowStatus || data.status || 'placed') as OrderWorkflowStatus,
          quantity: cachedOrder?.quantity || 1,
          item: fallbackItem,
          refundStatus: data.refundStatus || cachedOrder?.refundStatus || 'none',
          createdAt: data.createdAt || nowIso,
          updatedAt: nowIso,
        };
        serverOrdersCache.set(orderId, cachedOrder);
      }
    } catch (err) {
      console.warn('[Refund] Falling back to server cache:', err instanceof Error ? err.message : err);
    }

    if (!cachedOrder && !allowMissingOrderForTest) {
      const notFoundLog: RefundAuditLog = {
        id: `RLOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
        orderId,
        customerId,
        requestedBy,
        amountFils: 0,
        orderStatusAtRequest: 'not_found',
        outcome: 'REJECTED',
        reason: reason || 'Order not found',
        rejectionReason: 'ORDER_NOT_FOUND',
        timestamp: nowIso,
      };
      refundAuditLogs.unshift(notFoundLog);
      return {
        success: false,
        notFound: true,
        orderId,
        refundStatus: 'rejected',
        auditLog: notFoundLog,
        messageAr: 'الطلب غير موجود.',
        messageEn: 'Order not found.',
        error: 'ORDER_NOT_FOUND',
      };
    }

    // Never allow client overrides when authoritative order record exists
    const authoritativeStatus = cachedOrder
      ? cachedOrder.workflowStatus || cachedOrder.status
      : currentStatusOverride || 'placed';
    const authoritativeMaxFils = cachedOrder
      ? cachedOrder.totalFils
      : Math.max(0, Math.round(amountFilsOverride ?? 0));
    const requestedAmountFils =
      amountFilsOverride !== undefined
        ? Math.round(amountFilsOverride)
        : authoritativeMaxFils;

    // Prevent double-refund
    if (cachedOrder?.refundStatus === 'refunded' || refundedOrderIds.has(orderId)) {
      const rejectedLog: RefundAuditLog = {
        id: `RLOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
        orderId,
        customerId,
        requestedBy,
        amountFils: authoritativeMaxFils,
        orderStatusAtRequest: authoritativeStatus,
        outcome: 'REJECTED',
        reason: reason || 'Duplicate refund request',
        rejectionReason: 'ALREADY_REFUNDED: Order has already been refunded.',
        timestamp: nowIso,
      };
      refundAuditLogs.unshift(rejectedLog);
      return {
        success: false,
        orderId,
        refundStatus: 'rejected',
        auditLog: rejectedLog,
        messageAr: 'تم استرداد مبلغ هذا الطلب مسبقاً ولا يمكن تكرار الاسترداد.',
        messageEn: 'This order has already been refunded.',
        error: rejectedLog.rejectionReason,
      };
    }

    // Prevent refund exceeding authoritative order total
    if (
      !Number.isInteger(requestedAmountFils) ||
      requestedAmountFils < 0 ||
      requestedAmountFils > authoritativeMaxFils
    ) {
      const overAmountLog: RefundAuditLog = {
        id: `RLOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
        orderId,
        customerId,
        requestedBy,
        amountFils: requestedAmountFils,
        orderStatusAtRequest: authoritativeStatus,
        outcome: 'REJECTED',
        reason: reason || 'Invalid refund amount',
        rejectionReason: `REFUND_EXCEEDS_ORDER_TOTAL: Requested ${requestedAmountFils} fils exceeds order total ${authoritativeMaxFils} fils.`,
        timestamp: nowIso,
      };
      refundAuditLogs.unshift(overAmountLog);
      return {
        success: false,
        orderId,
        refundStatus: 'rejected',
        auditLog: overAmountLog,
        messageAr: 'مبلغ الاسترداد المطلوب يتجاوز إجمالي قيمة الطلب.',
        messageEn: 'Refund amount cannot exceed order total.',
        error: overAmountLog.rejectionReason,
      };
    }

    if (!isOrderRefundableStatus(authoritativeStatus)) {
      const rejectionReason = `REFUND_BLOCKED_BY_POLICY: Cannot refund order in status '${authoritativeStatus}'. Refunds are only allowed before the merchant accepts or prepares the order.`;
      const rejectedLog: RefundAuditLog = {
        id: `RLOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
        orderId,
        customerId,
        requestedBy,
        amountFils: requestedAmountFils,
        orderStatusAtRequest: authoritativeStatus,
        outcome: 'REJECTED',
        reason: reason || 'Customer requested cancellation',
        rejectionReason,
        timestamp: nowIso,
      };
      refundAuditLogs.unshift(rejectedLog);

      try {
        await adminDb.collection('refund_logs').doc(rejectedLog.id).set(rejectedLog);
      } catch (err) {
        console.warn('[Refund] Local audit log fallback:', err instanceof Error ? err.message : err);
      }

      return {
        success: false,
        orderId,
        refundStatus: 'rejected',
        auditLog: rejectedLog,
        messageAr: `عذراً، لا يمكن إلغاء الطلب بعد قبول المطعم له أو بدء تحضيره أو استلامه (الحالة الحالية: ${authoritativeStatus}). يُسمح بالإلغاء فقط قبل قبول المطعم للطلب.`,
        messageEn: `Cancellation denied: Orders can only be cancelled before the restaurant accepts or starts preparing the order (Current status: ${authoritativeStatus}).`,
        error: rejectionReason,
      };
    }

    // Mark cancelled atomically
    refundedOrderIds.add(orderId);

    if (cachedOrder) {
      cachedOrder.status = 'cancelled';
      cachedOrder.workflowStatus = 'cancelled';
      cachedOrder.refundStatus = 'refunded';
      cachedOrder.paymentStatus = 'refunded';
      cachedOrder.refundReason = reason;
      cachedOrder.refundedAt = nowIso;
      cachedOrder.updatedAt = nowIso;
      serverOrdersCache.set(orderId, cachedOrder);

      if (cachedOrder.pointsRedeemed > 0) {
        refundRedeemedPoints(cachedOrder.customerId, orderId);
      }
    }

    const approvedLog: RefundAuditLog = {
      id: `RLOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
      orderId,
      customerId,
      requestedBy,
      amountFils: requestedAmountFils,
      orderStatusAtRequest: authoritativeStatus,
      outcome: 'APPROVED',
      reason: reason || 'Cancelled prior to merchant acceptance',
      timestamp: nowIso,
    };
    refundAuditLogs.unshift(approvedLog);

    try {
      await adminDb
        .collection('orders')
        .doc(orderId)
        .set(
          {
            status: 'cancelled',
            workflowStatus: 'cancelled',
            refundStatus: 'refunded',
            paymentStatus: 'refunded',
            refundReason: reason.slice(0, 300),
            refundedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      await adminDb.collection('refund_logs').doc(approvedLog.id).set(approvedLog);
    } catch (err) {
      console.warn('[Cancel] Local Firestore persist fallback:', err instanceof Error ? err.message : err);
    }

    return {
      success: true,
      orderId,
      refundStatus: 'refunded',
      refundedAmountFils: requestedAmountFils,
      auditLog: approvedLog,
      messageAr: 'تم إلغاء الطلب بنجاح (قبل قبول المطعم).',
      messageEn: 'Order cancelled successfully prior to restaurant acceptance.',
    };
  } finally {
    activeRefundLocks.delete(orderId);
  }
}

/**
 * Local fallback verification for pickup codes when Firestore Admin credentials are unavailable.
 * ALWAYS validates code cryptographically using HMAC-SHA256 + crypto.timingSafeEqual + 3-attempt lockout.
 */
export function verifyPickupCodeLocally(params: {
  orderId: string;
  pickupCode: string;
  verifiedBy: string;
}): {
  success: boolean;
  statusCode: number;
  orderId: string;
  status?: string;
  completedAt?: string;
  rewardInfo?: ReturnType<typeof awardPurchaseReward>;
  error?: string;
  message?: string;
} {
  const { orderId, pickupCode, verifiedBy } = params;
  const cached = serverOrdersCache.get(orderId);
  if (!cached) {
    return {
      success: false,
      statusCode: 404,
      orderId,
      error: 'ORDER_NOT_FOUND: الطلب غير موجود',
    };
  }

  if (cached.pickupConsumed || cached.workflowStatus === 'completed' || cached.status === 'collected') {
    return {
      success: false,
      statusCode: 400,
      orderId,
      error: 'ALREADY_CONSUMED: تم استلام هذا الطلب واستهلاك الرمز مسبقاً',
    };
  }

  const now = Date.now();
  if (cached.pickupLockedUntil && now < new Date(cached.pickupLockedUntil).getTime()) {
    const remainingMinutes = Math.ceil((new Date(cached.pickupLockedUntil).getTime() - now) / 60000);
    return {
      success: false,
      statusCode: 429,
      orderId,
      error: `LOCKED_OUT: تم قفل التحقق من هذا الرمز مؤقتاً. المتبقي: ${remainingMinutes} دقيقة.`,
    };
  }

  const currentState = String(cached.workflowStatus || cached.status || 'placed').toLowerCase();
  if (currentState === 'completed' || currentState === 'collected' || currentState === 'cancelled') {
    return {
      success: false,
      statusCode: 400,
      orderId,
      error: `INVALID_STATE: لا يمكن التحقق من هذا الطلب لأن حالته الحالية (${currentState})`,
    };
  }

  const pepper = getPickupSecretPepper();
  const providedHash = crypto
    .createHmac('sha256', pepper)
    .update(pickupCode.trim())
    .digest('hex');

  const expectedHash =
    cached.pickupCodeHash ||
    (cached.pickupCode
      ? crypto.createHmac('sha256', pepper).update(cached.pickupCode.trim()).digest('hex')
      : '');

  if (!expectedHash || !timingSafeStringEqual(providedHash, expectedHash)) {
    const newFailed = (cached.pickupFailedAttempts || 0) + 1;
    cached.pickupFailedAttempts = newFailed;
    if (newFailed >= 3) {
      cached.pickupLockedUntil = new Date(now + 30 * 60 * 1000).toISOString();
      serverOrdersCache.set(orderId, cached);
      return {
        success: false,
        statusCode: 429,
        orderId,
        error: 'MAX_ATTEMPTS_EXCEEDED: تم إدخال رمز خاطئ 3 مرات متتالية. تم قفل الطلب لمدة 30 دقيقة.',
      };
    }
    serverOrdersCache.set(orderId, cached);
    return {
      success: false,
      statusCode: 400,
      orderId,
      error: `INVALID_CODE: رمز الاستلام غير صحيح. المحاولات المتبقية: ${3 - newFailed}`,
    };
  }

  const nowIso = new Date().toISOString();
  cached.status = 'completed';
  cached.workflowStatus = 'completed';
  cached.pickupConsumed = true;
  cached.updatedAt = nowIso;
  serverOrdersCache.set(orderId, cached);

  const rewardInfo = cached.customerId
    ? awardPurchaseReward(cached.customerId, orderId)
    : undefined;

  return {
    success: true,
    statusCode: 200,
    orderId,
    status: 'completed',
    completedAt: nowIso,
    rewardInfo,
    message: `تم التحقق من رمز الاستلام بنجاح (${verifiedBy})، واكتمل تسليم الوجبة!`,
  };
}

/**
 * Creates an order authoritatively, resolving prices STRICTLY from server catalog / Firestore
 * (never trusting client-supplied itemSnapshot prices).
 * All monetary math uses integer UAE Fils (1 AED = 100 Fils).
 */
export async function createOrderAtomic(params: CreateOrderParams): Promise<CreateOrderResult> {
  const {
    customerId,
    customerName = 'Customer',
    customerPhone = '',
    deliveryAddress: rawDeliveryAddress = '',
    merchantId,
    items,
    fulfillmentType = 'pickup',
    paymentMethod = 'pickup_cash',
    paymentStatus,
    paymentTransactionId,
    paymentGateway,
    idempotencyKey,
    pointsToRedeem = 0,
  } = params;
  // Restaurant-own delivery is optional and validated strictly against merchant & per-item settings below
  const requestedDelivery = fulfillmentType === 'delivery';
  const effectiveFulfillmentType: FulfillmentType = requestedDelivery ? 'delivery' : 'pickup';
  const deliveryAddress = requestedDelivery ? String(rawDeliveryAddress || '').trim().slice(0, 300) : '';
  const effectivePaymentMethod: 'apple_pay' | 'credit_card' | 'pickup_cash' =
    isOnlinePaymentsEnabled() && (paymentMethod === 'apple_pay' || paymentMethod === 'credit_card')
      ? paymentMethod
      : 'pickup_cash';

  if (!customerId) throw new Error('customerId is mandatory');
  if (!merchantId) throw new Error('merchantId is mandatory');
  if (!items || items.length === 0) throw new Error('At least one item is required');
  if (!idempotencyKey) throw new Error('idempotencyKey is mandatory');
  if (!Number.isInteger(pointsToRedeem) || pointsToRedeem < 0) {
    return {
      success: false,
      error: 'INVALID_POINTS: pointsToRedeem must be a non-negative integer',
    };
  }

  const itemQuantities = new Map<string, number>();
  for (const it of items) {
    if (!it.itemId || typeof it.itemId !== 'string' || it.quantity <= 0 || !Number.isInteger(it.quantity)) {
      return {
        success: false,
        error: `INVALID_ITEM_QUANTITY: Invalid item or integer quantity for item ${it.itemId}`,
      };
    }
    itemQuantities.set(it.itemId, (itemQuantities.get(it.itemId) || 0) + it.quantity);
  }

  const payloadHash = crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        customerId,
        merchantId,
        items: Array.from(itemQuantities.entries()),
        fulfillmentType: effectiveFulfillmentType,
        pointsToRedeem,
      })
    )
    .digest('hex');

  // Check in-memory idempotency first
  const cachedIdem = serverIdempotencyCache.get(idempotencyKey);
  if (cachedIdem) {
    if (cachedIdem.customerId === customerId && cachedIdem.payloadHash === payloadHash) {
      return { ...cachedIdem.result, idempotentReplay: true };
    }
    return {
      success: false,
      conflict: true,
      error: 'IDEMPOTENCY_CONFLICT: Key reused with different payload',
    };
  }

  // Verify store is currently Open (not manually closed by merchant)
  let merchantOpen = isMerchantStoreOpen(merchantId);
  try {
    const merchantSnap = await adminDb.collection('merchants').doc(merchantId).get();
    if (merchantSnap.exists) {
      const mData = merchantSnap.data() as { isOpen?: boolean };
      if (mData && mData.isOpen === false) {
        merchantOpen = false;
      } else if (mData && mData.isOpen === true) {
        merchantOpen = true;
      }
    }
  } catch {
    // Use in-memory open status fallback
  }
  if (!merchantOpen) {
    return {
      success: false,
      error: 'STORE_CLOSED: عذراً، هذا المتجر مغلق حالياً ولا يستقبل طلبات جديدة.',
    };
  }

  // Validate optional restaurant-own delivery settings
  const merchantDeliveryCfg = await getMerchantDeliverySettings(merchantId);
  if (effectiveFulfillmentType === 'delivery') {
    if (!merchantDeliveryCfg.offersDelivery) {
      return {
        success: false,
        error: 'DELIVERY_NOT_OFFERED: هذا المطعم لا يقدم خدمة التوصيل حالياً — الطلب متاح للاستلام من المطعم فقط.',
      };
    }
    if (!deliveryAddress || deliveryAddress.length < 4) {
      return {
        success: false,
        error: 'DELIVERY_ADDRESS_REQUIRED: يرجى إدخال عنوان التوصيل لإتمام طلب التوصيل.',
      };
    }
  }

  const orderId = `FLS-ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const invoiceNumber = getNextSequentialInvoiceNumber();
  const rawPickupCode = String(crypto.randomInt(100000, 1000000));
  const serverPepper = getPickupSecretPepper();
  const pickupCodeHash = crypto
    .createHmac('sha256', serverPepper)
    .update(rawPickupCode)
    .digest('hex');
  const nowIso = new Date().toISOString();

  // Compute totals STRICTLY from Firestore surplus_items or authoritative serverCatalogItems
  let subtotalFils = 0;
  let totalQuantity = 0;
  let primaryItem: SurplusItem | null = null;
  const firestoreStockUpdates: { itemId: string; newStock: number; status: string }[] = [];
  const orderItemsSnapshot: {
    itemId: string;
    titleAr: string;
    titleEn: string;
    quantity: number;
    unitPriceFils: number;
    totalPriceFils: number;
  }[] = [];

  for (const [itemId, requestedQty] of itemQuantities) {
    let resolvedUnitFils = 0;
    let resolvedTitleAr = '';
    let resolvedTitleEn = '';
    let resolvedStock = 0;
    let resolvedActive = false;
    let hasFirestoreDoc = false;

    let resolvedDeliveryAllowed = true;
    try {
      const itemSnap = await adminDb.collection('surplus_items').doc(itemId).get();
      if (itemSnap.exists) {
        hasFirestoreDoc = true;
        const fsData = itemSnap.data() as FirestoreSurplusItem;
        resolvedUnitFils = Math.round(fsData.discountedPriceFils);
        resolvedTitleAr = fsData.titleAr;
        resolvedTitleEn = fsData.titleEn;
        resolvedStock = fsData.stockRemaining;
        resolvedActive = fsData.status === 'active';
        if (fsData.deliveryAvailable === false) {
          resolvedDeliveryAllowed = false;
        }
      }
    } catch {
      // Firestore Admin unavailable locally; fall back to authoritative server catalog
    }

    let catalogItem = serverCatalogItems.get(itemId) || null;
    if (!hasFirestoreDoc && !catalogItem) {
      const restDoc = await fetchSurplusItemFromFirestoreRest(itemId);
      if (restDoc) {
        catalogItem = restDoc.item;
        resolvedUnitFils = Math.round(
          restDoc.item.discountedPriceFils ?? Math.round(restDoc.item.discountedPrice * 100)
        );
        resolvedTitleAr = restDoc.item.title.ar;
        resolvedTitleEn = restDoc.item.title.en;
        resolvedStock = inMemoryStockOverrides.has(itemId)
          ? inMemoryStockOverrides.get(itemId)!
          : restDoc.item.stockRemaining;
        resolvedActive = restDoc.status === 'active' && resolvedStock > 0;
        if (restDoc.item.deliveryAvailable === false) {
          resolvedDeliveryAllowed = false;
        }
      }
    }

    if (!hasFirestoreDoc && resolvedUnitFils === 0) {
      if (!catalogItem) {
        return {
          success: false,
          error: `ITEM_NOT_FOUND: عذراً، لم يتم العثور على الصنف المطلوب (${itemId}). يرجى تحديث الصفحة والمحاولة مجدداً.`,
        };
      }
      resolvedUnitFils = Math.round(
        catalogItem.discountedPriceFils ?? Math.round(catalogItem.discountedPrice * 100)
      );
      resolvedTitleAr = catalogItem.title.ar;
      resolvedTitleEn = catalogItem.title.en;
      resolvedStock = inMemoryStockOverrides.has(itemId)
        ? inMemoryStockOverrides.get(itemId)!
        : catalogItem.stockRemaining;
      resolvedActive = resolvedStock > 0;
      if (catalogItem.deliveryAvailable === false) {
        resolvedDeliveryAllowed = false;
      }
    }

    if (effectiveFulfillmentType === 'delivery' && !resolvedDeliveryAllowed) {
      return {
        success: false,
        error: `ITEM_PICKUP_ONLY: الصنف (${resolvedTitleAr}) متاح للاستلام من المطعم فقط ولا يدعم التوصيل.`,
      };
    }

    if (!primaryItem && catalogItem) {
      primaryItem = catalogItem;
    }

    if (resolvedStock < requestedQty) {
      return {
        success: false,
        error: `INSUFFICIENT_STOCK: نفد المخزون المطلوب لـ (${resolvedTitleAr}). المتبقي حالياً: ${resolvedStock} وجبات فقط.`,
      };
    }

    if (!resolvedActive) {
      return {
        success: false,
        error: `ITEM_NOT_ACTIVE: العرض (${resolvedTitleAr}) غير متاح حالياً للطلب.`,
      };
    }

    const newStock = resolvedStock - requestedQty;
    const newStatus = newStock === 0 ? 'sold_out' : 'active';
    inMemoryStockOverrides.set(itemId, newStock);
    if (hasFirestoreDoc) {
      firestoreStockUpdates.push({ itemId, newStock, status: newStatus });
    }

    const itemTotalFils = resolvedUnitFils * requestedQty;
    subtotalFils += itemTotalFils;
    totalQuantity += requestedQty;

    orderItemsSnapshot.push({
      itemId,
      titleAr: resolvedTitleAr,
      titleEn: resolvedTitleEn,
      quantity: requestedQty,
      unitPriceFils: resolvedUnitFils,
      totalPriceFils: itemTotalFils,
    });
  }

  // Restaurant-own delivery fee (only if customer chose delivery & merchant offers it)
  if (
    effectiveFulfillmentType === 'delivery' &&
    merchantDeliveryCfg.minDeliveryOrderFils > 0 &&
    subtotalFils < merchantDeliveryCfg.minDeliveryOrderFils
  ) {
    return {
      success: false,
      error: `MIN_DELIVERY_ORDER: الحد الأدنى للتوصيل من هذا المطعم هو ${filsToAed(merchantDeliveryCfg.minDeliveryOrderFils).toFixed(2)} د.إ.`,
    };
  }
  const deliveryFeeFils =
    effectiveFulfillmentType === 'delivery' ? merchantDeliveryCfg.deliveryFeeFils : 0;
  const serviceFeeFils = CUSTOMER_SERVICE_FEE_FILS * Math.max(1, totalQuantity);
  const commissionPercent = getMerchantCommissionPercent(merchantId);
  const subscriptionTierAtOrder = getMerchantSubscriptionTier(merchantId);
  // IMPORTANT: Commission applies strictly on FOOD SUBTOTAL ONLY (never on delivery fee)
  const platformCommissionFils = Math.round((subtotalFils * commissionPercent) / 100);
  const merchantEarningsFils = subtotalFils - platformCommissionFils;

  let pointsDiscountFils = 0;
  let actuallyRedeemedPoints = 0;
  if (pointsToRedeem > 0) {
    const redemption = redeemPointsForOrder({
      customerId,
      orderId,
      pointsToRedeem,
      orderSubtotalFils: subtotalFils,
    });
    if (!redemption.success) {
      return {
        success: false,
        error: `LOYALTY_REDEMPTION_FAILED: ${redemption.error}`,
      };
    }
    pointsDiscountFils = redemption.discountFils;
    actuallyRedeemedPoints = redemption.pointsRedeemed;
  }

  const totalFils = Math.max(0, subtotalFils + serviceFeeFils + deliveryFeeFils - pointsDiscountFils);
  // Consistent 6-digit pickup code across server, customer receipt, and restaurant dashboard
  const orderCode = rawPickupCode;
  const resolvedPaymentStatus =
    effectivePaymentMethod === 'pickup_cash' ? 'pending_cash' : paymentStatus || 'paid';

  // Record in Firestore-backed transaction_ledger (commission on food subtotal only)
  calculateOrderFinancials({
    orderId,
    customerId,
    merchantId,
    merchantName: primaryItem?.merchant?.nameAr || primaryItem?.merchant?.name || merchantId,
    subtotalFils,
    serviceFeeFils,
    deliveryFeeFils,
    pointsDiscountFils,
    commissionRatePercent: commissionPercent,
    paymentMethod: effectivePaymentMethod,
    invoiceNumber,
    orderStatus: 'placed',
  });

  const storedOrder: StoredServerOrder = {
    id: orderId,
    invoiceNumber,
    code: orderCode,
    pickupCode: rawPickupCode,
    pickupCodeHash,
    pickupFailedAttempts: 0,
    pickupConsumed: false,
    customerId,
    customerName,
    customerPhone,
    deliveryAddress,
    merchantId,
    subtotalFils,
    serviceFeeFils,
    deliveryFeeFils,
    pointsDiscountFils,
    pointsRedeemed: actuallyRedeemedPoints,
    totalFils,
    commissionPercentAtOrder: commissionPercent,
    platformCommissionFils,
    merchantEarningsFils,
    ...(subscriptionTierAtOrder ? { subscriptionTierAtOrder } : {}),
    fulfillmentType: effectiveFulfillmentType,
    paymentMethod: effectivePaymentMethod,
    paymentStatus: resolvedPaymentStatus,
    paymentTransactionId: isOnlinePaymentsEnabled() ? paymentTransactionId : undefined,
    paymentGateway:
      effectivePaymentMethod === 'pickup_cash'
        ? effectiveFulfillmentType === 'delivery'
          ? 'Pay Restaurant on Delivery'
          : 'Pay at Restaurant'
        : paymentGateway,
    status: 'placed',
    workflowStatus: 'placed',
    quantity: totalQuantity,
    item: primaryItem || createEmptyFallbackItem(merchantId),
    refundStatus: 'none',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  registerOrderInServerCache(storedOrder);

  try {
    await adminDb.runTransaction(async (transaction: any) => {
      const idempotencyRef = adminDb.collection('idempotency_keys').doc(idempotencyKey);
      const idempotencyDoc = await transaction.get(idempotencyRef);
      if (idempotencyDoc.exists) {
        return;
      }

      for (const update of firestoreStockUpdates) {
        const itemRef = adminDb.collection('surplus_items').doc(update.itemId);
        transaction.update(itemRef, {
          stockRemaining: update.newStock,
          status: update.status,
          updatedAt: nowIso,
        });
      }

      const orderRef = adminDb.collection('orders').doc(orderId);
      transaction.set(orderRef, {
        id: orderId,
        invoiceNumber,
        code: orderCode,
        pickupCode: rawPickupCode,
        customerId,
        customerName,
        customerPhone,
        deliveryAddress,
        merchantId,
        items: orderItemsSnapshot,
        itemSnapshot: primaryItem || createEmptyFallbackItem(merchantId),
        subtotalFils,
        serviceFeeFils,
        deliveryFeeFils,
        commissionPercentAtOrder: commissionPercent,
        platformCommissionFils,
        merchantEarningsFils,
        ...(subscriptionTierAtOrder ? { subscriptionTierAtOrder } : {}),
        pointsRedeemed: actuallyRedeemedPoints,
        pointsDiscountFils,
        platformLoyaltyExpenseFils: pointsDiscountFils,
        totalFils,
        fulfillmentType: effectiveFulfillmentType,
        paymentMethod,
        paymentStatus: resolvedPaymentStatus,
        ...(paymentTransactionId ? { paymentTransactionId } : {}),
        ...(paymentGateway ? { paymentGateway } : {}),
        status: 'placed',
        workflowStatus: 'placed',
        refundStatus: 'none',
        pickupCodeHash,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      const secretRef = adminDb.collection('pickup_secrets').doc(orderId);
      transaction.set(secretRef, {
        orderId,
        pickupCodeHash,
        failedAttempts: 0,
        consumed: false,
        expiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
        createdAt: nowIso,
      });

      transaction.set(idempotencyRef, {
        idempotencyKey,
        customerId,
        payloadHash,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        createdAt: nowIso,
      });
    });
  } catch (err) {
    console.warn('[Order] Local transaction cache used (Firestore Admin offline):', err instanceof Error ? err.message : err);
  }

  const finalResult: CreateOrderResult = {
    success: true,
    orderId,
    invoiceNumber,
    code: orderCode,
    pickupCode: rawPickupCode,
    totalFils,
    serviceFeeFils,
    deliveryFeeFils,
    subtotalFils,
    pointsRedeemed: actuallyRedeemedPoints,
    pointsDiscountFils,
    order: {
      ...toUiOrder(storedOrder),
      serviceFeeFils,
      serviceFeeAed: CUSTOMER_SERVICE_FEE_AED,
    },
  };

  serverIdempotencyCache.set(idempotencyKey, {
    customerId,
    payloadHash,
    result: finalResult,
  });

  return finalResult;
}
