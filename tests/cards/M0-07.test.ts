import { test, expect } from 'vitest';
import { generationStates, storageStates, reviewStates, deliveryStates, controlStates } from '../../packages/domain/src/states.js';
import { statusMap } from '../../packages/ui/src/status-map.js';
import { readFileSync } from 'node:fs';
test('all five truth axes have text, icon, color and explicit actions', () => {
  const pairs = [
    [generationStates, statusMap.generation],
    [storageStates, statusMap.storage],
    [reviewStates, statusMap.review],
    [deliveryStates, statusMap.delivery],
    [controlStates, statusMap.control],
  ] as const;
  for (const [states, map] of pairs) {
    expect(Object.keys(map).sort()).toEqual([...states].sort());
    for (const v of Object.values(map)) {
      expect(v.label.length).toBeGreaterThan(0);
      expect(v.icon.length).toBeGreaterThan(0);
      expect(v.tone).toBeTruthy();
      expect(Array.isArray(v.actions)).toBe(true);
    }
  }
});
test('unknown is distinct, warns of possible charge and offers no resend', () => {
  const unknown = statusMap.generation.UNKNOWN;
  expect(unknown.tone).toBe('unknown');
  expect(unknown.hint).toMatch(/可能已扣费/);
  expect(unknown.actions).toEqual(['query']);
  const css = readFileSync(new URL('../../packages/ui/src/tokens.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.status\.unknown[^}]*dashed/);
  expect(css).toMatch(/:focus-visible/);
});
function luminance(c: number[]) {
  const rgb = c.map((v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0]! + 0.7152 * rgb[1]! + 0.0722 * rgb[2]!;
}
test('actual CSS small-text tokens meet WCAG AA contrast in both themes', () => {
  const css = readFileSync(new URL('../../packages/ui/src/tokens.css', import.meta.url), 'utf8');
  const themes: Record<string, Record<string, number[]>> = { ':root': {}, '.dark': {} };
  for (const match of css.matchAll(/(?:^|\n)(:root|\.dark)\s*\{([^}]+)\}/g)) {
    for (const prop of match[2]!.matchAll(/--dsw-([a-z0-9-]+):\s*(\d+)\s+(\d+)\s+(\d+)/g))
      themes[match[1]!]![prop[1]!] = prop.slice(2).map(Number);
  }
  for (const name of [':root', '.dark']) {
    const theme = { ...themes[':root'], ...(name === ':root' ? {} : themes['.dark']) };
    for (const [fg, bg] of [
      ['text', 'bg'],
      ['text-2', 'surface'],
      ['text-3', 'surface'],
      ['ok', 'ok-soft'],
      ['info', 'info-soft'],
      ['run', 'run-soft'],
      ['warn', 'warn-soft'],
      ['err', 'err-soft'],
      ['unknown', 'unknown-soft'],
      ['idle', 'idle-soft'],
      ['acct-pink', 'acct-pink-soft'],
      ['acct-blue', 'acct-blue-soft'],
      ['acct-purple', 'acct-purple-soft'],
      ['acct-orange', 'acct-orange-soft'],
      ['acct-teal', 'acct-teal-soft'],
      ['acct-green', 'acct-green-soft'],
      ['acct-yellow', 'acct-yellow-soft'],
      ['acct-gray', 'acct-gray-soft'],
    ]) {
      expect(theme[fg!], name + ' ' + fg).toBeDefined();
      expect(theme[bg!], name + ' ' + bg).toBeDefined();
      const a = luminance(theme[fg!]!),
        b = luminance(theme[bg!]!);
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), name + ' ' + fg).toBeGreaterThanOrEqual(4.5);
    }
  }
});
