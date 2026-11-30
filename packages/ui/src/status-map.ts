export type StatusUI = {
  label: string;
  icon: string;
  tone: 'idle' | 'run' | 'ok' | 'warn' | 'unknown' | 'error';
  actions: readonly string[];
  hint: string;
};
const s = (label: string, icon: string, tone: StatusUI['tone'], actions: readonly string[] = [], hint = ''): StatusUI => ({
  label,
  icon,
  tone,
  actions,
  hint,
});
export const statusMap = {
  generation: {
    DRAFT: s('草稿', '✎', 'idle', ['review']),
    AWAITING_APPROVAL: s('待确认', '◇', 'warn', ['approve']),
    QUEUED: s('排队中', '◷', 'idle', ['inspect']),
    PREPARED: s('提交准备', '◷', 'run', ['inspect']),
    SENDING: s('正在提交', '↗', 'run', ['query']),
    UNKNOWN: s('受理待核实', '?', 'unknown', ['query'], '可能已扣费；保留原请求，不自动重发。'),
    ACCEPTED: s('平台已受理', '↗', 'run', ['query']),
    RUNNING: s('生成中', '◉', 'run', ['query']),
    SUCCEEDED: s('云端已完成', '✓', 'ok', ['download']),
    FAILED_CONFIRMED: s('已确认失败', '!', 'error', ['inspect']),
    REJECTED_CONFIRMED: s('已确认未受理', '!', 'warn', ['inspect']),
    CANCELLED_CONFIRMED: s('已确认取消', '–', 'idle', ['inspect']),
  },
  storage: {
    NOT_RECEIVED: s('尚未收取', '–', 'idle'),
    DOWNLOADING: s('收取中', '↓', 'run'),
    STAGED: s('待校验', '◇', 'warn'),
    VERIFIED: s('校验通过', '✓', 'ok'),
    SAVED: s('已落盘', '✓', 'ok'),
    OFFLINE: s('目录离线', '!', 'warn'),
    INTAKE_FAILED: s('收取失败', '!', 'error'),
  },
  review: {
    NOT_CHECKED: s('尚未检查', '–', 'idle'),
    PARTIALLY_CHECKED: s('部分已检查', '◷', 'warn'),
    PASSED: s('检查通过', '✓', 'ok'),
    REJECTED: s('检查未通过', '!', 'error'),
  },
  delivery: {
    NOT_DELIVERED: s('尚未交付', '–', 'idle'),
    READY_FOR_REVIEW: s('待验收', '◇', 'warn'),
    USER_APPROVED: s('用户已验收', '✓', 'ok'),
    DELIVERED: s('已交付', '✓', 'ok'),
  },
  control: {
    STOPPED: s('派发已停止', 'Ⅱ', 'idle'),
    RUNNING: s('派发运行中', '▶', 'run'),
    DRAINING: s('等待安全空闲', '◷', 'warn'),
    UNREACHABLE: s('服务未连接', '!', 'error'),
    HELD: s('操作已暂停', 'Ⅱ', 'warn'),
  },
} satisfies Record<string, Record<string, StatusUI>>;
