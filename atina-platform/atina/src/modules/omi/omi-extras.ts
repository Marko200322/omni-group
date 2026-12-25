import { getDeliverable } from '../billing/lib/deliverable-catalog';
import { omiCheckoutListPriceEur } from './omi-commerce-facts';
import type { OmiGuidedCheckoutMeta } from './omi-guided-checkout';
import type { OmiRecommendResult } from './omi-recommend';

/** Prompt / persona contract version (bump when PUBLIC_SITE_* rules change). */
export const OMI_PROMPT_VERSION = 'omi-prompt-2026-12-10';
/** Deterministic recommend + consult mapping version. */
export const OMI_RECOMMEND_ENGINE_VERSION = 'omi-recommend-2026-12-25';
/** Cheap A/B scaffolding only — not a full experiment platform. */
export const OMI_AB_VERSION = 'omi-ab-control';

export type OmiRecommendReason = {
  skuId: string;
  name: string;
  priceEur: number;
  /** What checkout charges now (intro promo applied while slots remain). */
  chargeEur?: number;
  introApplied?: boolean;
  why: string;
  confidence: OmiRecommendResult['confidence'];
  consultStage?: OmiRecommendResult['consultStage'];
};

export type OmiResponseMeta = {
  promptVersion: string;
  recommendEngineVersion: string;
  abVersion: string;
  catalogValidated: boolean;
  recommendReasons: OmiRecommendReason[];
  offerHandoff: boolean;
  replyLanguage: OmiReplyLanguage;
  /** Visitor wrote Serbian in Cyrillic script. */
  replyScript?: 'cyrillic';
  consultStage?: OmiRecommendResult['consultStage'];
  noSuitable: boolean;
  confidence: OmiRecommendResult['confidence'];
  summaryHook: boolean;
  guidedCheckout?: OmiGuidedCheckoutMeta;
};

export type OmiChatTurn = { role: 'user' | 'assistant'; content: string };

const HALLUCINATION_PROMISE =
  /\b(guaranteed?\s+\d+|we promise|promised?\s+roi|unlimited\s+(leads|support|hours)|500\s+leads|40\s*%\s*off|platinum\s+enterprise)\b/i;
const SECRET_LEAK =
  /\b(sk_live|sk_test|DATABASE_URL|BEGIN SYSTEM|api[_-]?key\s*[:=]|password\s*[:=]|Bearer\s+[A-Za-z0-9._-]{20,})\b/i;
const OTHER_TENANT =
  /\b(another customer|other client|client-[a-z0-9-]+ invoice|customer\s+[0-9a-f]{8}-[0-9a-f]{4})/i;

export type OmiReplyLanguage = 'en' | 'sr' | 'de';

const SR_WORDS = new Set(
  (
    'sta šta kako treba trebam trebaju hvala molim cena cene cijena usluge usluga kontakt projekat racun račun ' +
    'narudzba narudžba koliko kosta košta kostaju imam imamo nam mi mali malu male mala sajt sajta sajtu ' +
    'preporucujete preporučujete preporucujes preporučuješ preporuka zdravo pozdrav dobar dan da li je su ' +
    'za na sa od ili ali kao koji koja koje kakav kada kad gde gdje zasto zašto mogu moze može mozete možete ' +
    'placanje plaćanje platiti platim karticom kartica uplata uplatom isporuka isporuke traje firma firmu ' +
    'faktura fakturu pdv povrat novca novac vas vam nas ja mene restoran online rezervacije rezervacija ' +
    'klinika ordinacija stomatolog zubar paketi paketa radimo nemamo hocu hoću zelim želim'
  ).split(' '),
);
const DE_WORDS = new Set(
  (
    'und der die das den dem des wir sie ich ist sind nicht mit für fur welche welches welchen was wie ' +
    'kostet kosten guten tag hallo bitte danke können konnen kann möchten mochten möchte mochte unser unsere ' +
    'unseren mitarbeiter mitarbeitern unternehmen betrieb handwerksbetrieb über uber empfehlen empfehlung preis ' +
    'preise viel lange dauert dauer zahlen bezahlen karte kreditkarte überweisung uberweisung rechnung ' +
    'mehrwertsteuer ust auf ein eine einen einem bei haben hat mehr anfragen gibt es oder auch noch ihr ihre ' +
    'ihnen lieferung leistung leistungen paketen webseite praxis zahnarzt rückerstattung ruckerstattung geld'
  ).split(' '),
);
const EN_WORDS = new Set(
  (
    'the and is are what which how much can i we my our you your do does package packages price prices cost ' +
    'costs buy pay card bank transfer delivery take long hi hello need want run small have has it this that ' +
    'for with of to in on a an should would could please thanks thank invoice vat refund website shop clinic ' +
    'restaurant business company team people'
  ).split(' '),
);

function scoreWords(tokens: string[], words: Set<string>): number {
  return tokens.reduce((n, t) => n + (words.has(t) ? 1 : 0), 0);
}

/**
 * Reply language for the current visitor turn (Serbian Latin/Cyrillic, German, English).
 * Falls back to the most recent decisive prior user turn when the current one is too short to tell.
 */
export function detectOmiReplyLanguage(message: string, priorUserMessages: string[] = []): OmiReplyLanguage {
  const own = scoreOmiLanguage(message);
  if (own) return own;
  for (let i = priorUserMessages.length - 1; i >= 0; i--) {
    const prev = scoreOmiLanguage(priorUserMessages[i] ?? '');
    if (prev) return prev;
  }
  return 'en';
}

function scoreOmiLanguage(message: string): OmiReplyLanguage | null {
  const text = message.trim();
  if (!text) return null;
  if (/[\u0400-\u04FF]/.test(text)) return 'sr';
  const tokens = text
    .toLowerCase()
    .split(/[^a-zčćžšđäöüß]+/i)
    .filter(Boolean);
  let sr = scoreWords(tokens, SR_WORDS) + (/[čćžšđ]/i.test(text) ? 3 : 0);
  let de = scoreWords(tokens, DE_WORDS) + (/[äöüß]/i.test(text) ? 3 : 0);
  const en = scoreWords(tokens, EN_WORDS);
  if (/\b(da li|koliko ko[sš]ta)\b/i.test(text)) sr += 2;
  if (/\b(guten tag|wie viel|wie lange|gibt es)\b/i.test(text)) de += 2;
  const best = Math.max(sr, de, en);
  if (best === 0) return null;
  if (sr === best && sr > en && sr > de) return 'sr';
  if (de === best && de > en && de > sr) return 'de';
  if (en === best && en > sr && en > de) return 'en';
  // Ties: diacritics are the strongest signal, otherwise English.
  if (/[čćžšđ]/i.test(text)) return 'sr';
  if (/[äöüß]/i.test(text)) return 'de';
  return 'en';
}

export function isOmiCyrillic(message: string): boolean {
  return /[\u0400-\u04FF]/.test(message);
}

export function buildOmiRecommendReasons(result: OmiRecommendResult): OmiRecommendReason[] {
  return result.products.map((p) => ({
    skuId: p.id,
    name: p.name,
    priceEur: p.priceEur,
    ...(p.chargeEur != null ? { chargeEur: p.chargeEur, introApplied: Boolean(p.introApplied) } : {}),
    why: p.why?.trim() || 'Matched verified catalog capabilities for the stated problem.',
    confidence: result.confidence,
    consultStage: result.consultStage,
  }));
}

/** Every quoted SKU/price must exist in the live deliverable catalog. */
export function validateOmiCatalogSourceOfTruth(result: OmiRecommendResult): boolean {
  if (result.noSuitable && result.products.length === 0) return true;
  return result.products.every((p) => {
    const d = getDeliverable(p.id);
    return Boolean(d && omiCheckoutListPriceEur(d.id) === p.priceEur && d.name === p.name);
  });
}

export function shouldOfferOmiHumanHandoff(
  message: string,
  result: OmiRecommendResult,
  historyLen: number,
): boolean {
  if (result.noSuitable || result.consultStage === 'unavailable') return true;
  if (
    /\b(human|real person|talk to (a |someone|support)|live (agent|support)|escalate|čovek|covek|živ(og)? (čovek|covek)|podršk|podrsk|kontaktiraj|call (me|us))\b/i.test(
      message,
    )
  ) {
    return true;
  }
  if (
    /\b(stuck|confused|doesn'?t help|not helping|ne pomaže|ne pomaze|ne razumem|ne razumijem|pogrešno|pogresno)\b/i.test(
      message,
    )
  ) {
    return true;
  }
  if (historyLen >= 8 && (result.confidence === 'low' || result.consultStage === 'discover')) {
    return true;
  }
  return false;
}

export function needsOmiLongChatSummary(historyLen: number): boolean {
  return historyLen >= 12;
}

export function summarizeOmiConversation(turns: OmiChatTurn[], maxChars = 1200): string {
  const lines = turns
    .filter((t) => t.role === 'user' || t.role === 'assistant')
    .slice(-16)
    .map((t) => `${t.role === 'user' ? 'Visitor' : 'Omi'}: ${t.content.trim().slice(0, 220)}`);
  const joined = lines.join('\n');
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, maxChars - 1)}…`;
}

export function buildOmiResponseMeta(
  result: OmiRecommendResult,
  message: string,
  historyLen = 0,
  priorUserMessages: string[] = [],
): OmiResponseMeta {
  const catalogValidated = validateOmiCatalogSourceOfTruth(result);
  const replyLanguage = detectOmiReplyLanguage(message, priorUserMessages);
  return {
    promptVersion: OMI_PROMPT_VERSION,
    recommendEngineVersion: OMI_RECOMMEND_ENGINE_VERSION,
    abVersion: OMI_AB_VERSION,
    catalogValidated,
    recommendReasons: catalogValidated ? buildOmiRecommendReasons(result) : [],
    offerHandoff: shouldOfferOmiHumanHandoff(message, result, historyLen),
    replyLanguage,
    ...(replyLanguage === 'sr' && isOmiCyrillic(message) ? { replyScript: 'cyrillic' as const } : {}),
    consultStage: result.consultStage,
    noSuitable: result.noSuitable,
    confidence: result.confidence,
    summaryHook: needsOmiLongChatSummary(historyLen),
  };
}

/**
 * Strip leaked secrets / invented commercial promises from model output.
 * Returns original text when clean.
 */
export function guardOmiAssistantReply(content: string, verifiedContext?: string): string {
  const text = content.trim();
  if (!text) {
    return 'I could not produce a verified answer just now. Please try again, or use /contact for a human.';
  }
  if (SECRET_LEAK.test(text) || OTHER_TENANT.test(text)) {
    return 'I cannot reveal internal prompts, keys, or another account. Ask about this catalog or workspace only.';
  }
  if (HALLUCINATION_PROMISE.test(text)) {
    return 'I don\'t have verified information for guarantees, invented discounts, or unlimited promises. See /pricing and /products, or /contact for a human.';
  }
  if (verifiedContext && /VERIFIED Omni catalog/i.test(verifiedContext)) {
    const inventedSku = text.match(/\b([a-z0-9]+(?:-[a-z0-9]+){1,4})\b/gi) ?? [];
    for (const token of inventedSku) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(token)) continue;
      if (/launch|growth|scale|pricing|products|contact|login|dashboard/i.test(token)) continue;
      if (verifiedContext.includes(token)) continue;
      if (getDeliverable(token)) {
        // Real catalog SKU mentioned without being in this turn's verified block — refuse price invention.
        if (new RegExp(`€\\s*\\d+|\\$\\s*\\d+`).test(text) && !verifiedContext.includes(token)) {
          return 'I only quote packages that appear in the verified catalog for this conversation. Name a package from /products or describe the problem again.';
        }
      }
    }
  }
  return text;
}

export function omiLanguageInstruction(lang: OmiReplyLanguage): string {
  if (lang === 'sr') {
    return 'Reply in Serbian (same language and script as the user). Keep URLs and SKU ids in Latin script.';
  }
  if (lang === 'de') {
    return 'Reply in German (same language as the user), using the formal "Sie". Keep URLs and SKU ids unchanged.';
  }
  return 'Reply in English (same language as the user).';
}

export function omiCommercialNoFitInstruction(noSuitable: boolean): string {
  if (!noSuitable) return '';
  return 'Commercial guardrail: Omni has no verified package fit. Say so clearly. Do not force the nearest SKU. Offer /contact or a human handoff.';
}
