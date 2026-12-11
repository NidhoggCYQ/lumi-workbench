import { z } from 'zod';
import { VideoJobId } from './video-qc.js';

export const VideoTitle = VideoJobId.extend({ title: z.string().trim().min(1).max(120) });
export const VideoCover = VideoJobId.extend({ second: z.number().min(0).max(120), overwrite: z.boolean().optional() });

export const ACCOUNT_COLORS = ['pink', 'blue', 'purple', 'orange', 'teal', 'green', 'yellow', 'gray'] as const;
export const AccountColor = z.enum(ACCOUNT_COLORS);
export type AccountColor = z.infer<typeof AccountColor>;

const Suffix = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,19}$/u);

export const PublishAccountItem = z.strictObject({
  name: z.string().trim().min(1).max(40),
  suffix: Suffix,
  color: AccountColor.optional(),
});
export type PublishAccount = { name: string; suffix: string; color?: AccountColor | undefined };
export type ConfiguredPublishAccount = { name: string; suffix: string; color: AccountColor };

export const DEFAULT_PUBLISH_ACCOUNTS: readonly ConfiguredPublishAccount[] = [
  { name: '汐奈汐奈奈', suffix: '汐奈', color: 'pink' },
  { name: '海履者1号', suffix: '海履', color: 'blue' },
  { name: '是莉娅呀', suffix: '莉娅', color: 'purple' },
  { name: '凡事有应', suffix: '有应', color: 'teal' },
  { name: '萌萌小凡', suffix: '萌萌', color: 'orange' },
  { name: '有逻辑的华华', suffix: '华华', color: 'green' },
  { name: '净海物语', suffix: '净海', color: 'yellow' },
  { name: '软软的数据线', suffix: '数据线', color: 'pink' },
  { name: 'RiRi', suffix: 'RiRi', color: 'blue' },
  { name: '达卡斯我罩的', suffix: '达卡斯', color: 'purple' },
  { name: '大锤珂林', suffix: '大锤', color: 'orange' },
  { name: '拾叁13', suffix: '拾叁13', color: 'teal' },
  { name: 'KaiKaiKai', suffix: 'KaiKaiKai', color: 'green' },
];

const DEFAULT_COLOR_BY_SUFFIX = new Map<string, AccountColor>(
  DEFAULT_PUBLISH_ACCOUNTS.map((account) => [account.suffix.toLowerCase(), account.color]),
);

/** Resolves a stable palette color for any publish account, keeping older records backward-compatible. */
export function accountColorOf(account: Pick<PublishAccount, 'suffix' | 'color'>, index = 0): AccountColor {
  if (account.color) return account.color;
  const preset = DEFAULT_COLOR_BY_SUFFIX.get(account.suffix.toLowerCase());
  if (preset) return preset;
  return ACCOUNT_COLORS[((index % ACCOUNT_COLORS.length) + ACCOUNT_COLORS.length) % ACCOUNT_COLORS.length]!;
}

export const PublishAccounts = z.strictObject({
  accounts: z
    .array(PublishAccountItem)
    .max(50)
    .refine(
      (accounts) => new Set(accounts.map(({ suffix }) => suffix.toLowerCase())).size === accounts.length,
      'VIDEO_REVIEW_DUPLICATE_SUFFIX',
    ),
});
const CheckFlags = { watched: z.boolean(), heard: z.boolean() };
export const VideoReview = z.discriminatedUnion('action', [
  VideoJobId.extend({ action: z.literal('approve'), account: Suffix, ...CheckFlags }),
  VideoJobId.extend({ action: z.literal('discard'), ...CheckFlags }),
]);
