import express from 'express';
import { requireAdminAuth, type ResolvedCaller } from './adminAuth.ts';
import {
  ALLOWED_ANALYTICS_EVENTS,
  adjustUserLoyaltyPointsAdmin,
  getCustomerInsightsSummary,
  listRealRegisteredUsers,
  recordAnalyticsEvent,
} from './analyticsService.ts';

const router = express.Router();

/**
 * POST /api/analytics/track
 * Public lightweight event ingestion endpoint.
 * Strictly allowlisted event names, zero PII stored, writes aggregated daily counters only.
 */
router.post('/track', async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const event = typeof body.event === 'string' ? body.event.trim() : '';
    if (!event || !ALLOWED_ANALYTICS_EVENTS.has(event as never)) {
      return res.status(400).json({ success: false, error: 'Unsupported analytics event' });
    }

    await recordAnalyticsEvent({
      event,
      visitorId: typeof body.visitorId === 'string' ? body.visitorId : undefined,
      merchantId: typeof body.merchantId === 'string' ? body.merchantId : undefined,
      merchantName: typeof body.merchantName === 'string' ? body.merchantName : undefined,
      itemId: typeof body.itemId === 'string' ? body.itemId : undefined,
      itemTitle: typeof body.itemTitle === 'string' ? body.itemTitle : undefined,
      searchTerm: typeof body.searchTerm === 'string' ? body.searchTerm : undefined,
      hadResults: typeof body.hadResults === 'boolean' ? body.hadResults : undefined,
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    console.warn('[AnalyticsRoute] track error:', err instanceof Error ? err.message : err);
    return res.status(200).json({ success: false });
  }
});

/**
 * GET /api/analytics/insights?days=1|7|30
 * Admin-only real Customer Insights report.
 */
router.get('/insights', requireAdminAuth, async (req, res) => {
  try {
    const rawDays = Number(req.query.days);
    const days = rawDays === 1 ? 1 : rawDays === 7 ? 7 : 30;
    const insights = await getCustomerInsightsSummary(days);
    return res.json({ success: true, insights });
  } catch (err) {
    console.error('[AnalyticsRoute] insights error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load customer insights' });
  }
});

/**
 * GET /api/analytics/users
 * Admin-only real customers list from Firestore /users + /wallets + /orders count.
 */
router.get('/users', requireAdminAuth, async (_req, res) => {
  try {
    const data = await listRealRegisteredUsers();
    return res.json({ success: true, ...data });
  } catch (err) {
    console.error('[AnalyticsRoute] users error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load users' });
  }
});

/**
 * POST /api/analytics/users/:uid/adjust-points
 * Admin-only Firestore-persisted loyalty points adjustment with audit log.
 */
router.post('/users/:uid/adjust-points', requireAdminAuth, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    const { deltaPoints, reason } = (req.body || {}) as {
      deltaPoints?: number;
      reason?: string;
    };
    const caller = (req as express.Request & { caller?: ResolvedCaller }).caller;
    const result = await adjustUserLoyaltyPointsAdmin({
      uid,
      deltaPoints: Number(deltaPoints),
      reason: typeof reason === 'string' ? reason : 'Admin adjustment',
      adminEmail: caller?.email || 'admin',
    });
    if (!result.success) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err) {
    console.error('[AnalyticsRoute] adjust-points error:', err);
    return res.status(500).json({ success: false, error: 'Failed to adjust loyalty points' });
  }
});

export default router;
