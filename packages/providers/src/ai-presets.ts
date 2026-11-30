import type { AiProviderId } from '../../contracts/src/ai.js';

/**
 * Built-in conversation model presets. Every provider below exposes an OpenAI-compatible
 * `/chat/completions` and `/models` endpoint. Model ids change often, so the default is only a
 * starting point: the settings page lets the user pick from `/models` or type an id.
 * Checked against provider documentation on 2026-11-30.
 */
export type AiPreset = {
  id: AiProviderId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  keyHint: string;
  consoleName: string;
};

export const AI_PRESETS: readonly AiPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    keyHint: 'sk-…',
    consoleName: 'DeepSeek 开放平台',
  },
  {
    id: 'qwen',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    keyHint: 'sk-…',
    consoleName: '阿里云百炼',
  },
  {
    id: 'kimi',
    label: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-latest',
    keyHint: 'sk-…',
    consoleName: 'Moonshot AI 开放平台',
  },
  {
    id: 'glm',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    keyHint: '',
    consoleName: '智谱 AI 开放平台',
  },
  {
    id: 'claude',
    label: 'Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-5-5',
    keyHint: 'sk-ant-…',
    consoleName: 'Anthropic Console',
  },
  {
    id: 'gpt',
    label: 'GPT',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    keyHint: 'sk-…',
    consoleName: 'OpenAI Platform',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-pro',
    keyHint: 'AIza…',
    consoleName: 'Google AI Studio',
  },
  {
    id: 'custom',
    label: '自定义（OpenAI 兼容）',
    baseUrl: 'https://',
    defaultModel: '',
    keyHint: '',
    consoleName: '',
  },
];

export function presetOf(id: AiProviderId): AiPreset {
  const preset = AI_PRESETS.find((item) => item.id === id);
  if (!preset) throw new Error('AI_PROVIDER_UNKNOWN');
  return preset;
}
