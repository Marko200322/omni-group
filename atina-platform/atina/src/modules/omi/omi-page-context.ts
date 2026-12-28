import { getDeliverable } from '../billing/lib/deliverable-catalog';
import { resolveIndustryCategory } from './omi-clusters';
import {
  buildOmiResponseMeta,
  omiCommercialNoFitInstruction,
  omiLanguageInstructionForTurn,
  type OmiResponseMeta,
} from './omi-extras';
import type { OmiCommerceFacts } from './omi-commerce-facts';
import { formatOmiVerifiedBlock, recommendOmiProducts, type OmiRecommendResult } from './omi-recommend';
import { omiToLatin } from './omi-script';

export type OmiPageContext = {
  path?: string;
  productId?: string;
  industryCategory?: string;
};

export type OmiConsultPacket = {
  context: string;
  result: OmiRecommendResult;
  meta: OmiResponseMeta;
};

const SAFE_PATH = /^\/[A-Za-z0-9/_-]{0,120}$/;

/** Portal/public page context — never accepts customerId, tenantId, or forged secrets. */
export function sanitizeOmiPageContext(raw: unknown): OmiPageContext {
  if (!raw || typeof raw !== 'object') return {};
  const o = raw as Record<string, unknown>;
  // Explicitly ignore isolation-sensitive keys even if present.
  void o.customerId;
  void o.tenantId;
  void o.orgId;
  void o.userId;
  const path = typeof o.path === 'string' && SAFE_PATH.test(o.path) ? o.path : undefined;
  const productId =
    typeof o.productId === 'string' && getDeliverable(o.productId) ? o.productId.trim() : undefined;
  const industryRaw =
    typeof o.industryCategory === 'string' && /^[a-z0-9_-]{1,40}$/i.test(o.industryCategory)
      ? o.industryCategory
      : undefined;
  const industryCategory = industryRaw ? resolveIndustryCategory(industryRaw) : undefined;
  return { path, productId, industryCategory };
}

export function buildOmiConsultPacket(
  message: string,
  page?: OmiPageContext,
  priorUserMessages: string[] = [],
  historyLen = 0,
  commerce?: OmiCommerceFacts | null,
): OmiConsultPacket {
  const prior = priorUserMessages
    .map((row) => row.trim())
    .filter(Boolean)
    .slice(-8);
  // Keyword engines are Latin-only; Cyrillic Serbian is transliterated for matching, replies keep the visitor's script.
  let result = recommendOmiProducts({
    message: omiToLatin(message),
    priorUserMessages: prior.map(omiToLatin),
    productId: page?.productId,
    industryCategory: page?.industryCategory,
    pagePath: page?.path,
    commerce,
  });
  let meta = buildOmiResponseMeta(result, message, historyLen, prior);
  if (!meta.catalogValidated) {
    result = {
      ...result,
      products: [],
      noSuitable: true,
      confidence: 'low',
      consultStage: 'unavailable',
    };
    meta = buildOmiResponseMeta(result, message, historyLen, prior);
  }
  const pageLine = page?.path ? `Current public page: ${page.path}.` : '';
  const context = [
    pageLine,
    formatOmiVerifiedBlock(result, {
      message,
      lang: meta.replyLanguage,
      cyrillic: meta.replyScript === 'cyrillic',
      commerce,
    }),
    omiLanguageInstructionForTurn(meta.replyLanguage, message, prior),
    omiCommercialNoFitInstruction(result.noSuitable),
  ]
    .filter(Boolean)
    .join('\n');
  return { context, result, meta };
}

export function buildOmiVerifiedContext(
  message: string,
  page?: OmiPageContext,
  priorUserMessages: string[] = [],
  commerce?: OmiCommerceFacts | null,
): string {
  return buildOmiConsultPacket(message, page, priorUserMessages, 0, commerce).context;
}
