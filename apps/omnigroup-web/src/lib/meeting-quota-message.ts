/** Keep in sync with atina meeting-quota.ts. These sentences are safe to show in the browser. */
const PUBLIC_QUOTA_MESSAGES = new Set([
  'This week\'s free call is already booked. One account cannot take another slot until seven days after it, so there is room for everyone.',
  'This week\'s live avatar conversation is already used. Avatar time is paid on our side, so the next one opens seven days after this one.',
  'This avatar call has reached its time limit.',
]);

export function publicQuotaDetail(message?: string | null): string | null {
  if (!message || !PUBLIC_QUOTA_MESSAGES.has(message)) return null;
  return message;
}
