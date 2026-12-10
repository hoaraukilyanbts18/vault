import type { Faith } from './types.ts';

/** Générateur pseudo-aléatoire déterministe (même graine = même carte). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const range = (a: number, b: number, rnd: () => number = Math.random) => a + (b - a) * rnd();
export const pick = <T>(arr: readonly T[], rnd: () => number = Math.random): T => arr[Math.floor(rnd() * arr.length)];
export const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

/** Rapproche v de target d'au plus `step`. */
export function approach(v: number, target: number, step: number): number {
  if (v < target) return Math.min(target, v + step);
  return Math.max(target, v - step);
}

export function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Garde s, p, r entre 0 et 1 et leur somme <= 1 (le reste est l'indifférence). */
export function normalizeFaith(f: Faith, sCap = 1): void {
  f.s = clamp(f.s, 0, sCap);
  f.p = clamp(f.p);
  f.r = clamp(f.r);
  f.h = clamp(f.h);
  const sum = f.s + f.p + f.r;
  if (sum > 1) {
    f.s /= sum;
    f.p /= sum;
    f.r /= sum;
  }
}

/** 1234 -> "1 234", 12345 -> "12,3 k", 1234567 -> "1,23 M" */
export function fmt(n: number): string {
  const a = Math.abs(n);
  if (a < 10) return n.toFixed(1).replace('.', ',');
  if (a < 10000) return Math.floor(n).toLocaleString('fr-FR');
  if (a < 1e6) return (n / 1000).toFixed(1).replace('.', ',') + ' k';
  if (a < 1e9) return (n / 1e6).toFixed(2).replace('.', ',') + ' M';
  return (n / 1e9).toFixed(2).replace('.', ',') + ' G';
}

export function fmtTime(sec: number): string {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} min ${s.toString().padStart(2, '0')}` : `${s} s`;
}

export const pct = (v: number) => Math.round(v * 100) + ' %';
