import {
  AVATAR_DURATION_LIMIT_MESSAGE,
  AVATAR_WEEKLY_LIMIT_MESSAGE,
  MEETING_WEEKLY_LIMIT_MESSAGE,
  assertWeeklyQuota,
  avatarCallExpired,
  clampMinutes,
  isPublicQuotaMessage,
  normalizeWeeklyCap,
  weeklyQuotaSince,
} from '../../modules/video-meetings/lib/meeting-quota';
import { ValidationError } from '../../utils/errors';

describe('meeting quota', () => {
  it('keeps a one-week window and a floor of one free call', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    expect(weeklyQuotaSince(now).toISOString()).toBe('2026-12-08T12:00:00.000Z');
    expect(normalizeWeeklyCap(0)).toBe(1);
    expect(normalizeWeeklyCap(2.8)).toBe(2);
  });

  it('rejects another booking once the weekly cap is used', () => {
    expect(() => assertWeeklyQuota(0, 1, MEETING_WEEKLY_LIMIT_MESSAGE)).not.toThrow();
    expect(() => assertWeeklyQuota(1, 1, MEETING_WEEKLY_LIMIT_MESSAGE)).toThrow(ValidationError);
    expect(() => assertWeeklyQuota(1, 1, MEETING_WEEKLY_LIMIT_MESSAGE)).toThrow(MEETING_WEEKLY_LIMIT_MESSAGE);
  });

  it('caps a free call at the configured minutes', () => {
    expect(clampMinutes(180, 30, 30)).toBe(30);
    expect(clampMinutes(undefined, 30, 30)).toBe(30);
    expect(clampMinutes(15, 30, 30)).toBe(15);
  });

  it('ends an avatar call when the paid minutes are used up', () => {
    const now = new Date('2026-12-15T12:30:00.000Z');
    expect(avatarCallExpired('2026-12-15T12:00:00.000Z', 30, now)).toBe(true);
    expect(avatarCallExpired('2026-12-15T12:10:00.000Z', 30, now)).toBe(false);
    expect(isPublicQuotaMessage(AVATAR_WEEKLY_LIMIT_MESSAGE)).toBe(true);
    expect(isPublicQuotaMessage(AVATAR_DURATION_LIMIT_MESSAGE)).toBe(true);
    expect(isPublicQuotaMessage('Zoom is not configured')).toBe(false);
  });
});
