import { z } from 'zod';
import { DocumentVisibilitySchema, UserRoleSchema } from './entities.js';
import type { AurxTelemetryEvent } from './telemetry.js';

/** Supported LLM inference provider identifiers for AURX.AI client and server configs. */
export const ModelProviderSchema = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'ollama',
  'nvidia-nim',
  'mock',
]);
export type ModelProvider = z.infer<typeof ModelProviderSchema>;

export const ThemeModeSchema = z.enum(['light', 'dark', 'system']);
export type ThemeMode = z.infer<typeof ThemeModeSchema>;

export const DomainPresetSchema = z.enum(['general', 'healthcare', 'engineering']);
export type DomainPreset = z.infer<typeof DomainPresetSchema>;

export const KnowledgeSourceSchema = z.object({
  id: z.string().min(1, 'knowledgeSource id must not be empty'),
  title: z.string().min(1, 'knowledgeSource title must not be empty'),
  type: z.enum(['document', 'url', 'inline']),
  content: z.string().optional(),
  visibility: DocumentVisibilitySchema.optional(),
  allowedRoles: z.array(UserRoleSchema).optional(),
});
export type KnowledgeSource = z.infer<typeof KnowledgeSourceSchema>;

/** Strict Zod schema for validating {@link AurxConfig} passed to `<AurxChat />` and `Aurx.init()`. */
export const AurxConfigSchema = z
  .object({
    agentName: z.string().min(1, 'agentName must be a non-empty string'),
    apiBaseUrl: z.string().min(1).optional(),
    modelProvider: ModelProviderSchema,
    knowledgeSources: z.array(KnowledgeSourceSchema),
    theme: ThemeModeSchema,
    welcomeMessage: z.string().optional(),
    starterPrompts: z.array(z.string()).optional(),
    minConfidence: z.number().min(0).max(1).optional(),
    topK: z.number().int().min(1).max(20).optional(),
    timeoutMs: z.number().int().positive().optional(),
    audience: UserRoleSchema.optional(),
    authToken: z.string().min(1).optional(),
    domainPreset: DomainPresetSchema.optional(),
    onTelemetry: z
      .custom<(event: AurxTelemetryEvent) => void>(
        (value) => typeof value === 'function',
        { message: 'onTelemetry must be a function' }
      )
      .optional(),
  })
  .strict();

export type AurxConfig = z.infer<typeof AurxConfigSchema>;
