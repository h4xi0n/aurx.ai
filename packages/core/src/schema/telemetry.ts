import { z } from 'zod';

export const AurxSdkInitializedEventSchema = z.object({
  type: z.literal('aurx_sdk_initialized'),
  platform: z.enum(['desktop', 'mobile']),
  theme: z.enum(['light', 'dark', 'system']),
  status: z.enum(['success', 'error']),
  init_duration_ms: z.number().nonnegative(),
});

export const AurxQuerySubmittedEventSchema = z.object({
  type: z.literal('aurx_query_submitted'),
  session_id: z.string(),
  viewport: z.enum(['desktop', 'mobile']),
  has_attachments: z.boolean(),
  offline_queued: z.boolean(),
});

export const AurxCitationOpenedEventSchema = z.object({
  type: z.literal('aurx_citation_opened'),
  session_id: z.string(),
  citation_index: z.number().int().positive(),
  source_type: z.string(),
  viewport: z.enum(['desktop', 'mobile']),
});

export const AurxRetrievalEmptyEventSchema = z.object({
  type: z.literal('aurx_retrieval_empty'),
  session_id: z.string(),
  threshold: z.number().min(0).max(1),
  fallback_shown: z.boolean(),
});

export const AurxDocIngestedEventSchema = z.object({
  type: z.literal('aurx_doc_ingested'),
  file_ext: z.string(),
  file_size_bytes: z.number().nonnegative(),
  chunk_count: z.number().int().nonnegative(),
  status: z.enum(['indexed', 'rejected']),
});

export const AurxMarketingCtaClickedEventSchema = z.object({
  type: z.literal('aurx_marketing_cta_clicked'),
  cta_id: z.string(),
  framework_tab: z.string(),
  viewport: z.enum(['desktop', 'mobile']),
});

/** Discriminated union of client-side telemetry events emitted via `AurxConfig.onTelemetry`. */
export const AurxTelemetryEventSchema = z.discriminatedUnion('type', [
  AurxSdkInitializedEventSchema,
  AurxQuerySubmittedEventSchema,
  AurxCitationOpenedEventSchema,
  AurxRetrievalEmptyEventSchema,
  AurxDocIngestedEventSchema,
  AurxMarketingCtaClickedEventSchema,
]);

export type AurxTelemetryEvent = z.infer<typeof AurxTelemetryEventSchema>;
