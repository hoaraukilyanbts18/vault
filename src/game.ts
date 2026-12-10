// Le cœur du jeu : toute la simulation, sans aucun code d'affichage.
// (On peut donc la faire tourner dans Node pour équilibrer : voir scripts/sim.ts.)

import * as C from './config.ts';
import { BEASTS, BEAST_IDS } from './beasts.ts';
import { CARDS, STARTING_DECK, TIER_POOL, type CardDef } from './cards.ts';
import type {
  Attack, AttackKind, BeastId, CardInstance, Choice, Faith, GameState, LogEntry, ModKind, RivalId, Settlement, Villager,
} from './types.ts';
import { approach, clamp, dist, normalizeFaith, pick, range, shuffle } from './util.ts';
import { genTerrain, makeVillager, newGameState, unlockRegion, type Terrain } from './world.ts';

interface FaithCtx {
  erosion: number; // par seconde, relatif
  theft: number; // somme des puissances rivales hostiles, par seconde
  rDecay: number;
  pDecay: number;
  pGain: number;
  sCap: number;
}

export const RIVAL_NAMES: Record<RivalId, string> = {
  yokai: 'Le yokai',
  kami: 'Le kami rival',
  temple: 'Le temple bouddhiste',
};

export class Game {
  s: GameState;
  terrain: Terrain;
  onLog: ((e: LogEntry) => void) | null = null;
  private prodCache = 0;

  constructor(state?: GameState) {
    this.s = state ?? newGameState();
    this.terrain = genTerrain(this.s.seed);
    if (!state) {
      for (const id of STARTING_DECK) this.addCard(id);
      this.refillHand();
      this.log('Un petit dieu s’éveille au-dessus de Kawamura. Dix villageois murmurent votre nom.');
    }
  }

  // --- Accès pratiques ---------------------------------------------------
  get t() {
    return this.s.time;
  }
  home(): Settlement {
    return this.s.settlements[0];
  }
  own(): Settlement[] {
    return this.s.settlements.filter((x) => x.own);
  }
  enemies(): Settlement[] {
    return this.s.settlements.filter((x) => !x.own);
  }
  settlement(id: number): Settlement | undefined {
    return this.s.settlements.find((x) => x.id === id);
  }
  log(text: string, tone: LogEntry['tone'] = 'info') {
    const e = { t: this.s.time, text, tone };
    this.s.log.push(e);
    if (this.s.log.length > 120) this.s.log.shift();
    this.onLog?.(e);
  }
  grade(): number {
    return this.s.tier <= 2 ? 1 : this.s.tier <= 4 ? 2 : 3;
  }
  gradeName(): string {
    return ['paysans à la fourche', 'ashigaru', 'samouraïs'][this.grade() - 1];
  }
  dayPhase(): number {
    return (this.s.time % C.DAY_LENGTH) / C.DAY_LENGTH;
  }

  // --- Modificateurs temporaires ----------------------------------------
  addMod(kind: ModKind, amount: number, dur: number, label: string, targetId?: number) {
    this.s.modifiers.push({ kind, amount, until: this.s.time + dur, label, targetId });
  }
  modSum(kind: ModKind, targetId?: number): number {
    let v = 0;
    for (const m of this.s.modifiers) if (m.kind === kind && (m.targetId === undefined || m.targetId === targetId)) v += m.amount;
    return v;
  }
  hasMod(kind: ModKind): boolean {
    return this.s.modifiers.some((m) => m.kind === kind);
  }

  // --- Bêtes ---------------------------------------------------------------
  beast(id: BeastId) {
    return this.s.beasts.find((b) => b.id === id);
  }
  koiBonus(): number {
    const k = this.beast('koi');
    if (!k) return 0;
    return Math.min(0.5, 0.05 + 0.05 * Math.floor((this.s.time - k.since) / 300));
  }

  // --- Multiplicateur M ---------------------------------------------------
  multiplierParts(): { label: string; v: number }[] {
    const parts: { label: string; v: number }[] = [];
    if (this.beast('kitsune')) parts.push({ label: 'Renard blanc', v: 0.15 });
    if (this.beast('grue')) parts.push({ label: 'Grue', v: 0.05 });
    if (this.beast('koi')) parts.push({ label: this.beast('koi')!.dragon ? 'Dragon (ex-koï)' : 'Carpe koï', v: this.koiBonus() });
    const extraShrines = this.s.shrines.length - 1;
    if (extraShrines > 0) parts.push({ label: `Sanctuaires (${extraShrines})`, v: extraShrines * 0.03 });
    if (this.s.spirits > 0) parts.push({ label: `Esprits protecteurs (${this.s.spirits})`, v: Math.min(C.SPIRIT_CAP, this.s.spirits * C.SPIRIT_BONUS) });
    if (this.s.rivals.yokai.status === 'tamed' && this.s.rivals.yokai.active) parts.push({ label: 'Yokai apprivoisé', v: 0.05 });
    return parts;
  }
  multiplier(): number {
    return 1 + this.multiplierParts().reduce((a, p) => a + p.v, 0);
  }

  // --- Bonheur -------------------------------------------------------------
  happinessTarget(st: Settlement): number {
    let h = 0.5 + this.modSum('happy', st.id);
    const cerf = this.beast('cerf');
    if (cerf && cerf.injuredUntil <= this.s.time) h += 0.1;
    if (this.s.rivals.temple.status === 'coexist' && this.s.rivals.temple.active) h += 0.1;
    if (st.ruinsUntil > this.s.time) h -= 0.2;
    h -= st.sick * 0.3;
    return clamp(h);
  }

  // --- Rivaux --------------------------------------------------------------
  rivalPower(id: RivalId): number {
    const r = this.s.rivals[id];
    if (!r.active) return 0;
    let p = r.power + r.boosts.reduce((a, b) => a + b.amount, 0);
    if (id === 'yokai') {
      p -= this.modSum('yokaiDown');
      if (this.beast('loup')) p *= 0.5;
    }
    if (id === 'temple') p += this.s.templeBonus;
    return clamp(p, 0, 0.08);
  }
  hostileRivals(): RivalId[] {
    return (['yokai', 'kami', 'temple'] as RivalId[]).filter((id) => this.s.rivals[id].active && this.s.rivals[id].status === 'hostile');
  }

  private faithCtx(): FaithCtx {
    const noCard = this.s.time - this.s.lastCardAt > 60;
    const hostile = this.hostileRivals();
    return {
      erosion: noCard ? (C.EROSION_PER_MIN / 60) * (this.beast('grue') ? 0.5 : 1) : 0,
      theft: hostile.reduce((a, id) => a + this.rivalPower(id), 0) / 60,
      rDecay: (hostile.length ? 0.002 : 0.02) / 60,
      pDecay: 0.005 / 60,
      pGain: this.beast('loup') ? 0.01 / 60 : 0,
      sCap: this.s.rivals.temple.status === 'coexist' && this.s.rivals.temple.active ? 0.8 : 1,
    };
  }

  /** Évolution continue de la foi : érosion, vol des rivaux, oubli de la peur. */
  private evolve(f: Faith, dt: number, hTarget: number, c: FaithCtx) {
    f.h = approach(f.h, hTarget, 0.02 * dt);
    f.s -= f.s * c.erosion * dt;
    const stolen = c.theft * (1 - f.h) * f.s * dt;
    f.s -= stolen;
    f.r += stolen;
    f.r -= f.r * c.rDecay * dt;
    f.p += -f.p * c.pDecay * dt + c.pGain * dt;
    normalizeFaith(f, c.sCap);
  }

  prayerMult(): number {
    return 1 + 0.5 * (this.s.shrines.length - 1) + this.modSum('prayer');
  }

  // --- Production de croyance : P = M × Σ b (s + 1,3 p) -------------------
  settlementRaw(st: Settlement): number {
    if (!st.own || st.revoltUntil > this.s.time) return 0;
    const ally = this.s.rivals.kami.active && this.s.rivals.kami.status === 'allied' ? 0.5 : 0;
    if (st.kind === 'home') {
      let sum = 0;
      for (const v of this.s.villagers) if (v.state !== 'build') sum += C.B * (v.s + C.FEAR_YIELD * v.p + ally * v.r);
      return sum;
    }
    return st.pop * C.B * (st.s + C.FEAR_YIELD * st.p + ally * st.r);
  }
  production(): number {
    let sum = 0;
    for (const st of this.s.settlements) sum += this.settlementRaw(st);
    return sum * this.multiplier();
  }
  lastProduction(): number {
    return this.prodCache;
  }
  believersOf(st: Settlement): number {
    if (!st.own) return 0;
    if (st.kind === 'home') return this.s.villagers.filter((v) => v.s + v.p >= C.BELIEVER_THRESHOLD).length;
    return Math.floor(st.pop * clamp((st.s + st.p - 0.3) / 0.4));
  }
  believers(): number {
    return this.s.settlements.reduce((a, st) => a + this.believersOf(st), 0);
  }
  population(): number {
    return this.s.settlements.reduce((a, st) => a + (st.own ? Math.floor(st.pop) : 0), 0);
  }

  // ========================================================================
  // Boucle de simulation
  // ========================================================================
  tick(dt: number) {
    const s = this.s;
    s.time += dt;
    s.modifiers = s.modifiers.filter((m) => m.until > s.time);
    for (const r of Object.values(s.rivals)) r.boosts = r.boosts.filter((b) => b.until > s.time);

    const ctx = this.faithCtx();
    this.updateHome(dt, ctx);
    this.updateSettlements(dt, ctx);
    this.aggregatePrayers();

    const P = this.production();
    this.prodCache = P;
    s.belief += P * dt;
    s.totalBelief += P * dt;
    const bel = this.believers();
    if (bel > s.maxBelievers) s.maxBelievers = bel;

    this.updateRivals(dt);
    this.checkTier();
    this.updateBeasts(dt);
    this.updateWar(dt);
    this.updateEpidemics();
    this.updateRevolts();
    this.updateCards(dt);

    if (!s.won && s.maxBelievers >= C.VICTORY_BELIEVERS) {
      s.won = true;
      s.choices.push({ type: 'victory' });
      this.log('Toutes les îles prient votre nom. Vous êtes le dieu de l’archipel.', 'good');
    }
  }

  // --- Villageois du village de départ (machines à états) ----------------
  private updateHome(dt: number, ctx: FaithCtx) {
    const s = this.s;
    const home = this.home();
    const t = s.time;
    const phase = this.dayPhase();
    const dayIdx = Math.floor(t / C.DAY_LENGTH);
    const slot = phase < C.MORNING_PRAYER_END ? 'pray' : phase < C.WORK_END ? 'work' : phase < C.EVENING_PRAYER_END ? 'pray' : 'sleep';
    const prayKey = dayIdx * 2 + (phase < C.MORNING_PRAYER_END ? 0 : 1);
    const hT = this.happinessTarget(home);
    const pm = this.prayerMult();
    const battle = s.attacks.find((a) => a.targetId === 0 && a.phase === 'battle');
    const battlePt = battle ? this.attackFront(battle) : null;
    const shrines = s.shrines.filter((x) => x.settlementId === 0);
    const revolt = home.revoltUntil > t;

    let sick = 0;
    let ss = 0;
    let sp = 0;
    let sr = 0;
    let sh = 0;
    for (const v of s.villagers) {
      if (v.sickUntil > 0 && v.sickUntil <= t) v.sickUntil = 0;
      const isSick = v.sickUntil > t;
      if (isSick) sick++;

      if (v.timer > 0) {
        v.timer -= dt;
        if (v.timer <= 0) v.state = 'idle';
      }
      if (v.timer <= 0) {
        const prev = v.state;
        if (battlePt && !isSick && v.id % 2 === 0) v.state = 'fight';
        else if (isSick) v.state = 'sick';
        else if (revolt) v.state = 'idle';
        else if (slot === 'pray' && v.s + v.p > 0.15) v.state = 'pray';
        else if (slot === 'work' || slot === 'pray') v.state = 'work';
        else v.state = 'sleep';
        if (prev !== v.state) this.retarget(v, shrines, battlePt);
      }
      if (v.state === 'fight' && battlePt) {
        v.tx = battlePt.x + ((v.id * 7) % 17) - 8;
        v.ty = battlePt.y + ((v.id * 13) % 17) - 8;
      }

      // Déplacement
      const dx = v.tx - v.x;
      const dy = v.ty - v.y;
      const d = Math.hypot(dx, dy);
      const spd = v.speed * (v.state === 'flee' ? 1.9 : v.state === 'fight' ? 1.5 : v.state === 'sick' ? 0.5 : revolt ? 1.6 : 1);
      if (d > 0.5 && v.state !== 'kneel') {
        const k = Math.min(1, (spd * dt) / d);
        v.x += dx * k;
        v.y += dy * k;
        v.anim += dt * spd * 0.6;
      } else if (v.state === 'work' || v.state === 'idle') {
        // petite flânerie autour du point de travail / de la maison
        if (Math.random() < dt * 0.4) {
          const bx = v.state === 'work' ? v.workX : v.houseX;
          const by = v.state === 'work' ? v.workY : v.houseY;
          v.tx = bx + range(-7, 7) * (revolt ? 5 : 1);
          v.ty = by + range(-6, 6) * (revolt ? 5 : 1);
        }
      }

      // Prière au sanctuaire
      if (v.state === 'pray' && d < 3) {
        v.dwell += dt;
        if (v.dwell > 3 && v.prayedKey !== prayKey) {
          v.s += C.PRAYER_GAIN * pm;
          v.prayedKey = prayKey;
        }
      } else v.dwell = 0;

      // Les villageois s'inclinent au passage d'une bête sacrée
      if ((v.state === 'work' || v.state === 'idle') && Math.random() < dt * 0.25) {
        for (const b of s.beasts) {
          if (dist(b.x, b.y, v.x, v.y) < 22) {
            v.state = 'kneel';
            v.timer = 2;
            v.s += 0.002;
            break;
          }
        }
      }

      this.evolve(v, dt, clamp(hT + v.hOff - (isSick ? 0.25 : 0)), ctx);
      ss += v.s;
      sp += v.p;
      sr += v.r;
      sh += v.h;
    }
    const n = s.villagers.length;
    home.pop = n;
    if (n > 0) {
      home.s = ss / n;
      home.p = sp / n;
      home.r = sr / n;
      home.h = sh / n;
      home.sick = sick / n;
    }
    // Croissance logistique
    s.growthAcc += n * (C.GROWTH_PER_MIN / 60) * dt * home.h * Math.max(0, 1 - n / home.cap);
    if (n < 3) s.growthAcc += 0.02 * dt;
    while (s.growthAcc >= 1) {
      s.growthAcc -= 1;
      this.addVillager(home.s * 0.9, home.p * 0.5);
    }
  }

  private retarget(v: Villager, shrines: { x: number; y: number }[], battlePt: { x: number; y: number } | null) {
    switch (v.state) {
      case 'work':
        v.tx = v.workX;
        v.ty = v.workY;
        break;
      case 'pray': {
        const sh = shrines[v.id % Math.max(1, shrines.length)] ?? { x: -8, y: -62 };
        const a = (v.id * 2.39996) % (Math.PI * 2);
        const r = 9 + (v.id % 3) * 4;
        v.tx = sh.x + Math.cos(a) * r;
        v.ty = sh.y + 10 + Math.abs(Math.sin(a)) * r;
        break;
      }
      case 'fight':
        if (battlePt) {
          v.tx = battlePt.x;
          v.ty = battlePt.y;
        }
        break;
      default:
        v.tx = v.houseX + range(-3, 3);
        v.ty = v.houseY + range(-3, 3);
    }
  }

  addVillager(sv: number, pv: number, fromEdge = false): boolean {
    const s = this.s;
    if (s.villagers.length >= Math.min(C.MAX_SPRITES, this.home().cap + 15)) {
      const others = this.own().filter((x) => x.kind !== 'home' && x.pop < x.cap);
      if (!others.length) return false;
      this.addPop(pick(others), 1, sv, pv);
      return true;
    }
    const v = makeVillager(s, sv, pv);
    if (fromEdge) {
      const a = Math.random() * Math.PI * 2;
      v.x = Math.cos(a) * 220;
      v.y = Math.sin(a) * 180;
    }
    s.villagers.push(v);
    return true;
  }

  addPop(st: Settlement, n: number, sv: number, pv: number) {
    const tot = st.pop + n;
    st.s = (st.s * st.pop + sv * n) / tot;
    st.p = (st.p * st.pop + pv * n) / tot;
    st.r = (st.r * st.pop) / tot;
    st.pop = tot;
  }

  // --- Villages simulés en statistiques ------------------------------------
  private updateSettlements(dt: number, ctx: FaithCtx) {
    const t = this.s.time;
    for (const st of this.s.settlements) {
      if (st.kind === 'home') continue;
      if (!st.own) {
        st.pop += st.pop * (0.05 / 60) * dt * Math.max(0, 1 - st.pop / st.cap);
        continue;
      }
      if (st.sickUntil <= t) st.sick = 0;
      this.evolve(st, dt, this.happinessTarget(st), ctx);
      // Les fidèles du dieu font connaître son nom (diffusion de la foi)
      const room = Math.max(0, 1 - st.s - st.p - st.r);
      st.s += (0.06 / 60) * dt * st.h * room;
      normalizeFaith(st, ctx.sCap);
      st.pop += st.pop * (C.AGG_GROWTH_PER_MIN / 60) * dt * st.h * Math.max(0, 1 - st.pop / st.cap);
    }
  }

  private aggregatePrayers() {
    const phase = this.dayPhase();
    const inPrayer = phase < C.MORNING_PRAYER_END || (phase >= C.WORK_END && phase < C.EVENING_PRAYER_END);
    if (!inPrayer) return;
    const key = Math.floor(this.s.time / C.DAY_LENGTH) * 2 + (phase < C.MORNING_PRAYER_END ? 0 : 1);
    if (key === this.s.prayerKey) return;
    this.s.prayerKey = key;
    const pm = this.prayerMult();
    for (const st of this.own()) {
      if (st.kind === 'home') continue;
      st.s += C.PRAYER_GAIN * pm * (st.s + st.p > 0.15 ? 1 : 0.3);
      normalizeFaith(st);
    }
  }

  // --- Paliers -------------------------------------------------------------
  private checkTier() {
    const s = this.s;
    while (s.tier < C.TIERS.length && s.maxBelievers >= C.TIERS[s.tier].believers) {
      s.tier++;
      const def = C.TIERS[s.tier - 1];
      this.home().cap = C.HOME_CAP_BY_TIER[s.tier - 1];
      const created = unlockRegion(s, s.tier);
      this.log(`Palier ${C.ROMAN[s.tier]} — ${def.name}. La vue s’élargit : ${def.unlocks}.`, 'good');
      const own = created.filter((c) => c.own).map((c) => c.name);
      const foes = created.filter((c) => !c.own).map((c) => c.name);
      if (own.length) this.log(`Nouveaux villages à convertir : ${own.join(', ')}.`);
      if (foes.length) this.log(`Villages hostiles : ${foes.join(', ')}.`, 'bad');
      s.choices.push({ type: 'tierCard', options: this.drawTierOptions(), tier: s.tier });
      if (s.tier === 2) {
        s.nextBanditAt = s.time + 240;
        s.nextEpidemicAt = s.time + range(420, 640);
      }
      if (s.tier === 4) s.nextWarAt = s.time + 420;
    }
  }

  private drawTierOptions(): string[] {
    const owned = new Set(this.s.cards.map((c) => c.defId));
    const pool = shuffle([...new Set(TIER_POOL)]);
    pool.sort((a, b) => Number(owned.has(a)) - Number(owned.has(b)));
    return pool.slice(0, 3);
  }

  // --- Bêtes sacrées -------------------------------------------------------
  private updateBeasts(dt: number) {
    const s = this.s;
    if (s.beastsOffered < C.BEAST_THRESHOLDS.length && s.maxBelievers >= C.BEAST_THRESHOLDS[s.beastsOffered]) {
      s.beastsOffered++;
      const owned = new Set(s.beasts.map((b) => b.id));
      const options = shuffle(BEAST_IDS.filter((id) => !owned.has(id))).slice(0, 3);
      s.choices.push({ type: 'beast', options });
      this.log('Un sanctuaire se met à luire. Une bête sacrée attend votre appel.', 'good');
    }
    for (const b of s.beasts) {
      const d = dist(b.x, b.y, b.tx, b.ty);
      if (d < 2) {
        const a = Math.random() * Math.PI * 2;
        const r = range(20, 85);
        b.tx = Math.cos(a) * r;
        b.ty = Math.sin(a) * r * 0.8;
      } else {
        const k = Math.min(1, (7 * dt) / d);
        b.x += (b.tx - b.x) * k;
        b.y += (b.ty - b.y) * k;
      }
      if (b.id === 'kitsune' && s.time >= b.nextTraveler) {
        b.nextTraveler = s.time + 60;
        this.addVillager(0.3, 0, true);
      }
      if (b.id === 'koi' && !b.dragon && this.koiBonus() >= 0.5) {
        b.dragon = true;
        this.log('La carpe koï a remonté la cascade : elle devient dragon !', 'good');
      }
    }
  }

  // --- Rivaux --------------------------------------------------------------
  private updateRivals(dt: number) {
    const s = this.s;
    for (const id of ['yokai', 'kami', 'temple'] as RivalId[]) {
      const r = s.rivals[id];
      if (!r.active && s.maxBelievers >= C.RIVAL_UNLOCK[id]) {
        r.active = true;
        r.since = s.time;
        const intro: Record<RivalId, string> = {
          yokai: 'Des lieux se mettent à hanter les nuits : un yokai vole des fidèles par la peur.',
          kami: `Un kami rival s’éveille : il règne sur ${r.domain} et attire ceux qui en vivent.`,
          temple: 'Un temple bouddhiste ouvre ses portes : il offre la paix sans miracle.',
        };
        this.log(intro[id], 'rival');
      }
      if (id === 'yokai' && r.active && r.status === 'hostile') r.power = Math.min(0.05, r.power + (0.002 / 300) * dt);
    }
  }

  exorciseCost() {
    return Math.round(40 * this.costMult());
  }
  tameCost() {
    return Math.round(250 * this.costMult());
  }
  exorcise(): boolean {
    const y = this.s.rivals.yokai;
    if (!y.active || y.status !== 'hostile' || this.s.belief < this.exorciseCost()) return false;
    this.s.belief -= this.exorciseCost();
    y.power = Math.max(0, y.power - 0.01);
    this.log('Exorcisme : le yokai recule (puissance −0,01).', 'good');
    return true;
  }
  tameYokai(): boolean {
    const y = this.s.rivals.yokai;
    if (!y.active || y.status !== 'hostile' || y.power > 0.006 || this.s.belief < this.tameCost()) return false;
    this.s.belief -= this.tameCost();
    y.status = 'tamed';
    this.log('Le yokai est apprivoisé : il garde désormais vos villages (M +0,05).', 'good');
    return true;
  }
  allyKami() {
    const k = this.s.rivals.kami;
    if (!k.active || k.status !== 'hostile') return;
    k.status = 'allied';
    this.log(`Alliance avec le kami de ${k.domain} : il ne vole plus, et vous partagez sa foi (50 %).`, 'rival');
  }
  coexistTemple() {
    const t = this.s.rivals.temple;
    if (!t.active || t.status !== 'hostile') return;
    t.status = 'coexist';
    this.log('Vous coexistez avec le temple : le transfert s’arrête, le bonheur gagne 0,1, la foi sincère plafonne à 0,8.', 'rival');
  }
  attackTemple() {
    if (!this.s.rivals.temple.active) return;
    this.applyFaith((f) => (f.s -= 0.1));
    this.log('Vous frappez le temple. Rien ne tombe, mais vos fidèles ont vu : foi sincère −0,1.', 'bad');
  }

  // --- Guerres et bandits --------------------------------------------------
  defenseOf(st: Settlement): number {
    const g = this.grade();
    if (st.kind === 'home') return Math.max(1, this.s.villagers.filter((v) => v.sickUntil <= this.s.time).length * 0.5 * g);
    return Math.max(1, st.pop * (1 - st.sick) * 0.25 * g);
  }

  attackPos(a: Attack): { x: number; y: number } {
    const tg = this.settlement(a.targetId);
    if (!tg) return { x: a.fromX, y: a.fromY };
    const f = this.attackFront(a);
    const k = a.phase === 'warning' ? 0 : a.phase === 'march' ? a.progress : 1;
    return { x: a.fromX + (f.x - a.fromX) * k, y: a.fromY + (f.y - a.fromY) * k };
  }

  /** Point où l'ennemi rencontre les défenseurs (au bord du village). */
  attackFront(a: Attack): { x: number; y: number } {
    const tg = this.settlement(a.targetId)!;
    const ang = Math.atan2(a.fromY - tg.y, a.fromX - tg.x);
    const r = tg.radius * 0.9;
    return { x: tg.x + Math.cos(ang) * r, y: tg.y + Math.sin(ang) * r };
  }

  private updateWar(dt: number) {
    const s = this.s;
    if (s.tier >= 2 && s.time >= s.nextBanditAt) {
      if (!s.attacks.some((a) => a.kind === 'bandits')) this.spawnBandits();
      s.nextBanditAt = s.time + C.BANDIT_INTERVAL * (this.beast('loup') ? 2 : 1);
    }
    if (s.tier >= 4 && s.time >= s.nextWarAt) {
      const foes = this.enemies().filter((e) => !s.attacks.some((a) => a.sourceId === e.id));
      if (foes.length) this.spawnWar(pick(foes));
      s.warCount++;
      s.nextWarAt = s.time + Math.max(C.WAR_MIN_INTERVAL, C.WAR_INTERVAL * Math.pow(0.9, s.warCount));
    }
    for (const a of [...s.attacks]) this.updateAttack(a, dt);
  }

  private spawnBandits() {
    const near = this.own().filter((x) => Math.hypot(x.x, x.y) < 900 && x.pop >= 3);
    const target = Math.random() < 0.5 || near.length === 0 ? this.home() : pick(near);
    const ang = Math.random() * Math.PI * 2;
    const r = target.radius + 260;
    const A0 = Math.max(3, this.defenseOf(target) * range(0.55, 1.15));
    const warn = range(30, 60);
    this.s.attacks.push({
      id: this.s.nextId++, kind: 'bandits', phase: 'warning', timer: warn, warnDuration: warn,
      fromX: target.x + Math.cos(ang) * r, fromY: target.y + Math.sin(ang) * r,
      targetId: target.id, progress: 0, A: A0, A0, D: 0, D0: 0,
    });
    this.log(`De la fumée à l’horizon : des bandits approchent de ${target.name}.`, 'bad');
  }

  private spawnWar(enemy: Settlement) {
    let target = this.home();
    let best = Infinity;
    for (const o of this.own()) {
      const d = dist(o.x, o.y, enemy.x, enemy.y);
      if (d < best && o.pop >= 3) {
        best = d;
        target = o;
      }
    }
    const kind: AttackKind = enemy.rival ? 'holy' : 'neighbor';
    const A0 = Math.max(5, this.defenseOf(target) * range(0.7, 1.3));
    const warn = range(40, 60);
    this.s.attacks.push({
      id: this.s.nextId++, kind, phase: 'warning', timer: warn, warnDuration: warn,
      fromX: enemy.x, fromY: enemy.y, targetId: target.id, sourceId: enemy.id, rival: enemy.rival,
      progress: 0, A: A0, A0, D: 0, D0: 0,
    });
    if (kind === 'holy') this.log(`Guerre sainte ! ${enemy.name}, voué à ${RIVAL_NAMES[enemy.rival!].toLowerCase()}, marche sur ${target.name}.`, 'bad');
    else this.log(`Des corbeaux tournent au-dessus de ${enemy.name} : ses guerriers vont attaquer ${target.name}.`, 'bad');
  }

  private updateAttack(a: Attack, dt: number) {
    const hesitate = this.hasMod('hesitate');
    if (a.phase === 'warning') {
      a.timer -= dt;
      if (a.timer <= 0) {
        a.phase = 'march';
        this.log(a.kind === 'bandits' ? 'Les bandits sortent de la forêt !' : 'L’armée ennemie est en marche !', 'bad');
      }
    } else if (a.phase === 'march') {
      if (hesitate) return;
      a.progress += (dt / C.MARCH_TIME) * (this.hasMod('slow') ? 0.5 : 1);
      if (a.progress >= 1) {
        const tg = this.settlement(a.targetId);
        if (!tg) {
          this.removeAttack(a);
          return;
        }
        a.phase = 'battle';
        a.D0 = a.D = this.defenseOf(tg);
        this.log(`Bataille à ${tg.name} : vos ${this.gradeName()} défendent le village.`, 'bad');
      }
    } else {
      if (hesitate) return;
      const def = a.D * (1 + this.modSum('defense'));
      const att = a.A;
      a.A -= def * C.BATTLE_K * dt;
      a.D -= att * C.BATTLE_K * dt;
      if (a.A <= 0) this.endBattle(a, true);
      else if (a.D <= a.D0 * 0.3) this.endBattle(a, false);
    }
  }

  private endBattle(a: Attack, victory: boolean) {
    const tg = this.settlement(a.targetId)!;
    const casualties = Math.max(0, Math.round(((a.D0 - Math.max(0, a.D)) / this.grade()) * 0.6));
    this.kill(tg, casualties);
    this.removeAttack(a);
    if (victory) {
      this.s.stats.won++;
      if (a.kind === 'bandits') {
        const loot = this.lastProduction() * 30;
        this.s.belief += loot;
        this.applyFaith((f) => (f.p += 0.05), 'target', tg.id);
        this.log(`Victoire ! Les bandits sont repoussés. Butin : ${Math.round(loot)} croyances. La peur gagne les témoins.`, 'good');
      } else {
        const foe = this.settlement(a.sourceId!);
        if (foe && !foe.own) {
          foe.pop = Math.max(10, Math.round(foe.pop * 0.7));
          this.s.choices.push({ type: 'fate', settlementId: foe.id, kind: a.kind });
          this.log(`Victoire ! ${foe.name} est vaincu. À vous de décider de son sort.`, 'good');
        }
      }
    } else {
      this.s.stats.lost++;
      tg.ruinsUntil = this.s.time + 600;
      if (a.kind === 'bandits') {
        const cerf = this.beast('cerf');
        if (cerf) {
          cerf.injuredUntil = this.s.time + 300;
          this.log('Le cerf sacré est blessé : son bonus disparaît 5 min.', 'bad');
        }
        this.log(`Défaite. Les bandits pillent les rizières de ${tg.name}. Ruines et orphelins : bonheur −0,2 pendant 10 min.`, 'bad');
      } else {
        this.kill(tg, Math.round(tg.pop * 0.1));
        this.log(`Défaite. L’ennemi occupe un quartier de ${tg.name}. Bonheur −0,2 pendant 10 min.`, 'bad');
      }
      if (tg.kind === 'home') {
        for (const v of this.s.villagers) {
          if (Math.random() < 0.6) {
            v.state = 'flee';
            v.timer = 8;
            v.tx = v.x + range(-80, 80);
            v.ty = v.y + range(-80, 80);
          }
        }
      }
    }
  }

  private kill(st: Settlement, n: number) {
    if (n <= 0) return;
    if (st.kind === 'home') {
      const vs = this.s.villagers;
      vs.sort((a, b) => Number(b.state === 'fight') - Number(a.state === 'fight'));
      n = Math.min(n, Math.max(0, vs.length - 2));
      vs.splice(0, n);
    } else {
      n = Math.min(n, Math.floor(st.pop));
      st.pop -= n;
    }
    if (n <= 0) return;
    this.s.spirits += n;
    this.s.stats.dead += n;
    this.log(`${n} villageois sont morts au combat. Ils deviennent des esprits protecteurs (M +${(n * C.SPIRIT_BONUS).toFixed(2).replace('.', ',')}).`, 'info');
  }

  removeAttack(a: Attack) {
    this.s.attacks = this.s.attacks.filter((x) => x !== a);
  }

  repel(a: Attack, msg: string) {
    this.removeAttack(a);
    this.log(msg, 'good');
  }

  activeAttack(phases: Attack['phase'][], kinds?: AttackKind[]): Attack | undefined {
    return this.s.attacks.find((a) => phases.includes(a.phase) && (!kinds || kinds.includes(a.kind)));
  }

  // --- Épidémies et révoltes -------------------------------------------------
  private updateEpidemics() {
    const s = this.s;
    if (s.time < s.nextEpidemicAt) return;
    s.nextEpidemicAt = s.time + range(420, 720);
    if (this.hasMod('immune')) return;
    const rate = range(0.2, 0.35);
    for (const v of s.villagers) if (Math.random() < rate) v.sickUntil = s.time + 240;
    const others = this.own().filter((x) => x.kind !== 'home');
    let where = this.home().name;
    if (others.length) {
      const st = pick(others);
      st.sick = 0.25;
      st.sickUntil = s.time + 240;
      where += ` et ${st.name}`;
    }
    this.log(`Une épidémie frappe ${where}. Les malades ne travaillent plus et le bonheur baisse.`, 'bad');
  }

  hasSick(): boolean {
    return this.s.villagers.some((v) => v.sickUntil > this.s.time) || this.s.settlements.some((x) => x.own && x.sick > 0);
  }

  cure(bonus: number) {
    let n = 0;
    for (const v of this.s.villagers) {
      if (v.sickUntil > this.s.time) {
        v.sickUntil = 0;
        v.s += bonus;
        normalizeFaith(v);
        n++;
      }
    }
    for (const st of this.own()) {
      if (st.sick > 0) {
        n += Math.round(st.pop * st.sick);
        st.s += bonus * st.sick;
        st.sick = 0;
        normalizeFaith(st);
      }
    }
    if (n) this.log(`${n} malades guérissent par miracle.`, 'good');
  }

  private updateRevolts() {
    const t = this.s.time;
    for (const st of this.own()) {
      if (st.p <= C.REVOLT_FEAR || st.revoltUntil > t || t < st.revoltCooldown) continue;
      st.revoltUntil = t + 60;
      st.revoltCooldown = t + 240;
      this.addMod('happy', -0.2, 180, 'Révolte', st.id);
      if (st.kind === 'home') {
        for (const v of this.s.villagers) {
          v.p = Math.max(0, v.p - 0.15);
          v.s = Math.max(0, v.s - 0.05);
        }
      } else {
        st.p = Math.max(0, st.p - 0.15);
        st.s = Math.max(0, st.s - 0.05);
      }
      this.log(`${st.name} se soulève ! Trop de peur : plus aucune croyance pendant 1 min.`, 'bad');
    }
  }

  // --- Effets utilisés par les cartes ---------------------------------------
  /**
   * Applique un changement de foi.
   * scope 'all' : tout le territoire ; 'witnesses' : le village de départ + la cible d'une attaque ;
   * 'target' : un seul village.
   */
  applyFaith(fn: (f: Faith) => void, scope: 'all' | 'witnesses' | 'target' = 'all', targetId?: number) {
    const cap = this.s.rivals.temple.status === 'coexist' && this.s.rivals.temple.active ? 0.8 : 1;
    let ids: Set<number> | null = null;
    if (scope === 'witnesses') {
      ids = new Set([0]);
      for (const a of this.s.attacks) ids.add(a.targetId);
    } else if (scope === 'target') ids = new Set([targetId ?? 0]);
    for (const st of this.own()) {
      if (ids && !ids.has(st.id)) continue;
      if (st.kind === 'home') {
        for (const v of this.s.villagers) {
          fn(v);
          normalizeFaith(v, cap);
        }
      } else {
        fn(st);
        normalizeFaith(st, cap);
      }
    }
  }

  kneel() {
    for (const v of this.s.villagers) {
      if (v.state === 'fight') continue;
      v.state = 'kneel';
      v.timer = 4;
    }
    this.applyFaith((f) => (f.s += C.KNEEL_GAIN));
  }

  travelers(n: number, sv: number) {
    let ok = 0;
    for (let i = 0; i < n; i++) if (this.addVillager(sv, 0, true)) ok++;
    if (ok) this.log(`${ok} voyageur${ok > 1 ? 's arrivent' : ' arrive'} au village.`, 'good');
  }

  boostRivals(amount: number, dur: number) {
    for (const r of Object.values(this.s.rivals)) if (r.active && r.status === 'hostile') r.boosts.push({ amount, until: this.s.time + dur });
  }

  gainBelief(amount: number, why: string) {
    this.s.belief += amount;
    this.log(`${why} : +${Math.round(amount)} croyances.`, 'good');
  }

  buildShrine() {
    const s = this.s;
    const home = this.home();
    let x = 0;
    let y = 0;
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = range(60, 115);
      x = Math.cos(a) * r;
      y = Math.sin(a) * r * 0.85;
      if (x > 45 && y > 35) continue;
      if (home.houses.some((h) => dist(h.x, h.y, x, y) < 16)) continue;
      if (s.shrines.some((sh) => dist(sh.x, sh.y, x, y) < 30)) continue;
      break;
    }
    s.shrines.push({ x, y, settlementId: 0, builtAt: s.time });
    const workers = s.villagers.filter((v) => v.sickUntil <= s.time && v.state !== 'fight').slice(0, 3);
    for (const v of workers) {
      v.state = 'build';
      v.timer = 60;
      v.tx = x + range(-8, 8);
      v.ty = y + range(4, 10);
    }
    this.log(`Un nouveau sanctuaire s’élève (${s.shrines.length} au total). Les prières rapportent plus.`, 'good');
  }

  // --- Cartes ---------------------------------------------------------------
  costMult(): number {
    return Math.pow(C.COST_GROWTH_PER_TIER, this.s.tier - 1);
  }
  cardCost(def: CardDef): number {
    return Math.round(def.cost * this.costMult());
  }
  rerollCost(): number {
    return C.REROLL_COST_PER_TIER * this.s.tier;
  }
  addCard(defId: string) {
    this.s.cards.push({ uid: this.s.nextUid++, defId, where: 'deck', cd: 0, slot: -1 });
  }
  hand(): (CardInstance | null)[] {
    const out: (CardInstance | null)[] = [];
    for (let i = 0; i < C.HAND_SIZE; i++) out.push(this.s.cards.find((c) => c.where === 'hand' && c.slot === i) ?? null);
    return out;
  }
  refillHand() {
    for (let i = 0; i < C.HAND_SIZE; i++) {
      if (this.s.cards.some((c) => c.where === 'hand' && c.slot === i)) continue;
      const deck = this.s.cards.filter((c) => c.where === 'deck');
      if (!deck.length) return;
      const c = pick(deck);
      c.where = 'hand';
      c.slot = i;
    }
  }
  whyNot(ci: CardInstance): string | null {
    const def = CARDS[ci.defId];
    const special = def.blocked?.(this) ?? null;
    if (special) return special;
    if (this.s.belief < this.cardCost(def)) return 'Pas assez de croyance';
    return null;
  }
  playCard(uid: number): boolean {
    const ci = this.s.cards.find((c) => c.uid === uid && c.where === 'hand');
    if (!ci || this.whyNot(ci)) return false;
    const def = CARDS[ci.defId];
    this.s.belief -= this.cardCost(def);
    ci.where = 'cooldown';
    ci.cd = def.cd;
    ci.slot = -1;
    this.s.lastCardAt = this.s.time;
    this.s.stats.cardsPlayed++;
    this.log(`Vous jouez « ${def.name} ».`);
    def.play(this);
    const k = this.s.rivals.kami;
    if (def.cat === 'benediction' && k.active && k.status === 'hostile') {
      k.power = Math.max(0, k.power - 0.004);
      if (k.power <= 0) {
        k.status = 'tamed';
        this.log(`Vos bénédictions surpassent le kami de ${k.domain}. Il se retire.`, 'good');
      }
    }
    this.refillHand();
    return true;
  }
  reroll(): boolean {
    const cost = this.rerollCost();
    if (this.s.belief < cost) return false;
    this.s.belief -= cost;
    for (const c of this.s.cards) {
      if (c.where === 'hand') {
        c.where = 'deck';
        c.slot = -1;
      }
    }
    this.refillHand();
    return true;
  }
  private updateCards(dt: number) {
    let changed = false;
    for (const c of this.s.cards) {
      if (c.where !== 'cooldown') continue;
      c.cd -= dt;
      if (c.cd <= 0) {
        c.where = 'deck';
        c.cd = 0;
        changed = true;
      }
    }
    if (changed || this.hand().some((c) => !c)) this.refillHand();
  }

  // --- Choix (écrans modaux) -------------------------------------------------
  currentChoice(): Choice | undefined {
    return this.s.choices[0];
  }
  chooseTierCard(defId: string) {
    const c = this.s.choices[0];
    if (c?.type !== 'tierCard' || !c.options.includes(defId)) return;
    this.s.choices.shift();
    this.addCard(defId);
    this.refillHand();
    this.log(`« ${CARDS[defId].name} » rejoint votre paquet.`, 'good');
  }
  chooseBeast(id: BeastId) {
    const c = this.s.choices[0];
    if (c?.type !== 'beast' || !c.options.includes(id)) return;
    this.s.choices.shift();
    this.s.beasts.push({ id, x: -20, y: -55, tx: 0, ty: 0, since: this.s.time, injuredUntil: 0, nextTraveler: this.s.time + 60, dragon: false });
    if (id === 'kitsune') this.s.templeBonus += 0.01;
    this.addCard(BEASTS[id].card);
    this.refillHand();
    this.log(`${BEASTS[id].name} vient vivre au village. Carte « ${CARDS[BEASTS[id].card].name} » ajoutée.`, 'good');
  }
  chooseFate(mode: 'soumission' | 'clemence') {
    const c = this.s.choices[0];
    if (c?.type !== 'fate') return;
    this.s.choices.shift();
    const st = this.settlement(c.settlementId);
    if (!st) return;
    st.own = true;
    st.r = 0;
    if (mode === 'soumission') {
      st.s = 0.1;
      st.p = 0.6;
    } else {
      st.s = 0.4;
      st.p = 0;
    }
    st.revoltCooldown = this.s.time + 90;
    if (st.rival) {
      const r = this.s.rivals[st.rival];
      r.power = Math.max(0, r.power - 0.005);
      this.log(`${RIVAL_NAMES[st.rival]} perd la foi de ${st.name}.`, 'good');
      st.rival = undefined;
    }
    this.s.stats.conquered++;
    this.log(mode === 'soumission' ? `${st.name} se soumet par la peur. Production élevée, mais gare à la révolte.` : `Vous épargnez ${st.name}. Sa foi naîtra lentement, mais elle sera stable.`, 'good');
  }
  dismissVictory() {
    if (this.s.choices[0]?.type === 'victory') this.s.choices.shift();
  }
}
