import type { SimulationResult } from '../../../../packages/contracts/src/simulation-result.js';
import type { ProductionPlan } from '../../../../packages/contracts/src/production-plan.js';
import React from 'react';
import { statusMap, type StatusUI } from '../../../../packages/ui/src/status-map.js';
import type { Project, ChatSummary, WorkspaceChat } from '../../../../packages/contracts/src/workspace.js';
export type { Project, ChatSummary, WorkspaceChat };

export type BatchRow = { id: string; projectId: string; state?: string; reviewJson: string; error?: string; providerTaskId?: string };
export type Overview = {
  projects: Project[];
  chats: ChatSummary[];
  batches: BatchRow[];
  production: false;
  counters: { dispatcher?: string; cloudActive?: number; unknownReservations?: number; preSendReservations?: number };
  fakeStats: { wirePosts?: number; accepted?: number };
  simulationResults?: SimulationResult[];
  service?: { connectedAt: number; dsh: string; activeChats: number; cursor: number };
};
export type Material = {
  preview?: string;
  usageNote?: string;
  id: string;
  title: string;
  kind: string;
  summary: string;
  sha256: string;
  version: string;
  bytes: number;
  channelBound: false;
  text?: string | null;
  editable?: boolean;
  customized?: boolean;
  updatedAt?: number | null;
};
export type BatchDetail = {
  plan?: ProductionPlan | null;
  result?: SimulationResult | null;
  batch: BatchRow & { revision: number; reviewHash: string };
  review: {
    prompt: string;
    durationSeconds: number;
    aspectRatio: string;
    quantity: number;
    resources: unknown[];
    route: { model: string; provider: string };
  };
  quote: {
    quoteId: string;
    exactness: string;
    amount: { atoms: string; scale: number; currency: string };
    expiresAt: number;
    pricingVersion: string;
  } | null;
  approval: { expiresAt: number; snapshotHash: string } | null;
  attempt: { state: string; providerTaskId?: string; error?: string } | null;
  events: { sequence: number; type: string; payload: unknown }[];
};
export type Tab = 'chat' | 'canvas' | 'tasks' | 'review' | 'library';
export const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'chat', label: '对话', icon: 'chat' },
  { id: 'canvas', label: '画布', icon: 'canvas' },
  { id: 'tasks', label: '任务', icon: 'tasks' },
  { id: 'review', label: '作品', icon: 'film' },
];

const iconPaths = {
  chat: ['M21 11a8 8 0 0 1-8 8H7l-4 3v-7a8 8 0 1 1 18-4Z', 'M8 10h8M8 14h5'],
  folder: ['M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z'],
  search: ['M21 21l-5-5', 'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z'],
  plus: ['M12 5v14M5 12h14'],
  close: ['M6 6l12 12M18 6 6 18'],
  trash: ['M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7M14 10v7'],
  edit: ['m5 16-1 4 4-1L20 7l-3-3L5 16ZM14 7l3 3'],
  chart: ['M4 3v17h17M8 16v-3M12 16V9M16 16v-5M20 16V5'],
  canvas: ['M3 3h7v7H3ZM14 14h7v7h-7ZM10 6h8v8M6 10v8h8'],
  tasks: ['M10 5h11M10 12h11M10 19h11M3 5l1 1 2-2M3 12l1 1 2-2M3 19l1 1 2-2'],
  review: ['M9 12l2 2 4-4', 'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7Z'],
  library: ['M3 4h4v17H3ZM10 4h4v17h-4ZM16 5l4-1 3 16-4 1Z'],
  settings: ['M4 7h16M4 17h16M8 4v6M16 14v6'],
  send: ['M21 3 9 15M21 3l-6 18-6-6-6-6Z'],
  chevron: ['m9 5 7 7-7 7'],
  down: ['m5 9 7 7 7-7'],
  copy: ['M9 9h12v12H9ZM15 5V3H3v12h2'],
  panel: ['M3 3h18v18H3ZM15 3v18'],
  clock: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 7v5l3 2'],
  link: ['m9 15 6-6M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0'],
  check: ['m5 12 4 4L20 5'],
  info: ['M12 11v6M12 7h.01', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  refresh: ['M20 7a9 9 0 1 0 1 8M20 2v5h-5'],
  image: ['M3 3h18v18H3ZM3 17l6-6 4 4 3-3 5 5M8 7h.01'],
  file: ['M5 3h9l5 5v13H5ZM14 3v6h5M8 13h8M8 17h6'],
  pause: ['M8 5v14M16 5v14'],
  wallet: ['M20 7H5a2 2 0 0 1 0-4h12v4', 'M3 5v14a2 2 0 0 0 2 2h15V7', 'M16 14h.01'],
  film: ['M3 3h18v18H3Z', 'M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4'],
  workflow: ['M3 5h6v5H3ZM15 4h6v5h-6ZM15 15h6v5h-6ZM9 7.5h6M6 10v7.5h9'],
} as const;
export type IconName = keyof typeof iconPaths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths[name].map((d, i) => (
        <path d={d} key={i} />
      ))}
    </svg>
  );
}
export function Status({ state = 'DRAFT', axis = 'generation' }: { state?: string | undefined; axis?: keyof typeof statusMap }) {
  const entry: StatusUI = (statusMap[axis] as Record<string, StatusUI>)[state] ?? {
    label: '状态待确认',
    icon: '?',
    tone: 'unknown',
    actions: [],
    hint: '未知状态不推断为成功或失败。',
  };
  return (
    <span className={'status ' + entry.tone}>
      <span aria-hidden="true">{entry.icon}</span>
      {entry.label}
    </span>
  );
}
export function ResultStorage({ result }: { result?: SimulationResult | null | undefined }) {
  if (result && !result.metadata) return <span className="status warn">已取得结果凭据</span>;
  return <Status axis="storage" state={result?.metadata ? 'SAVED' : 'NOT_RECEIVED'} />;
}
export function Empty({
  icon = 'chat',
  title,
  children,
  action,
}: {
  icon?: IconName;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-symbol">
        <Icon name={icon} size={28} />
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function shortId(id: string) {
  return id.length > 16 ? id.slice(0, 6) + '…' + id.slice(-7) : id;
}
export function money(amount: { atoms: string; scale: number; currency: string }) {
  const atoms = BigInt(amount.atoms),
    scale = Math.max(0, Math.min(amount.scale, 8));
  const digits = atoms.toString().padStart(scale + 1, '0');
  const value = scale ? digits.slice(0, -scale) + '.' + digits.slice(-scale) : digits;
  return (amount.currency === 'CNY' ? '¥' : amount.currency + ' ') + value;
}
export function dateTime(time: number) {
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(
    time,
  );
}
