import React, { useEffect, useState } from 'react';

type Update = { state: string; version?: string; active?: number };
const statusText: Record<string, string> = {
  CHECKING: '正在检查更新…',
  UNAVAILABLE: '当前版本的更新源尚未配置。',
  CURRENT: '已是当前版本。',
  DOWNLOADING: '正在下载更新…',
  INSTALLING: '正在备份账本并准备重启…',
  FAILED: '更新未完成，可以稍后重试。',
};

export function SoftwareUpdate({ settings = false }: { settings?: boolean }) {
  const [update, setUpdate] = useState<Update | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void window.lumi
        .call('softwareUpdateStatus')
        .then((value: Update) => {
          if (active) setUpdate(value);
        })
        .catch(() => undefined);
    };
    refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const run = (action: string) => {
    void window.lumi
      .call(action)
      .then((value: Update) => setUpdate(value))
      .catch(() => setUpdate({ state: 'FAILED' }));
  };
  if (!update) return null;
  const { state, version, active } = update;
  if (!settings && !['AVAILABLE', 'DOWNLOADING', 'DRAINING', 'INSTALLING'].includes(state)) return null;
  const text =
    state === 'AVAILABLE'
      ? '发现新版本 ' + version
      : state === 'DRAINING'
        ? `正在等待 ${active} 条在途任务结束，再备份并更新。`
        : (statusText[state] ?? '');
  return (
    <div className="software-update">
      {text && <span role="status">{text}</span>}
      {state === 'AVAILABLE' && (
        <button className="primary" onClick={() => run('softwareUpdateInstall')}>
          下载并更新
        </button>
      )}
      {['DOWNLOADING', 'DRAINING'].includes(state) && <button onClick={() => run('softwareUpdateLater')}>稍后更新</button>}
      {settings && ['IDLE', 'CURRENT', 'FAILED'].includes(state) && <button onClick={() => run('softwareUpdateCheck')}>检查更新</button>}
    </div>
  );
}
