// Interface HTML posée par-dessus le canvas : barre d'état, main de cartes,
// panneaux latéraux, chronique, fenêtres de choix.

import { BEASTS } from './beasts.ts';
import { CARDS, CATEGORY_GLYPH, CATEGORY_LABEL, type CardDef } from './cards.ts';
import { DAY_LENGTH, EVENING_PRAYER_END, MORNING_PRAYER_END, ROMAN, TIERS, VICTORY_BELIEVERS, WORK_END } from './config.ts';
import { RIVAL_NAMES, type Game } from './game.ts';
import { drawBeast, type Renderer } from './render.ts';
import type { BeastId, Choice, LogEntry, RivalId, Settlement } from './types.ts';
import { fmt, fmtTime, pct } from './util.ts';

export interface UICallbacks {
  onNewGame: () => void;
  onContinue: () => void;
  onSave: () => void;
}

const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;

export function cardHTML(def: CardDef, cost: number, why: string | null, uid: number | string, extra = ''): string {
  return `<div class="card cat-${def.cat} ${why ? 'off' : ''} ${def.unique ? 'unique' : ''} ${extra}" data-uid="${uid}">
    <div class="c-head"><span class="c-cost" title="Coût en croyance">${fmt(cost)}</span><span class="c-name">${def.name}</span></div>
    <svg class="c-art" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${def.art}</svg>
    <div class="c-cat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${CATEGORY_GLYPH[def.cat]}</svg>${CATEGORY_LABEL[def.cat]} · ${def.cd} s</div>
    <div class="c-text">${def.effect}${def.drawback ? `<em>Revers : ${def.drawback}</em>` : ''}</div>
    <div class="c-name inv">${def.name}</div>
    ${why ? `<div class="c-why">${why}</div>` : ''}
  </div>`;
}

const SACRED_SVG = `<svg class="sacred" viewBox="0 0 400 400" fill="none" stroke="currentColor">
  <circle cx="200" cy="200" r="190" stroke-dasharray="2 6"/><circle cx="200" cy="200" r="160"/>
  <circle cx="200" cy="200" r="120" stroke-dasharray="1 4"/><circle cx="200" cy="200" r="70"/>
  <path d="M200 10v380M10 200h380M66 66l268 268M334 66L66 334" stroke-dasharray="1 7"/>
  <polygon points="200,40 339,280 61,280" /><polygon points="200,360 61,120 339,120" stroke-dasharray="3 5"/>
  ${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'].map((r, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    return `<text x="${200 + Math.cos(a) * 175}" y="${200 + Math.sin(a) * 175 + 4}" text-anchor="middle" fill="currentColor" stroke="none" font-size="11">${r}</text>`;
  }).join('')}
</svg>`;

export class UI {
  paused = false;
  speed = 1;
  private cache = new Map<string, string>();
  private handKeys = ['', '', ''];
  private lastSlow = 0;
  private modalKey = '';
  private manualModal = false;
  private lastLog: LogEntry | null = null;
  private confirmTemple = 0;

  private root: HTMLElement;
  game: Game;
  private renderer: Renderer;
  private cb: UICallbacks;

  constructor(root: HTMLElement, game: Game, renderer: Renderer, cb: UICallbacks) {
    this.root = root;
    this.game = game;
    this.renderer = renderer;
    this.cb = cb;
    this.build();
    this.bind();
  }

  setGame(g: Game) {
    this.game = g;
    this.cache.clear();
    this.handKeys = ['', '', ''];
    this.modalKey = '';
    this.lastLog = null;
    this.hookLog();
  }

  get blocking(): boolean {
    return this.paused || this.manualModal || !!this.game.currentChoice();
  }

  // ------------------------------------------------------------------------
  private build() {
    this.root.innerHTML = `
    <header class="top">
      <div class="stat big"><div class="lbl">Croyance</div><div class="val" id="belief">0</div><div class="sub" id="prod"></div></div>
      <div class="stat"><div class="lbl">Croyants</div><div class="val" id="believers">0</div><div class="sub" id="pop"></div></div>
      <div class="tier"><div class="roman" id="tierRoman">I</div>
        <div class="tier-info"><div class="tname" id="tierName"></div><div class="bar"><i id="tierBar"></i></div><div class="sub" id="tierNext"></div></div></div>
      <div class="stat" id="multBox"><div class="lbl">Multiplicateur M</div><div class="val" id="mult">×1</div><div class="sub" id="erosion"></div></div>
      <div class="clock"><svg viewBox="0 0 40 40" id="clock"><circle cx="20" cy="20" r="17" fill="none" stroke="currentColor" stroke-dasharray="2 3"/>
        <path id="nightArc" fill="rgba(107,179,209,0.25)"/><line id="clockHand" x1="20" y1="20" x2="20" y2="5" stroke="#8b1e2d" stroke-width="2.5" stroke-linecap="round"/></svg>
        <div><div class="lbl" id="dayNum">Jour 1</div><div class="sub" id="dayLabel"></div></div></div>
      <div class="controls">
        <button data-act="pause" id="pauseBtn" title="Pause (Espace)">❚❚</button>
        <button data-act="speed" data-v="1" class="on">×1</button><button data-act="speed" data-v="2">×2</button><button data-act="speed" data-v="4">×4</button>
        <button data-act="fit" title="Voir tout le territoire">◎</button>
        <button data-act="help" title="Règles">?</button>
        <button data-act="menu" title="Menu">☰</button>
      </div>
    </header>
    <aside class="left">
      <section><h3>Menaces</h3><div id="threats"></div></section>
      <section><h3>Dieux rivaux</h3><div id="rivals"></div></section>
      <section><h3>Bêtes sacrées</h3><div id="beasts"></div></section>
      <section><h3>Effets actifs</h3><div id="effects"></div></section>
    </aside>
    <section class="chronicle"><h3>Chronique</h3><ol id="log"></ol></section>
    <footer class="hand-area">
      <div class="deck"><div class="lbl">Paquet</div><div id="deckInfo"></div></div>
      <div class="hand" id="hand"><div class="slot"></div><div class="slot"></div><div class="slot"></div></div>
      <div class="reroll-box"><button id="reroll" data-act="reroll">Relancer la main</button><div class="sub" id="rerollCost"></div></div>
    </footer>
    <div class="toasts" id="toasts"></div>
    <div class="tooltip" id="tooltip"></div>
    <div class="modal hidden" id="modal"></div>`;
  }

  private bind() {
    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (el) this.action(el.dataset.act!, el);
      const card = (e.target as HTMLElement).closest<HTMLElement>('#hand .card');
      if (card && !this.blocking) {
        const ok = this.game.playCard(Number(card.dataset.uid));
        if (ok) {
          card.classList.add('played');
          this.handKeys = ['', '', ''];
          setTimeout(() => this.renderHand(), 220);
        } else {
          card.classList.remove('shake');
          void card.offsetWidth;
          card.classList.add('shake');
        }
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.action('pause');
      }
      if (['Digit1', 'Digit2', 'Digit3'].includes(e.code) && !this.blocking) {
        const ci = this.game.hand()[Number(e.code.slice(5)) - 1];
        if (ci) this.game.playCard(ci.uid);
      }
      if (e.code === 'KeyR' && !this.blocking) this.game.reroll();
    });
    this.hookLog();
  }

  private hookLog() {
    this.game.onLog = (e) => {
      if (e.tone === 'bad' || (e.tone === 'good' && /Palier|bête|Victoire|dieu|apprivois|surpass/i.test(e.text)) || e.tone === 'rival') this.toast(e);
    };
  }

  private action(act: string, el?: HTMLElement) {
    const g = this.game;
    switch (act) {
      case 'pause':
        this.paused = !this.paused;
        $(this.root, '#pauseBtn').textContent = this.paused ? '▶' : '❚❚';
        $(this.root, '#pauseBtn').classList.toggle('on', this.paused);
        break;
      case 'speed':
        this.speed = Number(el!.dataset.v);
        this.root.querySelectorAll('[data-act=speed]').forEach((b) => b.classList.toggle('on', b === el));
        break;
      case 'fit':
        this.renderer.fit();
        break;
      case 'reroll':
        if (!this.blocking && g.reroll()) this.handKeys = ['', '', ''];
        break;
      case 'help':
        this.openManual(this.helpHTML());
        break;
      case 'menu':
        this.openManual(`<div class="panel menu"><h2>Menu</h2>
          <button data-act="save">Sauvegarder maintenant</button>
          <button data-act="askNew">Nouvelle partie</button>
          <button data-act="close">Reprendre</button>
          <p class="hint">La partie est sauvegardée automatiquement dans ce navigateur toutes les 20 secondes.</p></div>`);
        break;
      case 'save':
        this.cb.onSave();
        this.toast({ t: 0, text: 'Partie sauvegardée.', tone: 'good' });
        this.closeManual();
        break;
      case 'askNew':
        this.openManual(`<div class="panel menu"><h2>Nouvelle partie ?</h2><p>La partie en cours sera effacée.</p>
          <button data-act="new" class="danger">Oui, recommencer</button><button data-act="close">Annuler</button></div>`);
        break;
      case 'new':
        this.closeManual();
        this.cb.onNewGame();
        break;
      case 'continue':
        this.closeManual();
        this.cb.onContinue();
        break;
      case 'close':
        this.closeManual();
        break;
      case 'exorcise':
        g.exorcise();
        break;
      case 'tame':
        g.tameYokai();
        break;
      case 'allyKami':
        g.allyKami();
        break;
      case 'coexist':
        g.coexistTemple();
        break;
      case 'attackTemple':
        if (performance.now() - this.confirmTemple < 4000) {
          g.attackTemple();
          this.confirmTemple = 0;
        } else {
          this.confirmTemple = performance.now();
          this.toast({ t: 0, text: 'Attaquer le temple ? Cliquez à nouveau pour confirmer. (Mauvaise idée…)', tone: 'rival' });
        }
        break;
      case 'pickCard':
        g.chooseTierCard(el!.dataset.id!);
        break;
      case 'pickBeast':
        g.chooseBeast(el!.dataset.id as BeastId);
        break;
      case 'fate':
        g.chooseFate(el!.dataset.v as 'soumission' | 'clemence');
        break;
      case 'victoryOk':
        g.dismissVictory();
        break;
    }
    this.cache.clear();
  }

  // ------------------------------------------------------------------------
  update(now: number) {
    const g = this.game;
    const s = g.s;
    this.text('#belief', fmt(s.belief));
    this.text('#prod', `+${fmt(g.lastProduction())} / s`);
    this.updateClock();
    this.renderModal(now);

    if (now - this.lastSlow < 200) return;
    this.lastSlow = now;
    const bel = g.believers();
    this.text('#believers', fmt(bel));
    this.text('#pop', `sur ${fmt(g.population())} habitants`);
    const tier = TIERS[s.tier - 1];
    this.text('#tierRoman', ROMAN[s.tier]);
    this.text('#tierName', `Palier ${ROMAN[s.tier]} · ${tier.name}`);
    const next = TIERS[s.tier];
    const lo = tier.believers;
    const hi = next ? next.believers : VICTORY_BELIEVERS;
    $(this.root, '#tierBar').style.width = pct(Math.min(1, (s.maxBelievers - lo) / (hi - lo)));
    this.text('#tierNext', next ? `${next.name} à ${fmt(next.believers)} croyants` : s.won ? 'Dieu de l’archipel' : `Dieu de l’archipel à ${fmt(VICTORY_BELIEVERS)}`);
    this.text('#mult', '×' + g.multiplier().toFixed(2).replace('.', ','));
    const eroding = s.time - s.lastCardAt > 60;
    this.text('#erosion', eroding ? 'la foi s’érode…' : 'foi entretenue');
    $(this.root, '#erosion').classList.toggle('warn', eroding);

    this.renderHand();
    this.renderThreats();
    this.renderRivals();
    this.renderBeasts();
    this.renderEffects();
    this.renderLog();
    this.renderTooltip();
  }

  private text(sel: string, v: string) {
    const el = $(this.root, sel);
    if (el.textContent !== v) el.textContent = v;
  }

  private section(sel: string, html: string) {
    if (this.cache.get(sel) === html) return;
    this.cache.set(sel, html);
    $(this.root, sel).innerHTML = html;
  }

  private updateClock() {
    const t = this.game.s.time;
    const ph = (t % DAY_LENGTH) / DAY_LENGTH;
    const a = ph * Math.PI * 2;
    const hand = $(this.root, "#clockHand") as unknown as SVGLineElement;
    hand.setAttribute('x2', String(20 + Math.sin(a) * 15));
    hand.setAttribute('y2', String(20 - Math.cos(a) * 15));
    if (!this.cache.has('arc')) {
      const arc = (p0: number, p1: number) => {
        const a0 = p0 * Math.PI * 2;
        const a1 = p1 * Math.PI * 2;
        return `M20 20 L${20 + Math.sin(a0) * 17} ${20 - Math.cos(a0) * 17} A17 17 0 ${p1 - p0 > 0.5 ? 1 : 0} 1 ${20 + Math.sin(a1) * 17} ${20 - Math.cos(a1) * 17}Z`;
      };
      $(this.root, '#nightArc').setAttribute('d', arc(EVENING_PRAYER_END, 1));
      this.cache.set('arc', '1');
    }
    const label = ph < MORNING_PRAYER_END ? 'Prière du matin' : ph < WORK_END ? 'Travail aux champs' : ph < EVENING_PRAYER_END ? 'Prière du soir' : 'Nuit';
    this.text('#dayLabel', label);
    this.text('#dayNum', `Jour ${Math.floor(t / DAY_LENGTH) + 1}`);
  }

  // --- Main de cartes ---------------------------------------------------------
  private renderHand() {
    const g = this.game;
    const slots = this.root.querySelectorAll<HTMLElement>('#hand .slot');
    let allBlocked = true;
    g.hand().forEach((ci, i) => {
      let key = 'empty';
      let html = '<div class="card empty"><span>Le paquet se recharge…</span></div>';
      if (ci) {
        const def = CARDS[ci.defId];
        const why = g.whyNot(ci);
        const special = def.blocked?.(g) ?? null;
        if (!special) allBlocked = false;
        const cost = g.cardCost(def);
        key = `${ci.uid}|${why}|${cost}`;
        html = cardHTML(def, cost, why, ci.uid);
      }
      if (this.handKeys[i] !== key) {
        slots[i].innerHTML = html;
        this.handKeys[i] = key;
      }
    });
    const rr = $(this.root, '#reroll') as HTMLButtonElement;
    rr.disabled = g.s.belief < g.rerollCost();
    rr.classList.toggle('pulse', allBlocked && !rr.disabled);
    this.text('#rerollCost', `${g.rerollCost()} croyances · touche R`);
    const deck = g.s.cards.filter((c) => c.where === 'deck').length;
    const cds = g.s.cards.filter((c) => c.where === 'cooldown').sort((a, b) => a.cd - b.cd);
    this.section('#deckInfo', `<div class="sub">${deck} carte${deck > 1 ? 's' : ''} à piocher · ${g.s.cards.length} au total</div>` +
      cds.map((c) => `<div class="cd"><span>${CARDS[c.defId].name}</span><b>${Math.ceil(c.cd)} s</b></div>`).join(''));
  }

  // --- Panneaux latéraux --------------------------------------------------------
  private renderThreats() {
    const g = this.game;
    const rows = g.s.attacks.map((a) => {
      const tg = g.settlement(a.targetId);
      const src = a.sourceId !== undefined ? g.settlement(a.sourceId)?.name : '';
      const title = a.kind === 'bandits' ? 'Bandits' : a.kind === 'holy' ? `Guerre sainte · ${src}` : `Guerriers de ${src}`;
      let body = '';
      if (a.phase === 'warning') body = `<div class="sub">Signes à l’horizon · arrivée dans <b>${fmtTime(a.timer + 25)}</b></div><div class="hint">Préparez votre main : Courage, Brouillard, Orage…</div>`;
      else if (a.phase === 'march') {
        const mods = [g.hasMod('slow') ? 'ralentis par le brouillard' : '', g.hasMod('hesitate') ? 'hésitent' : ''].filter(Boolean).join(', ');
        body = `<div class="bar thin"><i style="width:${pct(a.progress)}"></i></div><div class="sub">En marche ${mods ? '· ' + mods : ''}</div>`;
      } else {
        const def = a.D * (1 + g.modSum('defense'));
        const tot = Math.max(1, a.A + def);
        body = `<div class="versus"><span class="foe" style="width:${pct(a.A / tot)}"></span><span class="me" style="width:${pct(def / tot)}"></span></div>
          <div class="sub">Ennemis ${Math.ceil(a.A)} · vos ${g.gradeName()} ${Math.ceil(def)}</div>`;
      }
      return `<div class="threat ${a.phase}"><div class="row"><b>${title}</b><span>→ ${tg?.name ?? '?'}</span></div>${body}</div>`;
    });
    if (!rows.length) {
      const hint = g.s.tier < 2 ? 'Les bandits viendront quand vous aurez 50 croyants.' : 'Les bandits rôdent. Des signes annonceront leur arrivée.';
      rows.push(`<div class="calm">Le calme règne.<div class="hint">${hint}</div></div>`);
    }
    this.section('#threats', rows.join(''));
  }

  private renderRivals() {
    const g = this.game;
    const active = (['yokai', 'kami', 'temple'] as RivalId[]).filter((id) => g.s.rivals[id].active);
    if (!active.length) {
      this.section('#rivals', `<div class="calm">Aucun rival pour l’instant.<div class="hint">Un yokai apparaîtra à 200 croyants.</div></div>`);
      return;
    }
    const html = active.map((id) => {
      const r = g.s.rivals[id];
      const pw = g.rivalPower(id);
      let status = '';
      let actions = '';
      if (r.status === 'hostile') {
        status = `vole des fidèles · puissance ${pw.toFixed(3).replace('.', ',')}`;
        if (id === 'yokai') {
          actions = `<button data-act="exorcise" ${g.s.belief < g.exorciseCost() ? 'disabled' : ''}>Exorciser · ${fmt(g.exorciseCost())}</button>
            <button data-act="tame" ${r.power > 0.006 || g.s.belief < g.tameCost() ? 'disabled' : ''} title="Possible quand sa puissance est ≤ 0,006">Apprivoiser · ${fmt(g.tameCost())}</button>`;
          if (r.power > 0.006) actions += `<div class="hint">Affaiblissez-le (≤ 0,006) pour l’apprivoiser.</div>`;
        } else if (id === 'kami') {
          actions = `<button data-act="allyKami">S’allier et partager la foi</button><div class="hint">Ou surpassez-le : chaque Bénédiction l’affaiblit.</div>`;
        } else {
          actions = `<button data-act="coexist">Coexister</button><button data-act="attackTemple" class="danger">Attaquer</button><div class="hint">Indestructible. Rendez vos fidèles heureux, ou coexistez.</div>`;
        }
      } else {
        status = { tamed: id === 'yokai' ? 'apprivoisé · protège vos villages' : 'surpassé · s’est retiré', allied: 'allié · foi partagée', coexist: 'coexistence pacifique', hostile: '' }[r.status];
      }
      const name = id === 'kami' ? `Kami de ${r.domain}` : RIVAL_NAMES[id];
      return `<div class="rival ${r.status}"><div class="row"><b>${name}</b></div>
        ${r.status === 'hostile' ? `<div class="bar thin blue"><i style="width:${pct(pw / 0.08)}"></i></div>` : ''}
        <div class="sub">${status}</div><div class="actions">${actions}</div></div>`;
    }).join('');
    this.section('#rivals', html);
  }

  private renderBeasts() {
    const g = this.game;
    if (!g.s.beasts.length) {
      this.section('#beasts', `<div class="calm">Aucune bête sacrée.<div class="hint">La première répondra à 1 000 croyants.</div></div>`);
      return;
    }
    this.section('#beasts', g.s.beasts.map((b) => {
      const d = BEASTS[b.id];
      let extra = '';
      if (b.id === 'koi') extra = b.dragon ? ' · <b>dragon</b>' : ` · M +${g.koiBonus().toFixed(2).replace('.', ',')}`;
      if (b.id === 'cerf' && b.injuredUntil > g.s.time) extra = ` · <b class="warn">blessé ${fmtTime(b.injuredUntil - g.s.time)}</b>`;
      return `<div class="beast"><b>${b.id === 'koi' && b.dragon ? 'Dragon' : d.name}</b>${extra}<div class="sub">${d.bonus}</div></div>`;
    }).join(''));
  }

  private renderEffects() {
    const g = this.game;
    const t = g.s.time;
    const rows = g.s.modifiers.map((m) => {
      const where = m.targetId !== undefined ? ` (${g.settlement(m.targetId)?.name})` : '';
      return `<div class="eff ${m.amount < 0 ? 'neg' : ''}"><span>${m.label}${where}</span><b>${fmtTime(m.until - t)}</b></div>`;
    });
    for (const st of g.own()) {
      if (st.ruinsUntil > t) rows.push(`<div class="eff neg"><span>Ruines à ${st.name}</span><b>${fmtTime(st.ruinsUntil - t)}</b></div>`);
      if (st.revoltUntil > t) rows.push(`<div class="eff neg"><span>Révolte à ${st.name}</span><b>${fmtTime(st.revoltUntil - t)}</b></div>`);
    }
    if (g.hasSick()) rows.push(`<div class="eff neg"><span>Épidémie en cours</span><b>Guérison</b></div>`);
    this.section('#effects', rows.join('') || '<div class="calm">Aucun.</div>');
  }

  private renderLog() {
    const log = this.game.s.log;
    const last = log[log.length - 1] ?? null;
    if (last === this.lastLog) return;
    this.lastLog = last;
    $(this.root, '#log').innerHTML = log.slice(-40).reverse().map((e) =>
      `<li class="${e.tone}"><span class="day">J${Math.floor(e.t / DAY_LENGTH) + 1}</span>${e.text}</li>`).join('');
  }

  private toast(e: LogEntry) {
    const box = $(this.root, '#toasts');
    const el = document.createElement('div');
    el.className = `toast ${e.tone}`;
    el.textContent = e.text;
    box.prepend(el);
    while (box.children.length > 3) box.lastChild!.remove();
    setTimeout(() => el.classList.add('out'), 4500);
    setTimeout(() => el.remove(), 5200);
  }

  // --- Info-bulle au survol du monde -------------------------------------------
  private renderTooltip() {
    const tip = $(this.root, '#tooltip');
    const m = this.renderer.mouse;
    const st = m ? this.renderer.settlementAt(m.sx, m.sy) : null;
    if (!m || !st || this.blocking) {
      tip.classList.remove('show');
      return;
    }
    tip.innerHTML = this.settlementHTML(st);
    tip.classList.add('show');
    const x = Math.min(window.innerWidth - 260, m.sx + 18);
    const y = Math.min(window.innerHeight - tip.offsetHeight - 10, m.sy + 18);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  }

  private settlementHTML(st: Settlement): string {
    const g = this.game;
    const t = g.s.time;
    const kind = { home: 'votre village', hamlet: 'hameau', town: 'bourg', village: 'village', city: 'ville', island: 'île' }[st.kind];
    if (!st.own) {
      return `<h4>${st.name}</h4><div class="sub">${kind} hostile${st.rival ? ` · voué à ${RIVAL_NAMES[st.rival].toLowerCase()}` : ''}</div>
        <div class="kv"><span>Habitants</span><b>${fmt(st.pop)}</b></div><div class="hint">Il finira par attaquer. Vainquez-le pour décider de son sort.</div>`;
    }
    const bar = (lbl: string, v: number, cls: string) => `<div class="fb"><span>${lbl}</span><div class="bar thin ${cls}"><i style="width:${pct(v)}"></i></div><b>${v.toFixed(2).replace('.', ',')}</b></div>`;
    const flags = [
      st.revoltUntil > t ? '<span class="warn">en révolte</span>' : '',
      st.ruinsUntil > t ? '<span class="warn">ruines</span>' : '',
      st.sick > 0 ? `<span class="warn">${pct(st.sick)} de malades</span>` : '',
    ].filter(Boolean).join(' · ');
    return `<h4>${st.name}</h4><div class="sub">${kind}${flags ? ' · ' + flags : ''}</div>
      <div class="kv"><span>Habitants</span><b>${fmt(st.pop)} / ${fmt(st.cap)}</b></div>
      <div class="kv"><span>Croyants</span><b>${fmt(g.believersOf(st))}</b></div>
      <div class="kv"><span>Croyance</span><b>+${fmt(g.settlementRaw(st) * g.multiplier())} / s</b></div>
      ${bar('Foi sincère', st.s, 'red')}${bar('Peur', st.p, 'grey')}${bar('Rivaux', st.r, 'blue')}${bar('Bonheur', st.h, 'paper')}`;
  }

  // --- Fenêtres ---------------------------------------------------------------------
  showTitle(canContinue: boolean) {
    this.openManual(`<div class="title-screen">${SACRED_SVG}
      <div class="title-inner">
        <div class="kanji">墨神</div>
        <h1>Sumi-Kami</h1>
        <p class="subtitle">l’encre et la foi</p>
        <p class="pitch">Vous êtes le dieu oublié d’un petit village. Jouez des cartes qui bénissent, protègent ou punissent, et que votre nom gagne la vallée, la province, puis tout l’archipel.</p>
        <div class="title-buttons">
          ${canContinue ? '<button data-act="continue" class="primary">Continuer</button>' : ''}
          <button data-act="new" class="${canContinue ? '' : 'primary'}">Nouvelle partie</button>
          <button data-act="help">Règles</button>
        </div>
      </div></div>`, 'title');
  }

  private openManual(html: string, cls = '') {
    const m = $(this.root, '#modal');
    m.className = `modal ${cls}`;
    m.innerHTML = html;
    this.manualModal = true;
    this.modalKey = 'manual';
  }

  private closeManual() {
    this.manualModal = false;
    this.modalKey = '';
    $(this.root, '#modal').className = 'modal hidden';
  }

  private renderModal(now: number) {
    if (this.manualModal) return;
    const c = this.game.currentChoice();
    const m = $(this.root, '#modal');
    const key = c ? JSON.stringify(c) : '';
    if (key !== this.modalKey) {
      this.modalKey = key;
      if (!c) {
        m.className = 'modal hidden';
        return;
      }
      m.className = 'modal';
      m.innerHTML = this.choiceHTML(c);
    }
    if (c?.type === 'beast') {
      m.querySelectorAll<HTMLCanvasElement>('canvas[data-beast]').forEach((cv) => {
        const ctx = cv.getContext('2d')!;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height);
        drawBeast(ctx, cv.dataset.beast as BeastId, false, cv.width / 2, cv.height * 0.6, 3.2, now / 1000, 1);
      });
    }
  }

  private choiceHTML(c: Choice): string {
    const g = this.game;
    if (c.type === 'tierCard') {
      const t = TIERS[c.tier - 1];
      return `<div class="panel choice"><div class="eyebrow">Palier ${ROMAN[c.tier]}</div><h2>${t.name}</h2>
        <p>La vue s’élargit : ${t.unlocks}.<br>Choisissez une carte à ajouter à votre paquet.</p>
        <div class="choices">${c.options.map((id) => `<div class="pick" data-act="pickCard" data-id="${id}">${cardHTML(CARDS[id], g.cardCost(CARDS[id]), null, id, 'big')}</div>`).join('')}</div></div>`;
    }
    if (c.type === 'beast') {
      return `<div class="panel choice"><div class="eyebrow">Un sanctuaire luit</div><h2>Une bête sacrée répond</h2>
        <p>Trois bêtes ont entendu votre appel. Une seule viendra vivre au village.</p>
        <div class="choices">${c.options.map((id) => {
          const d = BEASTS[id];
          return `<div class="beast-pick" data-act="pickBeast" data-id="${id}"><canvas data-beast="${id}" width="220" height="130"></canvas>
            <h3>${d.name}</h3><div class="kv good">Bonus : ${d.bonus}</div><div class="kv bad">Revers : ${d.drawback}</div>
            <div class="kv">Carte : <b>${CARDS[d.card].name}</b> — ${CARDS[d.card].effect}</div></div>`;
        }).join('')}</div></div>`;
    }
    if (c.type === 'fate') {
      const st = g.settlement(c.settlementId);
      return `<div class="panel choice"><div class="eyebrow">Victoire</div><h2>Le sort de ${st?.name ?? '?'}</h2>
        <p>${fmt(st?.pop ?? 0)} habitants attendent votre jugement.</p>
        <div class="choices">
          <div class="fate" data-act="fate" data-v="soumission"><h3>Soumission</h3><div class="kv">foi sincère 0,1 · peur 0,6</div><p>Production élevée (la peur rapporte 1,3 fois plus), mais risque de révolte.</p></div>
          <div class="fate" data-act="fate" data-v="clemence"><h3>Clémence</h3><div class="kv">foi sincère 0,4 · peur 0</div><p>Production plus lente, mais une foi stable.</p></div>
        </div></div>`;
    }
    const st = g.s.stats;
    return `<div class="panel choice victory">${SACRED_SVG}<div class="eyebrow">Fin de la conquête</div><h2>Dieu de l’archipel</h2>
      <p>${fmt(g.s.maxBelievers)} croyants prient votre nom en ${fmtTime(g.s.time)}.</p>
      <div class="stats"><div><b>${st.cardsPlayed}</b>cartes jouées</div><div><b>${st.won}</b>batailles gagnées</div><div><b>${st.lost}</b>défaites</div><div><b>${st.conquered}</b>villages conquis</div><div><b>${st.dead}</b>esprits protecteurs</div></div>
      <p class="hint">Vous pouvez continuer à faire grandir votre foi.</p>
      <button data-act="victoryOk" class="primary">Continuer</button></div>`;
  }

  private helpHTML(): string {
    return `<div class="panel help"><h2>Règles</h2>
      <p><b>La croyance est la seule monnaie.</b> Chaque villageois vous donne de la croyance chaque seconde selon sa foi sincère (s) et sa peur (p) : <code>P = M × Σ 0,1 × (s + 1,3 p)</code>. La peur rapporte plus, mais au-delà de 0,5 de peur moyenne, le village se révolte.</p>
      <p><b>Les cartes.</b> Vous avez 3 cartes en main. Jouer une carte coûte de la croyance ; elle se recharge puis retourne dans le paquet, et un tirage gratuit remplit l’emplacement. Relancer toute la main coûte 10 × le palier (touche R). Touches 1, 2, 3 pour jouer.</p>
      <p><b>L’érosion.</b> Si vous ne jouez aucune carte pendant 1 minute, la foi sincère baisse de 1 % par minute. Les prières du matin et du soir au sanctuaire la compensent.</p>
      <p><b>Les paliers.</b> Hameau → Village (50 croyants) → Bourg (200) → Vallée (1 000) → Province (5 000) → Archipel (20 000). Chaque palier élargit la vue, débloque de nouveaux systèmes et vous fait choisir une carte. Les coûts sont multipliés par 3 à chaque palier.</p>
      <p><b>Les menaces.</b> Des bandits (dès 50 croyants), puis des villages voisins et des guerres saintes (dès 1 000) attaquent. Des signes les annoncent : préparez Courage, Brouillard ou Orage. Les morts deviennent des esprits protecteurs (M +0,01).</p>
      <p><b>Les rivaux</b> volent des fidèles chaque minute : puissance × (1 − bonheur). Un village heureux résiste mieux.</p>
      <p><b>Les bêtes sacrées</b> arrivent à 1 000, 5 000 et 20 000 croyants : bonus, revers et carte unique.</p>
      <p><b>Caméra.</b> Molette ou pincement pour zoomer, glisser pour se déplacer, survol d’un village pour voir sa foi.</p>
      <p><b>Objectif.</b> ${fmt(VICTORY_BELIEVERS)} croyants : devenir le dieu de l’archipel. La partie peut continuer ensuite.</p>
      <button data-act="close" class="primary">Fermer</button></div>`;
  }
}
