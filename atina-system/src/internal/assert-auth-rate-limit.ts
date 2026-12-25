import { HttpException, HttpStatus } from '@nestjs/common';
import type { Request } from 'express';
import { clientKeyFromQueueSmokeRequest } from './assert-internal-queue-smoke-rate-limit';

const buckets = new Map<string, number[]>();

export function resetAuthRateLimitForTests(): void {
  buckets.clear();
}

function parseMaxPerWindow(): number {
  const raw = process.env.AUTH_RATE_MAX_PER_WINDOW?.trim();
  if (raw === undefined || raw === '') {
    return 20;
  }
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return n;
}

function parseWindowMs(): number {
  const raw = process.env.AUTH_RATE_WINDOW_MS?.trim();
  const n = parseInt(raw ?? '60000', 10);
  if (!Number.isFinite(n) || n < 1000) {
    return 60000;
  }
  return n;
}

/** Rate limit za POST /auth/login i /auth/register po IP-u (ili prvom X-Forwarded-For hopu). */
export function assertAuthRateLimit(req: Request): void {
  const max = parseMaxPerWindow();
  if (max <= 0) {
    return;
  }
  const windowMs = parseWindowMs();
  const clientKey = clientKeyFromQueueSmokeRequest(req);
  const now = Date.now();
  const prev = buckets.get(clientKey) ?? [];
  const pruned = prev.filter((t) => now - t < windowMs);
  if (pruned.length >= max) {
    throw new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS);
  }
  pruned.push(now);
  buckets.set(clientKey, pruned);
}