// Sauvegarde locale dans le navigateur (localStorage).

import type { GameState } from './types.ts';

const KEY = 'sumi-kami-save-v1';

export function saveGame(s: GameState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* stockage plein ou désactivé : on ignore */
  }
}

export function loadGame(): GameState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as GameState;
    if (s.version !== 1) return null;
    // JSON transforme Infinity en null : on le remet
    for (const k of ['nextBanditAt', 'nextWarAt', 'nextEpidemicAt'] as const) if (s[k] == null) s[k] = Infinity;
    return s;
  } catch {
    return null;
  }
}

export function hasSave(): boolean {
  return loadGame() !== null;
}

export function clearSave(): void {
  localStorage.removeItem(KEY);
}
