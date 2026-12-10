// Génération du monde : village de départ, régions débloquées à chaque palier,
// et décor (montagnes, forêts, rivière, mer) dérivé de la graine.

import { HOME_CAP_BY_TIER, TIERS } from './config.ts';
import type { GameState, Rect, RivalId, Settlement, Villager } from './types.ts';
import { dist, mulberry32, pick, range } from './util.ts';

const NAMES = [
  'Yamazato', 'Hanamori', 'Tsukigase', 'Ishida', 'Kirigaya', 'Matsuo', 'Fujinoe', 'Akagawa',
  'Shirasagi', 'Kuromori', 'Takehara', 'Mizuho', 'Sakuraba', 'Hoshino', 'Umibe', 'Nagisa',
  'Kumano', 'Asahi', 'Yugure', 'Tamagawa', 'Kazehaya', 'Momiji', 'Shimotsu', 'Itsukura',
  'Wakaba', 'Ōshima', 'Kojima', 'Awashima', 'Hatsushima', 'Okinoshima', 'Mikura', 'Kotohira',
];

export const HOME_NAME = 'Kawamura';
export const SEA_RADIUS = 3750; // au-delà : la mer de l'archipel

export function newGameState(): GameState {
  const seed = Math.floor(Math.random() * 1e9);
  const home: Settlement = {
    id: 0, name: HOME_NAME, x: 0, y: 0, radius: 95, kind: 'home', own: true,
    pop: 10, cap: HOME_CAP_BY_TIER[0], s: 0.5, p: 0, r: 0, h: 0.5,
    sick: 0, sickUntil: 0, revoltUntil: 0, revoltCooldown: 0, ruinsUntil: 0,
    houses: [], fields: [], tier: 1,
  };
  // Rizières au sud-est du village
  const rnd = mulberry32(seed);
  for (let i = 0; i < 9; i++) {
    const col = i % 3;
    const row = Math.floor(i / 3);
    home.fields.push({ x: 55 + col * 30 + range(-2, 2, rnd), y: 45 + row * 24 + range(-2, 2, rnd), w: 26, h: 20, rot: 0.12 });
  }
  const s: GameState = {
    version: 1, seed, time: 0, belief: 0, totalBelief: 0, maxBelievers: 0, tier: 1,
    villagers: [], settlements: [home], shrines: [{ x: -8, y: -62, settlementId: 0, builtAt: 0 }],
    cards: [], nextUid: 1, nextId: 1,
    rivals: {
      yokai: { id: 'yokai', active: false, power: 0.025, status: 'hostile', since: 0, boosts: [] },
      kami: { id: 'kami', active: false, power: 0.03, status: 'hostile', since: 0, boosts: [], domain: pick(['la pêche', 'la forge']) },
      temple: { id: 'temple', active: false, power: 0.04, status: 'hostile', since: 0, boosts: [] },
    },
    templeBonus: 0, beasts: [], beastsOffered: 0,
    attacks: [], nextBanditAt: Infinity, nextWarAt: Infinity, warCount: 0,
    modifiers: [], lastCardAt: 0, spirits: 0, growthAcc: 0, nextEpidemicAt: Infinity, prayerKey: -1,
    log: [], choices: [],
    stats: { cardsPlayed: 0, won: 0, lost: 0, dead: 0, conquered: 0 },
    won: false,
  };
  for (let i = 0; i < 10; i++) s.villagers.push(makeVillager(s, 0.5, 0));
  return s;
}

/** Ajoute une maison au village de départ (une maison pour 4 habitants). */
export function addHomeHouse(s: GameState): Rect {
  const home = s.settlements[0];
  for (let tries = 0; tries < 60; tries++) {
    const a = Math.random() * Math.PI * 2;
    const r = range(22, 40 + Math.sqrt(home.houses.length) * 14);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r * 0.8;
    if (x > 45 && y > 35) continue; // pas sur les rizières
    if (dist(x, y, -8, -62) < 20) continue; // pas sur le sanctuaire
    if (home.houses.some((h) => dist(h.x, h.y, x, y) < 15)) continue;
    const house = { x, y, w: range(9, 13), h: range(7, 9), rot: range(-0.25, 0.25) };
    home.houses.push(house);
    return house;
  }
  const house = { x: range(-120, 0), y: range(-100, 100), w: 10, h: 8, rot: 0 };
  home.houses.push(house);
  return house;
}

export function makeVillager(s: GameState, sv: number, pv: number): Villager {
  const home = s.settlements[0];
  const need = Math.ceil((s.villagers.length + 1) / 4);
  while (home.houses.length < need) addHomeHouse(s);
  const house = home.houses[Math.floor(Math.random() * home.houses.length)];
  const field = home.fields[Math.floor(Math.random() * home.fields.length)];
  return {
    id: s.nextId++, x: house.x + range(-6, 6), y: house.y + range(-6, 6), tx: house.x, ty: house.y,
    s: sv, p: pv, r: 0, h: 0.5, hOff: range(-0.1, 0.1),
    state: 'idle', timer: 0, sickUntil: 0, prayedKey: -1, dwell: 0,
    houseX: house.x, houseY: house.y,
    workX: field.x + range(2, field.w - 2), workY: field.y + range(2, field.h - 2),
    speed: range(11, 16), anim: Math.random() * 10,
  };
}

interface RegionSpec {
  kind: Settlement['kind'];
  own: boolean;
  count: number;
  rMin: number;
  rMax: number;
  pop: [number, number];
  cap: [number, number];
  s: number;
}

const REGIONS: Record<number, RegionSpec[]> = {
  2: [{ kind: 'hamlet', own: true, count: 2, rMin: 230, rMax: 340, pop: [12, 20], cap: [70, 90], s: 0.15 }],
  3: [
    { kind: 'town', own: true, count: 1, rMin: 560, rMax: 680, pop: [110, 140], cap: [650, 750], s: 0.08 },
    { kind: 'hamlet', own: true, count: 2, rMin: 400, rMax: 760, pop: [20, 30], cap: [120, 140], s: 0.1 },
  ],
  4: [
    { kind: 'village', own: true, count: 3, rMin: 1000, rMax: 1700, pop: [150, 250], cap: [800, 1100], s: 0.06 },
    { kind: 'village', own: false, count: 2, rMin: 1000, rMax: 1700, pop: [300, 450], cap: [900, 1100], s: 0 },
  ],
  5: [
    { kind: 'city', own: true, count: 4, rMin: 2050, rMax: 3350, pop: [600, 900], cap: [3800, 4800], s: 0.06 },
    { kind: 'city', own: false, count: 2, rMin: 2050, rMax: 3350, pop: [900, 1300], cap: [2600, 3200], s: 0 },
  ],
  6: [
    { kind: 'island', own: true, count: 4, rMin: 4300, rMax: 6900, pop: [800, 1400], cap: [6000, 8000], s: 0.04 },
    { kind: 'island', own: false, count: 3, rMin: 4300, rMax: 6900, pop: [2000, 2800], cap: [5500, 7000], s: 0 },
  ],
};

/** Débloque les villages d'un nouveau palier. Retourne les noms créés. */
export function unlockRegion(s: GameState, tier: number): Settlement[] {
  const created: Settlement[] = [];
  const used = new Set(s.settlements.map((x) => x.name));
  const rivalForTier: Record<number, RivalId> = { 4: 'yokai', 5: 'kami', 6: 'temple' };
  for (const spec of REGIONS[tier] ?? []) {
    for (let i = 0; i < spec.count; i++) {
      let x = 0;
      let y = 0;
      for (let tries = 0; tries < 80; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = range(spec.rMin, spec.rMax);
        x = Math.cos(a) * r;
        y = Math.sin(a) * r;
        const minGap = spec.kind === 'island' ? 1100 : spec.kind === 'city' ? 650 : spec.kind === 'village' ? 380 : 170;
        if (s.settlements.every((o) => dist(o.x, o.y, x, y) > minGap)) break;
      }
      const name = pick(NAMES.filter((n) => !used.has(n))) ?? `Mura ${s.settlements.length}`;
      used.add(name);
      const pop = Math.round(range(...spec.pop));
      const cap = Math.round(range(...spec.cap));
      const radius = 30 + Math.sqrt(cap) * 2.2;
      const st: Settlement = {
        id: s.nextId++, name, x, y, radius, kind: spec.kind, own: spec.own,
        pop, cap, s: spec.s, p: 0, r: s.rivals.yokai.active ? 0.03 : 0, h: 0.5,
        sick: 0, sickUntil: 0, revoltUntil: 0, revoltCooldown: 0, ruinsUntil: 0,
        houses: [], fields: [], tier,
      };
      const nh = Math.max(4, Math.min(46, Math.round(Math.sqrt(cap) * 1.1)));
      for (let k = 0; k < nh; k++) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * radius * 0.8;
        st.houses.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr * 0.8, w: range(9, 14), h: range(7, 9), rot: range(-0.3, 0.3) });
      }
      for (let k = 0; k < Math.min(8, Math.round(nh / 4)); k++) {
        const a = Math.random() * Math.PI * 2;
        const rr = radius * range(0.9, 1.3);
        st.fields.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr, w: range(22, 34), h: range(16, 24), rot: range(-0.4, 0.4) });
      }
      created.push(st);
      s.settlements.push(st);
    }
  }
  // Un des villages ennemis du palier est voué à un rival (guerre sainte)
  const enemies = created.filter((c) => !c.own);
  const rid = rivalForTier[tier];
  if (rid && enemies.length) enemies[0].rival = rid;
  return created;
}

export function viewRadius(tier: number): number {
  return TIERS[Math.min(tier, TIERS.length) - 1].view;
}

// --- Décor (non sauvegardé, recalculé depuis la graine) --------------------

export interface Terrain {
  mountains: { x: number; y: number; s: number }[];
  trees: { x: number; y: number; s: number }[];
  river: { x: number; y: number }[];
  waves: { x: number; y: number; l: number }[];
}

export function genTerrain(seed: number): Terrain {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const t: Terrain = { mountains: [], trees: [], river: [], waves: [] };
  // Montagnes en chaînes
  for (let c = 0; c < 26; c++) {
    const a = rnd() * Math.PI * 2;
    const r = 320 + Math.pow(rnd(), 0.8) * (SEA_RADIUS - 500);
    let x = Math.cos(a) * r;
    let y = Math.sin(a) * r;
    const dir = rnd() * Math.PI * 2;
    const n = 3 + Math.floor(rnd() * 7);
    for (let i = 0; i < n; i++) {
      const size = 30 + rnd() * (40 + r / 40);
      t.mountains.push({ x, y, s: size });
      x += Math.cos(dir) * size * 0.9 + (rnd() - 0.5) * 30;
      y += Math.sin(dir) * size * 0.5 + (rnd() - 0.5) * 30;
    }
  }
  // Forêts
  for (let c = 0; c < 120; c++) {
    const a = rnd() * Math.PI * 2;
    const r = 150 + Math.pow(rnd(), 0.9) * (SEA_RADIUS - 300);
    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    const n = 6 + Math.floor(rnd() * 18);
    const spread = 25 + r / 30;
    for (let i = 0; i < n; i++) t.trees.push({ x: cx + (rnd() - 0.5) * spread * 2, y: cy + (rnd() - 0.5) * spread * 2, s: 5 + rnd() * 4 });
  }
  t.trees = t.trees.filter((tr) => Math.hypot(tr.x, tr.y) > 140 || tr.x < -60);
  // Rivière qui traverse la vallée en passant près du village
  const a0 = rnd() * Math.PI * 2;
  for (let i = 0; i <= 80; i++) {
    const k = i / 80;
    const along = (k - 0.5) * 2 * SEA_RADIUS;
    const wobble = Math.sin(k * 9 + rnd() * 0.3) * 120 + Math.sin(k * 23) * 40;
    const off = 300 + wobble;
    t.river.push({
      x: Math.cos(a0) * along - Math.sin(a0) * off,
      y: Math.sin(a0) * along + Math.cos(a0) * off,
    });
  }
  // Vagues de la mer
  for (let i = 0; i < 700; i++) {
    const a = rnd() * Math.PI * 2;
    const r = SEA_RADIUS + 80 + rnd() * 4200;
    t.waves.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, l: 20 + rnd() * 40 });
  }
  return t;
}
