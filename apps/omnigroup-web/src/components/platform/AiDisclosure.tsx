import type { ReactNode } from 'react';
import { Bot } from 'lucide-react';
import { AI_BADGE_LABEL, AI_DISCLOSURE_TEXT } from '@/lib/ai-disclosure';

export function AiBadge({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none tracking-wide text-cyan-100 ${className}`}
      title={AI_DISCLOSURE_TEXT}
      data-ai-disclosure="badge"
    >
      {AI_BADGE_LABEL}
      <span className="sr-only"> — {AI_DISCLOSURE_TEXT}</span>
    </span>
  );
}

export function AiDisclosureNotice({ className = '', children }: { className?: string; children?: ReactNode }) {
  return (
    <p
      role="note"
      data-ai-disclosure="notice"
      className={`flex items-start gap-2 rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-50 ${className}`}
    >
      <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden />
      <span>
        {AI_DISCLOSURE_TEXT}
        {children ? <> {children}</> : null}
      </span>
    </p>
  );
}
