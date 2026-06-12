import { z } from 'zod';

/**
 * Shared contract between the Python extractor and the NestJS API.
 * Mirrors CLAUDE.md §9. Root is an OBJECT (never a bare array).
 *
 * The extractor returns this after AI structuring. We Zod-validate it here
 * before persisting, and `normalizeExtraction` repairs common LLM deviations
 * (top-level array, singular keys) before validation.
 */

export const QuestionTypeEnum = z.enum([
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'SHORT_ANSWER',
  'PARAGRAPH',
  'NUMERIC',
  'MATCHING',
  'UNKNOWN',
]);
export type QuestionTypeValue = z.infer<typeof QuestionTypeEnum>;

export const OptionSchema = z.object({
  label: z.string().default(''),
  text: z.string().default(''),
});

export const ExtractedQuestionSchema = z.object({
  order: z.number().int().nonnegative(),
  type: QuestionTypeEnum.default('UNKNOWN'),
  text: z.string().default(''),
  passageRef: z.number().int().nullable().optional().default(null),
  options: z.array(OptionSchema).default([]),
  answer: z.string().nullable().optional().default(null),
  figureRefs: z.array(z.number().int()).default([]),
  explanation: z.string().nullable().optional().default(null),
  sourcePage: z.number().int().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
});
export type ExtractedQuestion = z.infer<typeof ExtractedQuestionSchema>;

export const ExtractedPassageSchema = z.object({
  order: z.number().int().nonnegative(),
  text: z.string().default(''),
});

export const AssetKindEnum = z.enum([
  'FIGURE',
  'DIAGRAM',
  'CHART',
  'TABLE_IMAGE',
  'PAGE_SNAPSHOT',
]);

/**
 * A figure the extractor cropped out of the PDF. The PNG bytes travel inline
 * as base64 so the API and extractor don't need a shared filesystem; the API
 * decodes and writes them to its own storage.
 */
export const ExtractedAssetSchema = z.object({
  /** stable index referenced by question.figureRefs */
  ref: z.number().int().nonnegative(),
  kind: AssetKindEnum.default('FIGURE'),
  page: z.number().int().nonnegative(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  /** base64-encoded PNG (no data: prefix) */
  dataBase64: z.string(),
});
export type ExtractedAsset = z.infer<typeof ExtractedAssetSchema>;

export const ExtractionResultSchema = z.object({
  pageCount: z.number().int().nonnegative().default(0),
  passages: z.array(ExtractedPassageSchema).default([]),
  questions: z.array(ExtractedQuestionSchema).default([]),
  assets: z.array(ExtractedAssetSchema).default([]),
});
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

/**
 * Repair common LLM/structure deviations before strict validation:
 *  - top-level array → wrap as { questions }
 *  - singular keys (passage/question/asset) → plural
 */
export function normalizeExtraction(raw: unknown): unknown {
  if (Array.isArray(raw)) {
    return { passages: [], questions: raw, assets: [] };
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    return {
      pageCount: o.pageCount ?? o.page_count ?? 0,
      passages: o.passages ?? o.passage ?? [],
      questions: o.questions ?? o.question ?? [],
      assets: o.assets ?? o.asset ?? [],
    };
  }
  return { passages: [], questions: [], assets: [] };
}

export function parseExtraction(raw: unknown): ExtractionResult {
  return ExtractionResultSchema.parse(normalizeExtraction(raw));
}
