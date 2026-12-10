export type RivalId = 'yokai' | 'kami' | 'temple';
export type BeastId = 'kitsune' | 'cerf' | 'grue' | 'loup' | 'koi';
export type CardCategory = 'benediction' | 'miracle' | 'chatiment' | 'protection' | 'inspiration';
export type VState = 'work' | 'pray' | 'sleep' | 'kneel' | 'flee' | 'fight' | 'sick' | 'build' | 'idle';

/** Les trois valeurs de foi (+ bonheur) portées par un villageois ou un village. */
export interface Faith {
  s: number; // foi sincère
  p: number; // foi par peur
  r: number; // foi donnée aux rivaux
  h: number; // bonheur
}

export interface Villager extends Faith {
  id: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  hOff: number; // humeur personnelle (écart au bonheur du village)
  state: VState;
  timer: number; // durée restante d'un état forcé (s'agenouiller, fuir...)
  sickUntil: number;
  prayedKey: number; // dernière fenêtre de prière honorée
  dwell: number;
  houseX: number;
  houseY: number;
  workX: number;
  workY: number;
  speed: number;
  anim: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
}

export interface Settlement extends Faith {
  id: number;
  name: string;
  x: number;
  y: number;
  radius: number;
  kind: 'home' | 'hamlet' | 'town' | 'village' | 'city' | 'island';
  own: boolean; // false = village ennemi
  rival?: RivalId; // village ennemi voué à un rival (guerre sainte)
  pop: number;
  cap: number;
  sick: number; // fraction de malades
  sickUntil: number;
  revoltUntil: number;
  revoltCooldown: number;
  ruinsUntil: number;
  houses: Rect[];
  fields: Rect[];
  tier: number;
}

export interface Shrine {
  x: number;
  y: number;
  settlementId: number;
  builtAt: number;
}

export interface CardInstance {
  uid: number;
  defId: string;
  where: 'deck' | 'hand' | 'cooldown';
  cd: number; // recharge restante
  slot: number; // position dans la main
}

export interface Rival {
  id: RivalId;
  active: boolean;
  power: number;
  status: 'hostile' | 'tamed' | 'allied' | 'coexist';
  since: number;
  domain?: string;
  boosts: { amount: number; until: number }[];
}

export interface Beast {
  id: BeastId;
  x: number;
  y: number;
  tx: number;
  ty: number;
  since: number;
  injuredUntil: number;
  nextTraveler: number;
  dragon: boolean;
}

export type AttackKind = 'bandits' | 'neighbor' | 'holy';

export interface Attack {
  id: number;
  kind: AttackKind;
  phase: 'warning' | 'march' | 'battle';
  timer: number;
  warnDuration: number;
  fromX: number;
  fromY: number;
  targetId: number;
  sourceId?: number;
  rival?: RivalId;
  progress: number;
  A: number; // force des attaquants
  A0: number;
  D: number; // force des défenseurs
  D0: number;
}

export type ModKind = 'happy' | 'defense' | 'slow' | 'hesitate' | 'prayer' | 'immune' | 'yokaiDown' | 'noProd';

export interface Modifier {
  kind: ModKind;
  amount: number;
  until: number;
  label: string;
  targetId?: number; // undefined = tout le territoire
}

export type Choice =
  | { type: 'tierCard'; options: string[]; tier: number }
  | { type: 'beast'; options: BeastId[] }
  | { type: 'fate'; settlementId: number; kind: AttackKind }
  | { type: 'victory' };

export interface LogEntry {
  t: number;
  text: string;
  tone: 'info' | 'good' | 'bad' | 'rival';
}

export interface GameState {
  version: number;
  seed: number;
  time: number;
  belief: number;
  totalBelief: number;
  maxBelievers: number;
  tier: number;
  villagers: Villager[];
  settlements: Settlement[];
  shrines: Shrine[];
  cards: CardInstance[];
  nextUid: number;
  nextId: number;
  rivals: Record<RivalId, Rival>;
  templeBonus: number; // revers du renard blanc
  beasts: Beast[];
  beastsOffered: number;
  attacks: Attack[];
  nextBanditAt: number;
  nextWarAt: number;
  warCount: number;
  modifiers: Modifier[];
  lastCardAt: number;
  spirits: number;
  growthAcc: number;
  nextEpidemicAt: number;
  prayerKey: number;
  log: LogEntry[];
  choices: Choice[];
  stats: { cardsPlayed: number; won: number; lost: number; dead: number; conquered: number };
  won: boolean;
}
