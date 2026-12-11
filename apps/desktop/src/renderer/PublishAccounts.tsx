import React, { useEffect, useState } from 'react';
import {
  ACCOUNT_COLORS,
  accountColorOf,
  DEFAULT_PUBLISH_ACCOUNTS,
  type AccountColor,
  type PublishAccount as PublishAccountContract,
} from '../../../../packages/contracts/src/video-publishing.js';

export type PublishAccount = PublishAccountContract;

export const ACCOUNT_COLOR_LABELS: Record<AccountColor, string> = {
  pink: '浅粉',
  blue: '浅蓝',
  purple: '浅紫',
  orange: '浅橙',
  teal: '浅青',
  green: '浅绿',
  yellow: '浅黄',
  gray: '浅灰',
};

export function PublishAccounts() {
  const [accounts, setAccounts] = useState<PublishAccount[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    let active = true;
    void window.lumi
      .call('videoPublishAccounts')
      .then((result: { accounts: PublishAccount[] }) => {
        if (active) setAccounts(result.accounts);
      })
      .catch(() => {
        if (active) setFeedback('无法读取发布账号。');
      });
    return () => {
      active = false;
    };
  }, []);
  const update = (index: number, values: Partial<PublishAccount>) =>
    setAccounts((entries) => entries?.map((account, row) => (row === index ? { ...account, ...values } : account)) ?? null);

  const save = async () => {
    setBusy(true);
    try {
      const normalized = (accounts ?? []).map((account, index) => ({
        name: account.name,
        suffix: account.suffix,
        color: accountColorOf(account, index),
      }));
      const result = await window.lumi.call('videoSaveAccounts', { accounts: normalized });
      setAccounts(result.accounts);
      setFeedback('发布账号已保存。');
    } catch {
      setFeedback('请输入账号名称。文件名后缀需唯一，最多 20 个字，支持字母、数字、汉字、短横和下划线。');
    } finally {
      setBusy(false);
    }
  };

  const restoreDefaults = () => {
    setAccounts((current) => {
      const existing = current ?? [];
      const taken = new Set(existing.map((item) => item.suffix.toLowerCase()));
      const missing = DEFAULT_PUBLISH_ACCOUNTS.filter((preset) => !taken.has(preset.suffix.toLowerCase())).map((preset) => ({
        ...preset,
      }));
      return missing.length ? [...existing, ...missing] : DEFAULT_PUBLISH_ACCOUNTS.map((preset) => ({ ...preset }));
    });
    setFeedback('已填入默认发布账号，请点击「保存账号」生效。');
  };

  return (
    <div className="sgroup">
      <h5>
        发布账号<span>在每日批次或作品页选用，后缀会自动加到成片文件名末尾，支持独立颜色标记</span>
      </h5>
      {accounts && (
        <div className="prov settings-card">
          {accounts.map((account, index) => {
            const color = accountColorOf(account, index);
            return (
              <div className="setting-row publish-account-row" key={index}>
                <span className={'account-badge account-color-' + color} aria-hidden="true">
                  <i className="account-dot" />
                  {account.suffix || '预览'}
                </span>
                <input
                  value={account.name}
                  maxLength={40}
                  aria-label={'账号名称 ' + (index + 1)}
                  placeholder="账号名称"
                  onChange={(event) => update(index, { name: event.target.value })}
                />
                <input
                  value={account.suffix}
                  maxLength={20}
                  aria-label={'文件名后缀 ' + (index + 1)}
                  placeholder="文件名后缀"
                  onChange={(event) => update(index, { suffix: event.target.value })}
                />
                <select
                  className={'publish-account-color-select account-pill account-color-' + color}
                  aria-label={'账号颜色 ' + (index + 1)}
                  value={color}
                  onChange={(event) => update(index, { color: event.target.value as AccountColor })}
                >
                  {ACCOUNT_COLORS.map((key) => (
                    <option key={key} value={key}>
                      {ACCOUNT_COLOR_LABELS[key]}
                    </option>
                  ))}
                </select>
                <button disabled={busy} onClick={() => setAccounts(accounts.filter((_entry, row) => row !== index))}>
                  移除
                </button>
              </div>
            );
          })}
          <div className="setting-row">
            <button
              disabled={busy || accounts.length >= 50}
              onClick={() =>
                setAccounts([
                  ...accounts,
                  { name: '', suffix: '', color: ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length]! },
                ])
              }
            >
              添加账号
            </button>
            <button disabled={busy} onClick={restoreDefaults}>
              恢复默认账号
            </button>
            <button className="primary" disabled={busy} onClick={() => void save()}>
              保存账号
            </button>
          </div>
        </div>
      )}
      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}
