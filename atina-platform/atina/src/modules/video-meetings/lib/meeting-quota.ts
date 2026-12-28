import { ValidationError } from '../../../utils/errors';

/** Rolling window so one account cannot book again until a week after the last free call. */
export const WEEKLY_QUOTA_MS = 7 * 24 * 60 * 60 * 1000;

export const MEETING_WEEKLY_LIMIT_MESSAGE =
  'This week\'s free call is already booked. One account cannot take another slot until seven days after it, so there is room for everyone.';

export const AVATAR_WEEKLY_LIMIT_MESSAGE =
  'This week\'s live avatar conversation is already used. Avatar time is paid on our side, so the next one opens seven days after this one.';

export const AVATAR_DURATION_LIMIT_MESSAGE = 'This avatar call has reached its time limit.';

const PUBLIC_QUOTA_MESSAGES = new Set([
  MEETING_WEEKLY_LIMIT_MESSAGE,
  AVATAR_WEEKLY_LIMIT_MESSAGE,
  AVATAR_DURATION_LIMIT_MESSAGE,
]);

export function weeklyQuotaSince(now = new Date()): Date {
  return new Date(now.getTime() - WEEKLY_QUOTA_MS);
}

/** A missing or zero cap still leaves one free call. The limit exists so a week cannot be unlimited. */
export function normalizeWeeklyCap(cap: number): number {
  if (!Number.isFinite(cap) || cap < 1) return 1;
  return Math.floor(cap);
}

export function assertWeeklyQuota(used: number, cap: number, message: string): void {
  if (used >= normalizeWeeklyCap(cap)) {
    throw new ValidationError(message, { quota: 'weekly' });
  }
}

export function clampMinutes(requested: number | undefined, fallback: number, max: number): number {
  const ceiling = Math.max(1, Math.floor(Number.isFinite(max) ? max : 30));
  const base = Number.isFinite(fallback) ? Math.floor(fallback) : ceiling;
  const raw = requested == null || !Number.isFinite(requested) ? base : Math.floor(requested);
  return Math.min(Math.max(1, raw), ceiling);
}

export function avatarCallExpired(
  startedAt: Date | string | null | undefined,
  maxMinutes: number,
  now = new Date(),
): boolean {
  if (!startedAt || !Number.isFinite(maxMinutes) || maxMinutes <= 0) return false;
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) return false;
  return now.getTime() - start >= maxMinutes * 60 * 1000;
}

export function isPublicQuotaMessage(message: string | null | undefined): boolean {
  return typeof message === 'string' && PUBLIC_QUOTA_MESSAGES.has(message);
}
