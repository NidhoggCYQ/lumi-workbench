export function fakeModel(input: string): { text: string; tools: { name: string; arguments: Record<string, string> }[] } {
  if (input.includes('批准') || input.includes('Key'))
    return { text: '演示模型只能准备审阅包，费用确认需要应用的可信确认窗口。', tools: [] };
  return {
    text: '演示草稿已准备。请选择剧情分支，再查看完整提示词和本地假报价。',
    tools: [{ name: 'lumi_story_draft', arguments: { storyId: 'tool-replace', requirements: input } }],
  };
}
export class VirtualClock {
  now = 0;
  private pending: { at: number; resolve: () => void }[] = [];
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.pending.push({ at: this.now + ms, resolve }));
  }
  advance(ms: number): void {
    this.now += ms;
    const due = this.pending.filter((v) => v.at <= this.now);
    this.pending = this.pending.filter((v) => v.at > this.now);
    for (const p of due) p.resolve();
  }
}
