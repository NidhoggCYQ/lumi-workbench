const v = n => `rgb(var(--dsw-${n}) / <alpha-value>)`;
tailwind.config = {
  darkMode: 'class',
  theme: { extend: {
    colors: {
      bg: v('bg'), surface: v('surface'), surface2: v('surface-2'), line: v('border'), line2: v('border-strong'),
      ink: v('text'), ink2: v('text-2'), ink3: v('text-3'),
      brand: v('brand'), brandsoft: v('brand-soft'), accent: v('accent'),
      ok: v('ok'), oksoft: v('ok-soft'), run: v('run'), runsoft: v('run-soft'), warn: v('warn'), warnsoft: v('warn-soft'),
      err: v('err'), errsoft: v('err-soft'), unk: v('unknown'), unksoft: v('unknown-soft'), idle: v('idle'),
    },
    fontSize: { xs2: ['11px','16px'], xs: ['12px','18px'], sm: ['13px','20px'], base: ['14px','22px'] },
  } }
};
