import { z } from 'zod';

const MAX_ISSUES = 50;
const MAX_TEXT_LENGTH = 4_000;

const boundedText = z.string().trim().min(1).max(MAX_TEXT_LENGTH);

export const findingSchema = z.object({
  type: z.enum(['security', 'bug', 'performance', 'quality', 'test', 'suggestion']).optional(),
  severity: z.enum(['critical', 'warning', 'suggestion']),
  file: z.string().trim().min(1).max(1_024),
  line: z.number().int().positive().max(1_000_000).nullable().optional(),
  title: boundedText.max(300),
  description: boundedText,
  fix: boundedText,
}).strict();

export const findingsSchema = z.array(findingSchema).max(MAX_ISSUES);

const scoreValue = z.number().finite().min(0).max(100);

export const reviewSchema = z.object({
  summary: boundedText,
  score: z.object({
    overall: scoreValue,
    security: scoreValue,
    performance: scoreValue,
    quality: scoreValue,
    tests: scoreValue.nullable(),
  }).strict(),
  issues: findingsSchema,
  positives: z.array(z.string().trim().min(1).max(1_000)).max(20),
}).strict();

export function validateReview(review) {
  return reviewSchema.parse(review);
}

export function validateFindings(findings) {
  return findingsSchema.parse(findings);
}

export { MAX_ISSUES };
