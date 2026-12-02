import express from 'express';
import path from 'path';
import fs from 'fs';
import AdmZip from 'adm-zip';
import authRoutes from './authRoutes.ts';
import orderRoutes from './orderRoutes.ts';
import deliveryRoutes from './deliveryRoutes.ts';
import financeRoutes from './financeRoutes.ts';
import paymentRoutes from './paymentRoutes.ts';
import loyaltyRoutes from './loyaltyRoutes.ts';
import regionRoutes from './regionRoutes.ts';
import categoryRoutes from './categoryRoutes.ts';
import pushRoutes from './pushRoutes.ts';
import analyticsRoutes from './analyticsRoutes.ts';
import { getPilotReadinessReport, PILOT_STORES_RAK } from './pilotConfig.ts';
import {
  globalApiRateLimiter,
  authSensitiveRateLimiter,
  transactionRateLimiter,
} from './rateLimiter.ts';
import { getHealthSnapshot, recordOpsLog, trackApiRequest } from './opsService.ts';
import { sendAdminAlertEmail } from './emailService.ts';
import { requireAdminAuth } from './adminAuth.ts';

function readServerAppVersion(): { version: string; buildId: string } {
  let pkgVersion = '1.5.0';
  try {
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
      if (parsed.version && parsed.version !== '0.0.0') {
        pkgVersion = parsed.version;
      }
    }
  } catch {
    // fallback
  }

  try {
    const distVersionPath = path.resolve(process.cwd(), 'dist', 'version.json');
    if (fs.existsSync(distVersionPath)) {
      const parsed = JSON.parse(fs.readFileSync(distVersionPath, 'utf8')) as {
        version?: string;
        buildId?: string;
      };
      return {
        version: parsed.version || pkgVersion,
        buildId: parsed.buildId || pkgVersion,
      };
    }
  } catch {
    // fallback
  }

  return { version: pkgVersion, buildId: pkgVersion };
}

export interface RequestWithRawBody extends express.Request {
  rawBody?: string;
}

const ALLOWED_STATIC_ORIGINS = new Set<string>([
  'https://flaster.ae',
  'https://www.flaster.ae',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true; // Same-origin / server-to-server / curl
  if (ALLOWED_STATIC_ORIGINS.has(origin)) return true;
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (appUrl && origin === appUrl) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host.endsWith('.flaster.ae') ||
      host.endsWith('.onrender.com') ||
      host.endsWith('.run.app') ||
      host.endsWith('.ai.studio') ||
      host.endsWith('.aistudio.google.com') ||
      host.endsWith('.googleusercontent.com') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function createServer() {
  const app = express();
  // Trust the first reverse proxy hop (Render / Cloud Run) for accurate rate-limit client IP
  app.set('trust proxy', 1);

  // Capture raw request payload bytes for cryptographic HMAC webhook signature verification
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf.toString('utf8');
      },
    })
  );

  // Security headers + strict origin-checked CORS
  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else if (origin && !isOriginAllowed(origin)) {
      if (req.method === 'OPTIONS') {
        return res.status(403).json({ success: false, error: 'CORS origin not allowed' });
      }
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-portal-token, x-customer-id'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // Public lightweight health check for Render & UptimeRobot monitoring
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(getHealthSnapshot());
  });

  // Public non-cached build version endpoint for reliable PWA update checks
  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    const info = readServerAppVersion();
    res.status(200).json({
      success: true,
      version: info.version,
      buildId: info.buildId,
    });
  });

  // Active API route groups that should alert admins if they ever return HTTP 500
  const ALERTABLE_API_PREFIXES = [
    '/api/orders',
    '/api/auth',
    '/api/push',
    '/api/finance',
    '/api/loyalty',
    '/api/regions',
    '/api/categories',
    '/api/pilot',
    '/api/analytics',
  ];

  // Normalize dynamic IDs in API paths so duplicate errors on the same route group together
  function normalizeAlertRoute(rawUrl: string): string {
    const cleanPath = rawUrl.split('?')[0].slice(0, 140);
    return cleanPath
      .replace(/\/api\/orders\/[^/]+/i, '/api/orders/:orderId')
      .replace(/\/api\/finance\/merchants\/[^/]+/i, '/api/finance/merchants/:merchantId')
      .replace(/\/api\/auth\/merchants\/[^/]+/i, '/api/auth/merchants/:merchantId')
      .replace(/\/api\/push\/[^/]+/i, (m) =>
        /^\/api\/push\/(vapid-public-key|subscribe|unsubscribe|status|test|logs|email-settings)$/i.test(m)
          ? m
          : '/api/push/:id'
      );
  }

  function isAlertableActiveApiRoute(rawUrl: string): boolean {
    const cleanPath = rawUrl.split('?')[0].toLowerCase();
    // Never alert on intentionally disabled payment/delivery routes
    if (
      cleanPath.startsWith('/api/delivery') ||
      cleanPath.startsWith('/api/payments') ||
      cleanPath.startsWith('/api/ziina') ||
      cleanPath.endsWith('/delivery-status')
    ) {
      return false;
    }
    return ALERTABLE_API_PREFIXES.some(
      (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
    );
  }

  // Lightweight API request telemetry & error/security observer (no PII or secrets logged)
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    trackApiRequest();
    res.on('finish', () => {
      if (res.statusCode >= 500) {
        recordOpsLog({
          level: 'error',
          category: 'system',
          message: `Server error ${res.statusCode}`,
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
        });
        // Send admin alert emails ONLY for genuine HTTP 500 errors on active working routes
        if (res.statusCode === 500 && isAlertableActiveApiRoute(req.originalUrl)) {
          const normalizedRoute = normalizeAlertRoute(req.originalUrl);
          const timestampIso = new Date().toISOString();
          void sendAdminAlertEmail(
            `500:${req.method}:${normalizedRoute}`,
            `Server Error (HTTP 500) on ${req.method} ${normalizedRoute}`,
            `An unexpected HTTP 500 error occurred while handling ${req.method} ${normalizedRoute}. Please check Render server logs if this repeats.`,
            {
              method: req.method,
              route: normalizedRoute,
              statusCode: res.statusCode,
              timestamp: timestampIso,
            }
          );
        }
      } else if (res.statusCode === 401 || res.statusCode === 403) {
        recordOpsLog({
          level: 'warn',
          category: 'auth',
          message: `Access rejected (${res.statusCode})`,
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
        });
      }
    });
    next();
  });

  // Tiered API Rate Limiting (08: سقف للطلبات)
  app.use('/api', globalApiRateLimiter);
  app.use('/api/auth/merchant-login', authSensitiveRateLimiter);
  app.use('/api/auth/email-verify', authSensitiveRateLimiter);
  app.use('/api/orders/create', transactionRateLimiter);
  app.use('/api/payments/create-intent', transactionRateLimiter);

  // Mount Web Push (PWA) Notification routes for Restaurants
  app.use('/api/push', pushRoutes);

  // Mount Auth verification and security routes
  app.use('/api/auth', authRoutes);

  // Mount Order lifecycle and pickup verification routes
  app.use('/api/orders', orderRoutes);

  // Mount Direct Restaurant Self-Delivery routes
  app.use('/api/delivery', deliveryRoutes);

  // Mount Financial Accounting & Commission routes
  app.use('/api/finance', financeRoutes);

  // Mount Payment Gateway & Idempotency routes
  app.use('/api/payments', paymentRoutes);

  // Direct alias for Ziina Webhook (https://flaster.ae/api/ziina/webhook) as instructed by Ziina support
  app.post('/api/ziina/webhook', (req, res, next) => {
    req.url = '/ziina-webhook';
    paymentRoutes(req, res, next);
  });

  // Mount Updated Unified Loyalty Points System
  app.use('/api/loyalty', loyaltyRoutes);

  // Mount Dynamic Locations & Regions
  app.use('/api/regions', regionRoutes);

  // Mount Dynamic Core Application Categories
  app.use('/api/categories', categoryRoutes);

  // Mount Aggregated Customer Insights & Admin Users routes
  app.use('/api/analytics', analyticsRoutes);

  // Mount Pilot Launch & Readiness routes (Admin-only)
  app.get('/api/pilot/readiness', requireAdminAuth, (_req, res) => {
    res.json({ success: true, report: getPilotReadinessReport() });
  });

  app.get('/api/pilot/stores', requireAdminAuth, (_req, res) => {
    res.json({ success: true, stores: PILOT_STORES_RAK });
  });

  // Explicit XML sitemap route for SEO / Search Console
  app.get('/sitemap.xml', (_req, res) => {
    const sitemapPath = path.resolve(process.cwd(), 'public', 'sitemap.xml');
    if (fs.existsSync(sitemapPath)) {
      res.setHeader('Content-Type', 'application/xml');
      return res.sendFile(sitemapPath);
    }
    const distSitemap = path.resolve(process.cwd(), 'dist', 'sitemap.xml');
    if (fs.existsSync(distSitemap)) {
      res.setHeader('Content-Type', 'application/xml');
      return res.sendFile(distSitemap);
    }
    res.status(404).send('Sitemap not found');
  });

  // Explicit robots.txt route
  app.get('/robots.txt', (_req, res) => {
    res.type('text/plain');
    res.send(`User-agent: *\nAllow: /\nSitemap: https://flaster.ae/sitemap.xml\n`);
  });

  // Explicit Google Search Console verification HTML route
  app.get('/google58d11c75599fce9c.html', (_req, res) => {
    const vPath = path.resolve(process.cwd(), 'public', 'google58d11c75599fce9c.html');
    if (fs.existsSync(vPath)) {
      res.setHeader('Content-Type', 'text/html');
      return res.sendFile(vPath);
    }
    const distVPath = path.resolve(process.cwd(), 'dist', 'google58d11c75599fce9c.html');
    if (fs.existsSync(distVPath)) {
      res.setHeader('Content-Type', 'text/html');
      return res.sendFile(distVPath);
    }
    res.status(404).send('Verification file not found');
  });

  return app;
}
