export type TelegramInboundMessage = {
  chatId: string;
  text: string;
};

/** Extract a plain text message from a Telegram Bot API webhook update. */
export function parseTelegramInboundMessage(update: unknown): TelegramInboundMessage | null {
  if (!update || typeof update !== 'object') return null;
  const root = update as Record<string, unknown>;
  const message =
    (root.message && typeof root.message === 'object' ? root.message : null) ??
    (root.edited_message && typeof root.edited_message === 'object' ? root.edited_message : null);
  if (!message) return null;
  const msg = message as Record<string, unknown>;
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (!text) return null;
  const chat = msg.chat && typeof msg.chat === 'object' ? (msg.chat as Record<string, unknown>) : null;
  if (!chat || chat.id === undefined || chat.id === null) return null;
  const chatId = String(chat.id).trim();
  if (!chatId) return null;
  return { chatId, text };
}