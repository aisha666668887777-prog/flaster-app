import { getEmailServiceStatus } from './emailService.ts';
import { getWebPushConfigStatus } from './pushNotificationService.ts';

export type OpsLogLevel = 'info' | 'warn' | 'error';
export type OpsLogCategory = 'auth' | 'rate_limit' | 'order' | 'payment' | 'email' | 'system';

export interface OpsLogEntry {
  id: string;
  timestamp: string;
  level: OpsLogLevel;
  category: OpsLogCategory;
  message: string;
  method?: string;
  path?: string;
  statusCode?: number;
}

const MAX_LOG_ENTRIES = 150;
const serverStartedAt = Date.now();
const opsLogs: OpsLogEntry[] = [];

const counters = {
  totalApiRequests: 0,
  rateLimitedRequests: 0,
  authFailures: 0,
  serverErrors: 0,
};

function sanitizePath(rawPath?: string): string | undefined {
  if (!rawPath) return undefined;
  return rawPath.split('?')[0].slice(0, 140);
}

export function recordOpsLog(entry: Omit<OpsLogEntry, 'id' | 'timestamp'>): void {
  const safeEntry: OpsLogEntry = {
    id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    level: entry.level,
    category: entry.category,
    message: String(entry.message || '').slice(0, 240),
    method: entry.method ? String(entry.method).slice(0, 12) : undefined,
    path: sanitizePath(entry.path),
    statusCode: typeof entry.statusCode === 'number' ? entry.statusCode : undefined,
  };

  opsLogs.unshift(safeEntry);
  if (opsLogs.length > MAX_LOG_ENTRIES) {
    opsLogs.length = MAX_LOG_ENTRIES;
  }

  if (safeEntry.category === 'rate_limit') counters.rateLimitedRequests += 1;
  if (safeEntry.statusCode === 401 || safeEntry.statusCode === 403) counters.authFailures += 1;
  if (safeEntry.statusCode && safeEntry.statusCode >= 500) counters.serverErrors += 1;

  const prefix = `[OPS:${safeEntry.category.toUpperCase()}]`;
  if (safeEntry.level === 'error') {
    console.error(prefix, safeEntry.message, safeEntry.path || '');
  } else if (safeEntry.level === 'warn') {
    console.warn(prefix, safeEntry.message, safeEntry.path || '');
  }
}

export function trackApiRequest(): void {
  counters.totalApiRequests += 1;
}

export function getHealthSnapshot() {
  return {
    status: 'ok' as const,
    uptimeSec: Math.floor((Date.now() - serverStartedAt) / 1000),
    timestamp: new Date().toISOString(),
  };
}

export function getOpsDashboardData() {
  const emailStatus = getEmailServiceStatus();
  const webPushConfig = getWebPushConfigStatus();
  const rawPortalSecret = (process.env.PORTAL_SESSION_SECRET || '').trim();
  const portalSecretConfigured = rawPortalSecret.length >= 16;
  return {
    uptimeSec: Math.floor((Date.now() - serverStartedAt) / 1000),
    counters: { ...counters },
    logs: opsLogs.slice(0, 60),
    services: {
      emailConfigured: emailStatus.configured,
      emailProvider: emailStatus.provider,
      adminAlertEmailConfigured: emailStatus.hasAdminAlertEmail,
      webPushConfigured: webPushConfig.configured,
      portalSecretConfigured,
      portalSecretWarning: portalSecretConfigured
        ? null
        : 'PORTAL_SESSION_SECRET is missing (or shorter than 16 chars). Set a strong random secret in Render Environment Variables so sessions persist securely across restarts.',
      pickupPepperConfigured: Boolean((process.env.PICKUP_SECRET_PEPPER || '').trim()),
      appUrlConfigured: Boolean((process.env.APP_URL || '').trim()),
    },
  };
}
