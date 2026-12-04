import { useCallback } from 'react';
import { useApp } from '../state/store';
import type { Reason } from '../types';
import { REASONS, UI, reasonWord, type UiKey } from './strings';

export type Bilingual = { en: string; ar: string };

export interface Translator {
  lang: 'en' | 'ar';
  /** Index into [English, Arabic] pairs. */
  li: 0 | 1;
  t: (key: UiKey) => string;
  /** Pick from an inline { en, ar } object. */
  tr: (text: Bilingual) => string;
  /** Pick from an [en, ar] pair. */
  tp: (pair: readonly [string, string]) => string;
  reason: (reason: Reason) => string;
}

export function fillTemplate(template: string, params: Record<string, string | number> | undefined, li: 0 | 1): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = params[key];
    if (value === undefined) return '—';
    if (typeof value === 'number') return String(value);
    return value
      .split(',')
      .map((word) => reasonWord(word, li))
      .join(li === 1 ? '، ' : ', ');
  });
}

export function useT(): Translator {
  const lang = useApp((s) => s.lang);
  const li: 0 | 1 = lang === 'ar' ? 1 : 0;
  const t = useCallback((key: UiKey) => UI[key][li], [li]);
  const tr = useCallback((text: Bilingual) => (li === 1 ? text.ar : text.en), [li]);
  const tp = useCallback((pair: readonly [string, string]) => pair[li], [li]);
  const reason = useCallback(
    (r: Reason) => {
      const pair = REASONS[r.code];
      if (!pair) return r.code;
      return fillTemplate(pair[li], r.params, li);
    },
    [li],
  );
  return { lang, li, t, tr, tp, reason };
}
