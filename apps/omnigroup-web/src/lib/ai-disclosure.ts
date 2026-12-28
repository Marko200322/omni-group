/**
 * EU AI Act Art. 50(1): users must be told they are interacting with an AI system at the latest at the
 * first interaction. Omi, every avatar agent and the live-call avatar are AI, never a human.
 */
export const AI_DISCLOSURE_TEXT = 'You are talking to an AI assistant, not a human.';

export const AI_BADGE_LABEL = 'AI';

/** Name shown next to AI avatars in transcripts and headings, e.g. "Mila (AI)". */
export function aiAgentLabel(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim() || 'Assistant';
  return /\bAI\b/.test(trimmed) ? trimmed : `${trimmed} (AI)`;
}
