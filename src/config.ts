// Toutes les valeurs de départ du document de conception, regroupées ici
// pour pouvoir les ajuster facilement pendant les tests.

export const PALETTE = {
  ink: '#0d0d12', // noir profond (fond, aplats)
  paper: '#e8e6e1', // blanc cassé (cadres, texte)
  grey: '#8a8a8a', // gris papier
  red: '#8b1e2d', // accent du joueur
  blue: '#6bb3d1', // accent des rivaux et de la magie
};

// --- Croyance -------------------------------------------------------------
export const B = 0.1; // croyance / seconde d'un villageois à foi pleine
export const FEAR_YIELD = 1.3; // rendement de la peur
export const BELIEVER_THRESHOLD = 0.5; // s + p >= 0,5 => croyant
export const REVOLT_FEAR = 0.5; // peur moyenne au-delà de laquelle le village se soulève
export const EROSION_PER_MIN = 0.01; // la foi sincère baisse de 1 % par minute sans carte jouée
export const PRAYER_GAIN = 0.01; // +1 % de foi sincère par prière
export const KNEEL_GAIN = 0.05;

// --- Temps ----------------------------------------------------------------
export const DAY_LENGTH = 180; // une journée complète = 3 minutes de jeu
// Découpage de la journée (fraction de 0 à 1)
export const MORNING_PRAYER_END = 0.08;
export const WORK_END = 0.6;
export const EVENING_PRAYER_END = 0.68;

// --- Population -----------------------------------------------------------
export const GROWTH_PER_MIN = 0.3; // croissance (logistique) multipliée par le bonheur
export const AGG_GROWTH_PER_MIN = 0.22; // idem pour les villages simulés en statistiques
export const MAX_SPRITES = 200; // plafond de villageois animés
export const HOME_CAP_BY_TIER = [70, 110, 150, 150, 150, 150];

// --- Cartes ---------------------------------------------------------------
export const HAND_SIZE = 3;
export const COST_GROWTH_PER_TIER = 3; // coûts × 3 à chaque palier
export const REROLL_COST_PER_TIER = 10; // relancer la main : 10 × palier

// --- Paliers --------------------------------------------------------------
export interface TierDef {
  n: number;
  name: string;
  believers: number;
  view: number; // rayon de vue maximal (unités du monde)
  unlocks: string;
}

export const TIERS: TierDef[] = [
  { n: 1, name: 'Hameau', believers: 0, view: 260, unlocks: 'main de 3 cartes, cartes de base' },
  { n: 2, name: 'Village', believers: 50, view: 480, unlocks: 'choix de cartes, bandits, sanctuaires' },
  { n: 3, name: 'Bourg', believers: 200, view: 950, unlocks: 'le bourg et les routes, yokai rival' },
  { n: 4, name: 'Vallée', believers: 1000, view: 1950, unlocks: 'première bête sacrée, guerres' },
  { n: 5, name: 'Province', believers: 5000, view: 3800, unlocks: 'kami rival, deuxième bête' },
  { n: 6, name: 'Archipel', believers: 20000, view: 7600, unlocks: 'temple bouddhiste, troisième bête' },
];

export const VICTORY_BELIEVERS = 50000; // « dieu de l'archipel » (la partie peut continuer)

export const BEAST_THRESHOLDS = [1000, 5000, 20000];

// --- Guerres --------------------------------------------------------------
export const BANDIT_INTERVAL = 300; // toutes les 5 min
export const WAR_INTERVAL = 900; // toutes les 15 min au départ
export const WAR_MIN_INTERVAL = 360;
export const MARCH_TIME = 25;
export const BATTLE_K = 0.04; // vitesse des combats (loi de Lanchester)
export const SPIRIT_BONUS = 0.01; // chaque mort au combat ajoute 0,01 à M
export const SPIRIT_CAP = 0.5;

// --- Rivaux ---------------------------------------------------------------
export const RIVAL_UNLOCK = { yokai: 200, kami: 5000, temple: 20000 } as const;

export const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
