import { z } from 'zod';

/** Provider ids for the built-in conversation model. All speak the OpenAI-compatible chat API. */
export const AiProviderId = z.enum([
  'deepseek',
  'qwen',
  'kimi',
  'glm',
  'claude',
  'gpt',
  'gemini',
  'custom',
]);
export type AiProviderId = z.infer<typeof AiProviderId>;

const HttpsUrl = z
  .string()
  .max(300)
  .url()
  .refine((value) => {
    const url = new URL(value);
    // Plain http is allowed only for loopback (local fake servers and self-hosted gateways on this PC).
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  }, 'AI_ENDPOINT_MUST_BE_HTTPS');

export const AiProviderConfig = z.strictObject({
  baseUrl: HttpsUrl,
  model: z.string().min(1).max(120),
  /** Optional user-entered prices (CNY per 1M tokens) used only for cost estimates on the billing page. */
  priceInputPerMillion: z.number().min(0).max(10000).optional(),
  priceOutputPerMillion: z.number().min(0).max(10000).optional(),
});
export type AiProviderConfig = z.infer<typeof AiProviderConfig>;

export const AiSettings = z.strictObject({
  /** null = no real model selected; the conversation uses the offline demo model. */
  activeProvider: AiProviderId.nullable(),
  providers: z.partialRecord(AiProviderId, AiProviderConfig),
});
export type AiSettings = z.infer<typeof AiSettings>;

export const SaveAiSettingsInput = AiSettings;

export const SetAiKeyInput = z.strictObject({
  provider: AiProviderId,
  /** Empty string removes the stored key. */
  key: z.string().max(400),
});

export const AiProviderRef = z.strictObject({ provider: AiProviderId });

/** What the renderer may see about a stored key: never the key itself. */
export type AiKeyStatus = { provider: AiProviderId; stored: boolean; masked: string | null };

export type AiUsageRecord = {
  provider: AiProviderId;
  model: string;
  projectId: string | null;
  chatId: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostCny: number | null;
  at: number;
};
