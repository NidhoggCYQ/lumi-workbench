import React, { useEffect, useRef, useState } from 'react';
import { fishingProfiles } from '../../../../packages/contracts/src/fishing-remix.js';
import { Icon, type Material } from './ui.js';

type Profile = (typeof fishingProfiles)[number];
const stories: Record<Profile['id'], { tile: number; hook: string; form: string }> = {
  'fish-king': {
    tile: 0, form: '奇幻连载',
    hook: '别人换到金竿，他只换到一根牙签。\n他偏要用这根牙签去钓断竿王。',
  },
  'fish-launch': {
    tile: 1, form: '海上奇观',
    hook: '第一竿钓走浴缸，第二竿钓走吊灯。\n第三竿，隔壁整间屋子飞了起来。',
  },
  'fish-miracle': {
    tile: 2, form: '逐句对镜',
    hook: '把整首歌改成钓鱼佬的心声。\n一句唱词一个动作，笑点落在副歌。',
  },
  'fish-weigh': {
    tile: 3, form: '写实奇观',
    hook: '他说给湖里换点水，大家都在笑。\n直到他一竿拔掉了湖底的塞子。',
  },
  'fish-test': {
    tile: 4, form: '水下写实',
    hook: '两条鱼打赌，看钓鱼佬更喜欢谁。\n谁也没想到，他两只眼能分开看。',
  },
  'fish-school': {
    tile: 5, form: '二维彩漫',
    hook: '一张上钩照就能请假，全校来排队。\n排在最后的，竟然是班主任。',
  },
};

function Print({ profile }: { profile: Profile }) {
  return <span className="fk-print" data-tile={stories[profile.id].tile} aria-hidden="true" />;
}

export function FishingCard({ item, profile, index, open }: {
  item: Material; profile: Profile; index: number; open: () => void;
}) {
  const [category, name] = item.title.split(' · ');
  const { hook, form } = stories[profile.id];
  return (
    <button type="button" className="material-card card story fk-edition" data-story-id={item.id} onClick={open}>
      <span className="fk-plate">
        <Print profile={profile} />
        <span className="fk-label"><b>{String(index + 1).padStart(2, '0')}</b><i />{category}</span>
        <span className="fk-name">{name ?? item.title}</span>
      </span>
      <span className="fk-blurb">{hook}</span>
      <span className="fk-foot">
        <span><Icon name="file" size={15} />{form}{item.customized && ' · 已自定义'}</span>
        <span>查看配置<Icon name="chevron" size={14} /></span>
      </span>
    </button>
  );
}

// Read the actual headings, including edits to the local version. Never resolve markup as code.
export function FishingContents({ profile, children }: { profile: Profile; children: React.ReactNode }) {
  const article = useRef<HTMLDivElement>(null);
  const [chapters, setChapters] = useState<HTMLElement[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const body = article.current!;
    const nodes = Array.from(body.querySelectorAll<HTMLElement>('.document-body h3, :scope > h3'));
    setChapters(nodes);
    const scroller = body.closest('.fk-scroll, .workspace');
    const track = () => {
      const top = (scroller?.getBoundingClientRect().top ?? 0) + 86;
      const current = nodes.findLastIndex((node) => node.getBoundingClientRect().top <= top);
      setActive(Math.max(0, current));
    };
    track();
    document.addEventListener('scroll', track, { capture: true, passive: true });
    window.addEventListener('resize', track);
    return () => {
      document.removeEventListener('scroll', track, true);
      window.removeEventListener('resize', track);
    };
  }, [children]);
  return (
    <div className="fk-reading">
      <aside>
        <div className="fk-map"><Print profile={profile} /></div>
        <nav aria-label="配置目录">
          {chapters.map((node, i) => (
            <button type="button" key={i} aria-current={active === i ? 'location' : undefined}
              onClick={() => {
                const sample = node.nextElementSibling;
                if (sample instanceof HTMLDetailsElement) sample.open = true;
                node.scrollIntoView({ block: 'start' });
                setActive(i);
              }}>
              <span>{String(i + 1).padStart(2, '0')}</span>{node.textContent}
            </button>
          ))}
        </nav>
      </aside>
      <div ref={article} className="rx-document">{children}</div>
    </div>
  );
}
