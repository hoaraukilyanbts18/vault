// Définition des cartes. Les coûts sont ceux du premier palier : ils sont
// multipliés par 3 à chaque palier (voir Game.cardCost).

import type { Game } from './game.ts';
import type { CardCategory } from './types.ts';

export interface CardDef {
  id: string;
  name: string;
  cat: CardCategory;
  cost: number;
  cd: number; // recharge en secondes
  effect: string;
  drawback?: string;
  art: string; // illustration SVG (viewBox 0 0 100 100)
  unique?: boolean; // carte de bête sacrée
  /** Retourne une raison si la carte ne peut pas être jouée maintenant. */
  blocked?: (g: Game) => string | null;
  play: (g: Game) => void;
}

export const CATEGORY_LABEL: Record<CardCategory, string> = {
  benediction: 'Bénédiction',
  miracle: 'Miracle',
  chatiment: 'Châtiment',
  protection: 'Protection',
  inspiration: 'Inspiration',
};

export const CATEGORY_GLYPH: Record<CardCategory, string> = {
  benediction: '<circle cx="12" cy="12" r="5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  miracle: '<path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
  chatiment: '<path d="M13 2L5 14h6l-2 8 8-12h-6z"/>',
  protection: '<path d="M12 2l8 4v6c0 5-4 8-8 10-4-2-8-5-8-10V6z"/>',
  inspiration: '<path d="M4 8h16M6 8v12M18 8v12M3 5h18M9 12h6"/>',
};

const needAttack = (g: Game) => (g.activeAttack(['march', 'battle']) ? null : 'Aucun ennemi en vue');
const needAnyThreat = (g: Game) => (g.activeAttack(['warning', 'march', 'battle']) ? null : 'Aucun ennemi annoncé');

export const CARDS: Record<string, CardDef> = {
  // --- Paquet de départ (8 cartes) ---------------------------------------
  pluie: {
    id: 'pluie', name: 'Pluie sur les rizières', cat: 'benediction', cost: 25, cd: 60,
    effect: 'Bonheur +0,2 pendant 2 min.',
    art: '<path d="M24 42q0-13 13-13q4-10 15-9q12 1 14 12q12 0 12 10t-10 8H32q-8 0-8-8z"/><path d="M34 58l-4 10M46 58l-4 10M58 58l-4 10M70 58l-4 10" stroke-dasharray="3 3"/><path d="M14 80h72M22 87h56"/>',
    play: (g) => g.addMod('happy', 0.2, 120, 'Pluie sur les rizières'),
  },
  recolte: {
    id: 'recolte', name: 'Bonne récolte', cat: 'benediction', cost: 40, cd: 90,
    effect: 'Bonheur +0,3 (3 min) et foi sincère +0,03.',
    art: '<path d="M50 88V36"/><path d="M50 40q-14-6-16-22q14 4 16 22zM50 40q14-6 16-22q-14 4-16 22zM50 55q-15-4-19-19q15 2 19 19zM50 55q15-4 19-19q-15 2-19 19zM50 70q-14-3-18-16q14 1 18 16zM50 70q14-3 18-16q-14 1-18 16z"/><path d="M30 88h40"/>',
    play: (g) => {
      g.addMod('happy', 0.3, 180, 'Bonne récolte');
      g.applyFaith((f) => (f.s += 0.03));
    },
  },
  guerison: {
    id: 'guerison', name: 'Guérison', cat: 'miracle', cost: 60, cd: 120,
    effect: 'Soigne les malades. Foi sincère +0,1 pour les guéris.',
    art: '<path d="M30 70q-8-20 6-34q8-8 14 2q6-10 14-2q14 14 6 34q-8 14-20 18q-12-4-20-18z"/><path d="M50 44v28M38 58h24"/>',
    blocked: (g) => (g.hasSick() ? null : 'Personne n’est malade'),
    play: (g) => g.cure(0.1),
  },
  signe: {
    id: 'signe', name: 'Signe dans le ciel', cat: 'miracle', cost: 100, cd: 180,
    effect: 'Les villageois s’agenouillent (s +0,05). 2 voyageurs arrivent.',
    drawback: 'Les rivaux gagnent 0,01 de puissance pendant 5 min.',
    art: '<path d="M20 50q30-30 60 0q-30 30-60 0z"/><circle cx="50" cy="50" r="10"/><circle cx="50" cy="50" r="3" fill="currentColor"/><path d="M50 14v10M50 76v10M18 22l7 7M82 22l-7 7M14 50h4M82 50h4"/>',
    play: (g) => {
      g.kneel();
      g.travelers(2, 0.35);
      g.boostRivals(0.01, 300);
    },
  },
  orage: {
    id: 'orage', name: 'Orage', cat: 'chatiment', cost: 80, cd: 120,
    effect: 'Les bandits et les yokai proches fuient.',
    drawback: 'Peur +0,1 chez les témoins, foi sincère −0,03.',
    art: '<path d="M22 40q0-12 12-12q5-10 16-8q11 0 13 11q12 0 12 10t-10 7H30q-8 0-8-8z"/><path d="M52 50l-10 16h10l-6 18 16-22H52l6-12z" fill="currentColor"/>',
    blocked: (g) => (g.activeAttack(['march', 'battle'], ['bandits']) || g.s.rivals.yokai.active ? null : 'Ni bandits ni yokai'),
    play: (g) => {
      const a = g.activeAttack(['march', 'battle'], ['bandits']);
      if (a) g.repel(a, 'Les bandits fuient sous l’orage.');
      if (g.s.rivals.yokai.active) g.addMod('yokaiDown', 0.01, 180, 'Orage');
      g.applyFaith((f) => {
        f.p += 0.1;
        f.s -= 0.03;
      }, 'witnesses');
    },
  },
  brouillard: {
    id: 'brouillard', name: 'Brouillard', cat: 'protection', cost: 70, cd: 90,
    effect: 'Les attaquants avancent deux fois plus lentement pendant 30 s.',
    art: '<path d="M14 34h50M24 44h62M10 54h56M30 64h56M16 74h48" stroke-dasharray="14 6"/>',
    blocked: needAttack,
    play: (g) => g.addMod('slow', 0.5, 30, 'Brouillard'),
  },
  courage: {
    id: 'courage', name: 'Courage', cat: 'protection', cost: 50, cd: 60,
    effect: 'Les défenseurs ont +50 % de force pendant 30 s.',
    art: '<path d="M50 12v58M40 70h20M50 70v16"/><path d="M50 12l5 10v44h-10V22z"/><circle cx="50" cy="88" r="3"/>',
    blocked: needAttack,
    play: (g) => g.addMod('defense', 0.5, 30, 'Courage'),
  },
  sanctuaire: {
    id: 'sanctuaire', name: 'Sanctuaire', cat: 'inspiration', cost: 150, cd: 300,
    effect: 'Construit un sanctuaire : les prières rapportent plus.',
    drawback: 'Mobilise 3 villageois pendant 1 min.',
    art: '<path d="M16 30q34-10 68 0M22 40h56M30 30v58M70 30v58M26 50h48"/><path d="M14 27q36-12 72 0" stroke-width="5"/>',
    play: (g) => g.buildShrine(),
  },

  // --- Cartes proposées aux paliers ---------------------------------------
  lanternes: {
    id: 'lanternes', name: 'Fête des lanternes', cat: 'benediction', cost: 120, cd: 180,
    effect: 'Bonheur +0,25 pendant 3 min, foi sincère +0,02.',
    art: '<path d="M30 20v8M70 20v8M50 14v8"/><ellipse cx="30" cy="40" rx="9" ry="12"/><ellipse cx="70" cy="40" rx="9" ry="12"/><ellipse cx="50" cy="34" rx="9" ry="12"/><path d="M10 20q40 8 80 0M30 52v6M70 52v6M50 46v6"/><path d="M20 80q30-10 60 0"/>',
    play: (g) => {
      g.addMod('happy', 0.25, 180, 'Fête des lanternes');
      g.applyFaith((f) => (f.s += 0.02));
    },
  },
  offrande: {
    id: 'offrande', name: 'Offrande de riz', cat: 'benediction', cost: 30, cd: 45,
    effect: 'Bonheur +0,1 pendant 1 min, foi sincère +0,02.',
    art: '<path d="M22 56h56q-4 24-28 24T22 56z"/><path d="M30 56q4-16 20-16t20 16"/><path d="M40 46l2-4M50 42v-4M60 46l-2-4"/>',
    play: (g) => {
      g.addMod('happy', 0.1, 60, 'Offrande de riz');
      g.applyFaith((f) => (f.s += 0.02));
    },
  },
  purification: {
    id: 'purification', name: 'Purification', cat: 'miracle', cost: 90, cd: 150,
    effect: 'Rend 0,05 de foi rivale en foi sincère. Le yokai perd 0,005 de puissance.',
    art: '<circle cx="50" cy="50" r="30"/><circle cx="50" cy="50" r="18" stroke-dasharray="4 4"/><path d="M50 20v60M20 50h60"/>',
    play: (g) => {
      g.applyFaith((f) => {
        const d = Math.min(0.05, f.r);
        f.r -= d;
        f.s += d;
      });
      const y = g.s.rivals.yokai;
      if (y.active) y.power = Math.max(0, y.power - 0.005);
    },
  },
  oracle: {
    id: 'oracle', name: 'Oracle', cat: 'miracle', cost: 140, cd: 240,
    effect: 'Gain immédiat de 60 s de croyance.',
    art: '<circle cx="50" cy="44" r="20"/><path d="M30 44q20-14 40 0q-20 14-40 0z"/><circle cx="50" cy="44" r="4" fill="currentColor"/><path d="M36 76h28M40 84h20M50 64v12"/>',
    play: (g) => g.gainBelief(g.production() * 60, 'L’oracle parle'),
  },
  peur: {
    id: 'peur', name: 'Crainte sacrée', cat: 'chatiment', cost: 70, cd: 120,
    effect: 'Peur +0,08 dans tout le territoire.',
    drawback: 'Bonheur −0,05 pendant 3 min. Attention à la révolte.',
    art: '<path d="M30 30q20-16 40 0q8 20-4 36q-16 16-32 0q-12-16-4-36z"/><path d="M38 44l6 4M62 44l-6 4M40 62q10-6 20 0"/>',
    play: (g) => {
      g.applyFaith((f) => (f.p += 0.08));
      g.addMod('happy', -0.05, 180, 'Crainte sacrée');
    },
  },
  foudre: {
    id: 'foudre', name: 'Foudre divine', cat: 'chatiment', cost: 110, cd: 150,
    effect: 'Les attaquants perdent 30 % de leur force.',
    drawback: 'Peur +0,05 chez les témoins.',
    art: '<path d="M56 10L34 52h16L40 90l28-46H52l10-34z" fill="currentColor"/>',
    blocked: needAttack,
    play: (g) => {
      const a = g.activeAttack(['march', 'battle']);
      if (a) a.A *= 0.7;
      g.applyFaith((f) => (f.p += 0.05), 'witnesses');
    },
  },
  mur: {
    id: 'mur', name: 'Mur d’esprits', cat: 'protection', cost: 100, cd: 120,
    effect: 'Les défenseurs ont +100 % de force pendant 20 s.',
    art: '<path d="M16 80V40M32 80V30M50 80V24M68 80V30M84 80V40"/><path d="M10 80h80"/><circle cx="32" cy="24" r="4"/><circle cx="50" cy="18" r="4"/><circle cx="68" cy="24" r="4"/>',
    blocked: needAttack,
    play: (g) => g.addMod('defense', 1, 20, 'Mur d’esprits'),
  },
  presage: {
    id: 'presage', name: 'Présage', cat: 'protection', cost: 60, cd: 90,
    effect: 'Repousse une attaque annoncée de 60 s.',
    blocked: needAnyThreat,
    art: '<path d="M20 60q10-20 30-20t30 20"/><path d="M34 40l-6-10M50 36V24M66 40l6-10"/><path d="M30 70h40" stroke-dasharray="4 4"/>',
    play: (g) => {
      const a = g.activeAttack(['warning', 'march']);
      if (a) {
        if (a.phase === 'warning') a.timer += 60;
        else a.progress = Math.max(0, a.progress - 0.6);
        g.log('Un présage retarde l’ennemi.', 'good');
      }
    },
  },
  pelerins: {
    id: 'pelerins', name: 'Appel aux pèlerins', cat: 'inspiration', cost: 110, cd: 180,
    effect: '5 voyageurs arrivent, déjà croyants (s = 0,35).',
    art: '<path d="M30 30v50M30 30l-6 10M50 30v50M70 30v50"/><circle cx="30" cy="22" r="5"/><circle cx="50" cy="22" r="5"/><circle cx="70" cy="22" r="5"/><path d="M14 84h72"/>',
    play: (g) => g.travelers(5, 0.35),
  },
  pretre: {
    id: 'pretre', name: 'Prêtre itinérant', cat: 'inspiration', cost: 130, cd: 200,
    effect: 'Les prières rapportent deux fois plus pendant 3 min.',
    art: '<circle cx="50" cy="22" r="7"/><path d="M50 30l-16 50h32z"/><path d="M68 20v64"/><circle cx="68" cy="18" r="3"/>',
    play: (g) => g.addMod('prayer', 1, 180, 'Prêtre itinérant'),
  },

  // --- Cartes uniques des bêtes sacrées ----------------------------------
  illusion: {
    id: 'illusion', name: 'Illusion', cat: 'miracle', cost: 90, cd: 120, unique: true,
    effect: 'Les ennemis hésitent 20 s (ils n’avancent ni ne combattent).',
    blocked: needAttack,
    art: '<path d="M20 50q30-30 60 0q-30 30-60 0z" stroke-dasharray="5 4"/><path d="M30 50q20-18 40 0q-20 18-40 0z"/>',
    play: (g) => g.addMod('hesitate', 1, 20, 'Illusion'),
  },
  foretvive: {
    id: 'foretvive', name: 'Forêt vive', cat: 'benediction', cost: 100, cd: 150, unique: true,
    effect: 'Récolte doublée 2 min : bonheur +0,25.',
    art: '<path d="M30 80V50M30 30l-14 24h28zM70 80V44M70 20l-16 28h32zM50 84V60M50 44l-10 18h20z"/>',
    play: (g) => g.addMod('happy', 0.25, 120, 'Forêt vive'),
  },
  longuevie: {
    id: 'longuevie', name: 'Longue vie', cat: 'miracle', cost: 120, cd: 240, unique: true,
    effect: 'Les malades guérissent, et personne ne tombe malade pendant 5 min.',
    art: '<path d="M20 70q30-50 60 0"/><path d="M50 20v60M36 34q14 10 28 0"/>',
    play: (g) => {
      g.cure(0.05);
      g.addMod('immune', 1, 300, 'Longue vie');
    },
  },
  rugissement: {
    id: 'rugissement', name: 'Rugissement', cat: 'chatiment', cost: 110, cd: 150, unique: true,
    effect: 'Les ennemis visibles fuient.',
    blocked: needAttack,
    art: '<path d="M20 50h14M24 34l10 8M24 66l10-8"/><path d="M44 30q30 20 0 40" /><path d="M56 22q40 28 0 56"/>',
    play: (g) => {
      const a = g.activeAttack(['march', 'battle']);
      if (a) g.repel(a, 'Le rugissement du loup met l’ennemi en fuite.');
    },
  },
  crue: {
    id: 'crue', name: 'Crue', cat: 'chatiment', cost: 130, cd: 180, unique: true,
    effect: 'Inonde l’ennemi : attaquants −50 %, ou un village ennemi perd 20 % de ses habitants.',
    blocked: (g) => (g.activeAttack(['march', 'battle']) || g.enemies().length ? null : 'Aucun ennemi'),
    art: '<path d="M10 40q10-8 20 0t20 0t20 0t20 0M10 56q10-8 20 0t20 0t20 0t20 0M10 72q10-8 20 0t20 0t20 0t20 0"/>',
    play: (g) => {
      const a = g.activeAttack(['march', 'battle']);
      if (a) {
        a.A *= 0.5;
        return;
      }
      const e = g.enemies()[0];
      if (e) {
        e.pop = Math.round(e.pop * 0.8);
        g.log(`La crue ravage ${e.name}.`, 'good');
      }
    },
  },
};

export const STARTING_DECK = ['pluie', 'recolte', 'guerison', 'signe', 'orage', 'brouillard', 'courage', 'sanctuaire'];

export const TIER_POOL = [
  'lanternes', 'offrande', 'purification', 'oracle', 'peur', 'foudre', 'mur', 'presage', 'pelerins', 'pretre',
  'pluie', 'recolte', 'courage', 'sanctuaire', 'signe',
];
