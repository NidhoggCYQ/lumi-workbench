import React, { useEffect, useState } from 'react';
import type { PublishAccounts as PublishAccountsContract } from '../../../../packages/contracts/src/video-publishing.js';

export type PublishAccount = ReturnType<typeof PublishAccountsContract.parse>['accounts'][number];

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
      const result = await window.lumi.call('videoSaveAccounts', { accounts });
      setAccounts(result.accounts);
      setFeedback('发布账号已保存。');
    } catch {
      setFeedback('请输入账号名称。文件名后缀需唯一，最多 20 个字，支持字母、数字、汉字、短横和下划线。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sgroup">
      <h5>
        发布账号<span>在作品页通过审核时选用，后缀会加到成片文件名</span>
      </h5>
      {accounts && (
        <div className="prov settings-card">
          {accounts.map((account, index) => (
            <div className="setting-row" key={index}>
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
              <button disabled={busy} onClick={() => setAccounts(accounts.filter((_entry, row) => row !== index))}>
                移除
              </button>
            </div>
          ))}
          <div className="setting-row">
            <button disabled={busy || accounts.length >= 50} onClick={() => setAccounts([...accounts, { name: '', suffix: '' }])}>
              添加账号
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
