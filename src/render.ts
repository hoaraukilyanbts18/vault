// Affichage du monde sur un <canvas> : caméra (zoom / déplacement), décor,
// villages, villageois, bêtes sacrées, armées. Style gravure à l'encre.

import { DAY_LENGTH, EVENING_PRAYER_END, MORNING_PRAYER_END, PALETTE, ROMAN, TIERS, WORK_END } from './config.ts';
import type { Game } from './game.ts';
import type { BeastId, Rect, Settlement, Villager } from './types.ts';
import { SEA_RADIUS, viewRadius } from './world.ts';

const { ink, paper, grey, red, blue } = PALETTE;
const RED_RGB = '139,30,45';
const BLUE_RGB = '107,179,209';

export class Renderer {
  ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  cam = { x: 0, y: 0, z: 1 };
  private targetZ: number | null = null;
  private lastTier = 0;
  mouse: { sx: number; sy: number } | null = null;
  private drag: { sx: number; sy: number; cx: number; cy: number; moved: boolean } | null = null;
  private pinch: { d: number; z: number } | null = null;

  canvas: HTMLCanvasElement;
  game: Game;

  constructor(canvas: HTMLCanvasElement, game: Game) {
    this.canvas = canvas;
    this.game = game;
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.bindInput();
    this.lastTier = game.s.tier;
    this.cam.z = this.minZ() * 1.4;
  }

  setGame(g: Game) {
    this.game = g;
    this.lastTier = g.s.tier;
    this.cam = { x: 0, y: 0, z: this.minZ() * 1.4 };
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = this.w * this.dpr;
    this.canvas.height = this.h * this.dpr;
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
  }

  /** Centre vertical de la vue : un peu au-dessus du milieu, la main de cartes occupant le bas. */
  get cy() {
    return this.h * 0.43;
  }

  get viewR() {
    return viewRadius(this.game.s.tier);
  }
  minZ() {
    return Math.min(this.w, this.h * 0.8) / (2 * this.viewR * 1.08);
  }
  maxZ() {
    return 5;
  }
  fit() {
    this.targetZ = this.minZ();
    this.cam.x = 0;
    this.cam.y = 0;
  }

  toWorld(sx: number, sy: number) {
    return { x: (sx - this.w / 2) / this.cam.z + this.cam.x, y: (sy - this.cy) / this.cam.z + this.cam.y };
  }

  private zoomAt(sx: number, sy: number, factor: number) {
    const before = this.toWorld(sx, sy);
    this.cam.z = Math.max(this.minZ(), Math.min(this.maxZ(), this.cam.z * factor));
    const after = this.toWorld(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this.targetZ = null;
    this.clampCam();
  }

  private clampCam() {
    const r = this.viewR;
    const d = Math.hypot(this.cam.x, this.cam.y);
    if (d > r) {
      this.cam.x *= r / d;
      this.cam.y *= r / d;
    }
  }

  private bindInput() {
    const c = this.canvas;
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.drag = { sx: e.clientX, sy: e.clientY, cx: this.cam.x, cy: this.cam.y, moved: false };
    });
    c.addEventListener('pointermove', (e) => {
      this.mouse = { sx: e.clientX, sy: e.clientY };
      if (this.drag && !this.pinch) {
        const dx = e.clientX - this.drag.sx;
        const dy = e.clientY - this.drag.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
        this.cam.x = this.drag.cx - dx / this.cam.z;
        this.cam.y = this.drag.cy - dy / this.cam.z;
        this.clampCam();
      }
    });
    c.addEventListener('pointerup', () => (this.drag = null));
    c.addEventListener('pointerleave', () => (this.mouse = null));
    c.addEventListener('dblclick', (e) => this.zoomAt(e.clientX, e.clientY, 1.8));
    c.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2) return;
      const [a, b] = [e.touches[0], e.touches[1]];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (!this.pinch) this.pinch = { d, z: this.cam.z };
      const cx = (a.clientX + b.clientX) / 2;
      const cy = (a.clientY + b.clientY) / 2;
      this.zoomAt(cx, cy, (this.pinch.z * (d / this.pinch.d)) / this.cam.z);
    }, { passive: true });
    c.addEventListener('touchend', () => (this.pinch = null));
  }

  settlementAt(sx: number, sy: number): Settlement | null {
    const p = this.toWorld(sx, sy);
    let best: Settlement | null = null;
    let bd = Infinity;
    for (const st of this.game.s.settlements) {
      const d = Math.hypot(st.x - p.x, st.y - p.y);
      const r = Math.max(st.radius * 1.2, 14 / this.cam.z);
      if (d < r && d < bd) {
        bd = d;
        best = st;
      }
    }
    return best;
  }

  // ========================================================================
  draw(rt: number) {
    const g = this.game;
    const s = g.s;
    const ctx = this.ctx;
    // Nouveau palier : on dézoome en douceur pour montrer la nouvelle vue
    if (s.tier !== this.lastTier) {
      this.lastTier = s.tier;
      this.targetZ = this.minZ();
    }
    if (this.targetZ !== null) {
      this.cam.z += (this.targetZ - this.cam.z) * 0.05;
      this.cam.x *= 0.95;
      this.cam.y *= 0.95;
      if (Math.abs(this.cam.z - this.targetZ) < this.targetZ * 0.01) this.targetZ = null;
    }
    this.cam.z = Math.max(this.minZ(), Math.min(this.maxZ(), this.cam.z));

    const z = this.cam.z;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (this.w / 2 - this.cam.x * z), this.dpr * (this.cy - this.cam.y * z));
    const px = 1 / z; // 1 pixel écran en unités du monde
    const b = {
      x0: this.cam.x - this.w / 2 / z - 60, x1: this.cam.x + this.w / 2 / z + 60,
      y0: this.cam.y - this.cy / z - 60, y1: this.cam.y + (this.h - this.cy) / z + 60,
    };
    const vis = (x: number, y: number, m = 0) => x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m;

    this.drawSea(px, vis, rt);
    this.drawTerritory(vis);
    this.drawRiver(px);
    this.drawRoads(px);
    this.drawMountains(px, vis);
    if (z > 0.12) this.drawTrees(px, vis);
    this.drawBoundary(px);

    for (const st of s.settlements) {
      if (!vis(st.x, st.y, st.radius * 1.5)) continue;
      this.drawSettlement(st, px, rt);
    }
    this.drawShrines(px, rt);
    if (z > 0.8) this.drawVillagers(px, rt);
    for (const be of s.beasts) {
      if (z > 0.3 && vis(be.x, be.y)) drawBeast(ctx, be.id, be.dragon, be.x, be.y, Math.max(1, px * 0.9), rt, be.tx >= be.x ? 1 : -1);
    }
    this.drawYokai(px, rt, vis);
    this.drawAttacks(px, rt);

    // --- Espace écran : étiquettes, nuit ---
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawNight();
    this.drawLabels();
  }

  private drawSea(px: number, vis: (x: number, y: number, m?: number) => boolean, rt: number) {
    if (this.viewR < SEA_RADIUS * 0.8) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-20000, -20000, 40000, 40000);
    coastPath(ctx, 0, 0, SEA_RADIUS, 7, true);
    ctx.fillStyle = '#090a0f';
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(232,230,225,0.12)';
    ctx.lineWidth = px * 1;
    for (const w of this.game.terrain.waves) {
      if (!vis(w.x, w.y)) continue;
      const o = Math.sin(rt * 0.6 + w.x * 0.01) * 4;
      ctx.beginPath();
      ctx.moveTo(w.x - w.l / 2 + o, w.y);
      ctx.quadraticCurveTo(w.x + o, w.y - 6, w.x + w.l / 2 + o, w.y);
      ctx.stroke();
    }
    // Côte : deux traits d'encre
    ctx.beginPath();
    coastPath(ctx, 0, 0, SEA_RADIUS, 7);
    ctx.strokeStyle = 'rgba(232,230,225,0.55)';
    ctx.lineWidth = px * 1.5;
    ctx.stroke();
    ctx.beginPath();
    coastPath(ctx, 0, 0, SEA_RADIUS + 40, 7);
    ctx.setLineDash([px * 6, px * 8]);
    ctx.strokeStyle = 'rgba(232,230,225,0.2)';
    ctx.stroke();
    ctx.setLineDash([]);
    // Îles
    for (const st of this.game.s.settlements) {
      if (st.kind !== 'island') continue;
      ctx.beginPath();
      coastPath(ctx, st.x, st.y, st.radius * 2.4, st.id);
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,230,225,0.55)';
      ctx.lineWidth = px * 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTerritory(vis: (x: number, y: number, m?: number) => boolean) {
    const ctx = this.ctx;
    for (const st of this.game.s.settlements) {
      const R = st.kind === 'home' ? st.radius * 1.9 : st.radius * 1.7;
      if (!vis(st.x, st.y, R)) continue;
      let rgb = '138,138,138';
      let a = 0.12;
      if (st.own) {
        const mine = st.s + st.p;
        if (mine >= st.r) {
          rgb = RED_RGB;
          a = 0.1 + 0.45 * mine;
        } else {
          rgb = BLUE_RGB;
          a = 0.1 + 0.35 * st.r;
        }
      } else if (st.rival) {
        rgb = BLUE_RGB;
        a = 0.3;
      }
      const grd = ctx.createRadialGradient(st.x, st.y, R * 0.2, st.x, st.y, R);
      grd.addColorStop(0, `rgba(${rgb},${a})`);
      grd.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(st.x, st.y, R, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawRiver(px: number) {
    const ctx = this.ctx;
    const pts = this.game.terrain.river;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
    };
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = '#171b25';
    ctx.lineWidth = Math.max(16, px * 4);
    ctx.stroke();
    path();
    ctx.strokeStyle = 'rgba(232,230,225,0.25)';
    ctx.lineWidth = px;
    ctx.setLineDash([px * 10, px * 14]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawRoads(px: number) {
    const ctx = this.ctx;
    const sts = this.game.s.settlements.filter((x) => x.kind !== 'island');
    ctx.strokeStyle = 'rgba(138,138,138,0.45)';
    ctx.lineWidth = px * 1.2;
    ctx.setLineDash([px * 3, px * 5]);
    for (let i = 1; i < sts.length; i++) {
      const st = sts[i];
      let parent = sts[0];
      let bd = Infinity;
      for (let j = 0; j < i; j++) {
        const d = Math.hypot(sts[j].x - st.x, sts[j].y - st.y);
        if (d < bd) {
          bd = d;
          parent = sts[j];
        }
      }
      ctx.beginPath();
      ctx.moveTo(parent.x, parent.y);
      const mx = (parent.x + st.x) / 2 + (st.y - parent.y) * 0.1;
      const my = (parent.y + st.y) / 2 - (st.x - parent.x) * 0.1;
      ctx.quadraticCurveTo(mx, my, st.x, st.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private drawMountains(px: number, vis: (x: number, y: number, m?: number) => boolean) {
    const ctx = this.ctx;
    const R = this.viewR * 1.3;
    for (const m of this.game.terrain.mountains) {
      if (!vis(m.x, m.y, m.s) || Math.hypot(m.x, m.y) > R) continue;
      const s = m.s;
      ctx.beginPath();
      ctx.moveTo(m.x - s, m.y);
      ctx.lineTo(m.x - s * 0.15, m.y - s * 1.05);
      ctx.lineTo(m.x + s * 0.1, m.y - s * 0.9);
      ctx.lineTo(m.x + s, m.y);
      ctx.closePath();
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,230,225,0.6)';
      ctx.lineWidth = px * 1.2;
      ctx.stroke();
      // hachures sur le flanc à l'ombre
      if (s / px > 18) {
        ctx.strokeStyle = 'rgba(232,230,225,0.28)';
        ctx.beginPath();
        for (let k = 1; k <= 5; k++) {
          const f = k / 6;
          ctx.moveTo(m.x - s * 0.15 + s * 0.25 * f, m.y - s * 1.05 + s * 1.05 * f * 0.4);
          ctx.lineTo(m.x + s * f, m.y);
        }
        ctx.stroke();
        // neige
        ctx.beginPath();
        ctx.moveTo(m.x - s * 0.33, m.y - s * 0.8);
        ctx.lineTo(m.x - s * 0.15, m.y - s * 1.05);
        ctx.lineTo(m.x + s * 0.1, m.y - s * 0.9);
        ctx.lineTo(m.x + s * 0.2, m.y - s * 0.78);
        ctx.lineTo(m.x, m.y - s * 0.85);
        ctx.lineTo(m.x - s * 0.15, m.y - s * 0.75);
        ctx.closePath();
        ctx.fillStyle = 'rgba(232,230,225,0.7)';
        ctx.fill();
      }
    }
  }

  private drawTrees(px: number, vis: (x: number, y: number, m?: number) => boolean) {
    const ctx = this.ctx;
    const R = this.viewR * 1.3;
    ctx.strokeStyle = 'rgba(232,230,225,0.45)';
    ctx.lineWidth = px;
    ctx.beginPath();
    for (const t of this.game.terrain.trees) {
      if (!vis(t.x, t.y) || Math.hypot(t.x, t.y) > R) continue;
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.x, t.y - t.s * 1.6);
      ctx.moveTo(t.x - t.s * 0.6, t.y - t.s * 0.5);
      ctx.lineTo(t.x, t.y - t.s * 1.6);
      ctx.lineTo(t.x + t.s * 0.6, t.y - t.s * 0.5);
    }
    ctx.stroke();
  }

  /** Cercles de géométrie sacrée marquant la vue de chaque palier. */
  private drawBoundary(px: number) {
    const ctx = this.ctx;
    const tier = this.game.s.tier;
    ctx.save();
    for (let i = 1; i <= tier; i++) {
      const r = TIERS[i - 1].view;
      const current = i === tier;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.setLineDash(current ? [px * 2, px * 6] : [px * 1, px * 10]);
      ctx.strokeStyle = current ? 'rgba(232,230,225,0.35)' : 'rgba(232,230,225,0.12)';
      ctx.lineWidth = px;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const r = TIERS[tier - 1].view;
    ctx.fillStyle = 'rgba(232,230,225,0.4)';
    ctx.font = `${px * 13}px Cinzel, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.fillText(k % 2 === 0 ? ROMAN[(k / 2) + 1] : '·', Math.cos(a) * (r + px * 14), Math.sin(a) * (r + px * 14));
    }
    ctx.restore();
  }

  private drawSettlement(st: Settlement, px: number, rt: number) {
    const ctx = this.ctx;
    const t = this.game.s.time;
    const screenR = st.radius / px;
    // Rizières
    if (screenR > 25) {
      for (const f of st.fields) this.drawField(st.x, st.y, f, px);
    }
    if (screenR < 14) {
      // Vue lointaine : un glyphe
      ctx.beginPath();
      ctx.arc(st.x, st.y, px * 5, 0, Math.PI * 2);
      ctx.fillStyle = st.own ? (st.s + st.p >= st.r ? red : blue) : st.rival ? blue : grey;
      ctx.fill();
      ctx.strokeStyle = paper;
      ctx.lineWidth = px * 1.2;
      ctx.stroke();
      return;
    }
    const night = isNight(this.game.s.time);
    const ruins = st.ruinsUntil > t;
    // n'afficher qu'une partie des maisons des villages statistiques, selon leur population
    const shown = st.kind === 'home' ? st.houses.length : Math.max(3, Math.round(st.houses.length * Math.min(1, st.pop / st.cap + 0.25)));
    for (let i = 0; i < shown; i++) {
      const hs = st.houses[i];
      this.drawHouse(st.x + hs.x, st.y + hs.y, hs, px, ruins && i % 3 === 0, night && (i * 7 + Math.floor(rt * 0.3)) % 5 !== 0);
    }
    if (st.kind === 'home') {
      // puits
      ctx.beginPath();
      ctx.arc(14, 6, 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = paper;
      ctx.lineWidth = px * 1.2;
      ctx.stroke();
    }
    if (st.revoltUntil > t) {
      // torches de la révolte
      for (let i = 0; i < 6; i++) {
        const a = rt * 0.7 + i;
        const x = st.x + Math.cos(a) * st.radius * 0.4;
        const y = st.y + Math.sin(a * 1.3) * st.radius * 0.3;
        ctx.beginPath();
        ctx.arc(x, y, px * 3 + Math.sin(rt * 9 + i) * px, 0, Math.PI * 2);
        ctx.fillStyle = '#c0392b';
        ctx.fill();
      }
    }
  }

  private drawField(cx: number, cy: number, f: Rect, px: number) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx + f.x, cy + f.y);
    ctx.rotate(f.rot);
    ctx.strokeStyle = 'rgba(232,230,225,0.35)';
    ctx.lineWidth = px;
    ctx.strokeRect(0, 0, f.w, f.h);
    ctx.beginPath();
    for (let y = 4; y < f.h; y += 4) {
      ctx.moveTo(2, y);
      ctx.lineTo(f.w - 2, y);
    }
    ctx.strokeStyle = 'rgba(232,230,225,0.15)';
    ctx.stroke();
    ctx.restore();
  }

  private drawHouse(x: number, y: number, hs: Rect, px: number, ruined: boolean, lit: boolean) {
    const ctx = this.ctx;
    const w = hs.w;
    const h = hs.h;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(hs.rot * 0.3);
    // corps
    ctx.fillStyle = ink;
    ctx.strokeStyle = paper;
    ctx.lineWidth = px * 1;
    ctx.fillRect(-w / 2, -h * 0.4, w, h * 0.8);
    ctx.strokeRect(-w / 2, -h * 0.4, w, h * 0.8);
    if (lit) {
      ctx.fillStyle = '#c96b3c';
      ctx.fillRect(-w * 0.15, -h * 0.1, w * 0.3, h * 0.3);
    }
    if (!ruined) {
      // toit aux avant-toits relevés
      ctx.beginPath();
      ctx.moveTo(-w * 0.75, -h * 0.25);
      ctx.quadraticCurveTo(-w * 0.45, -h * 0.4, -w * 0.3, -h * 1.05);
      ctx.lineTo(w * 0.3, -h * 1.05);
      ctx.quadraticCurveTo(w * 0.45, -h * 0.4, w * 0.75, -h * 0.25);
      ctx.closePath();
      ctx.fillStyle = '#d9d6cf';
      ctx.fill();
      ctx.stroke();
      if (w / px > 14) {
        ctx.beginPath();
        for (let k = -2; k <= 2; k++) {
          ctx.moveTo(k * w * 0.12, -h * 1.0);
          ctx.lineTo(k * w * 0.2, -h * 0.35);
        }
        ctx.strokeStyle = 'rgba(13,13,18,0.6)';
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(-w * 0.6, -h * 0.3);
      ctx.lineTo(-w * 0.1, -h * 0.9);
      ctx.lineTo(w * 0.2, -h * 0.5);
      ctx.strokeStyle = grey;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawShrines(px: number, rt: number) {
    const ctx = this.ctx;
    const glow = this.game.s.choices.some((c) => c.type === 'beast');
    for (const sh of this.game.s.shrines) {
      const building = this.game.s.time - sh.builtAt < 60 && sh.builtAt > 0;
      ctx.save();
      ctx.translate(sh.x, sh.y);
      const s = 1;
      if (glow) {
        ctx.shadowColor = blue;
        ctx.shadowBlur = 25 + Math.sin(rt * 3) * 10;
      }
      // petit sanctuaire derrière le torii
      ctx.fillStyle = ink;
      ctx.strokeStyle = paper;
      ctx.lineWidth = px;
      ctx.fillRect(-6 * s, -16 * s, 12 * s, 7 * s);
      ctx.strokeRect(-6 * s, -16 * s, 12 * s, 7 * s);
      ctx.beginPath();
      ctx.moveTo(-9, -15);
      ctx.quadraticCurveTo(0, -24, 9, -15);
      ctx.closePath();
      ctx.fillStyle = paper;
      ctx.fill();
      // torii vermillon
      ctx.strokeStyle = building ? grey : red;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-6, 6);
      ctx.lineTo(-5, -6);
      ctx.moveTo(6, 6);
      ctx.lineTo(5, -6);
      ctx.moveTo(-8, -3);
      ctx.lineTo(8, -3);
      ctx.stroke();
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-10, -7);
      ctx.quadraticCurveTo(0, -5, 10, -7);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawVillagers(px: number, rt: number) {
    const ctx = this.ctx;
    for (const v of this.game.s.villagers) {
      if (v.state === 'sleep' && Math.hypot(v.x - v.tx, v.y - v.ty) < 2) continue;
      drawVillager(ctx, v, px, rt);
    }
  }

  private drawYokai(px: number, rt: number, vis: (x: number, y: number, m?: number) => boolean) {
    const g = this.game;
    const y = g.s.rivals.yokai;
    if (!y.active || y.status !== 'hostile') return;
    const n = Math.round(g.rivalPower('yokai') * 120);
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = blue;
    ctx.shadowBlur = 12;
    for (const st of g.own()) {
      if (!vis(st.x, st.y, st.radius)) continue;
      for (let i = 0; i < Math.min(6, n); i++) {
        const a = rt * 0.3 + i * 1.7 + st.id;
        const r = st.radius * (0.7 + 0.3 * Math.sin(rt * 0.5 + i));
        const x = st.x + Math.cos(a) * r;
        const yy = st.y + Math.sin(a * 0.8) * r * 0.7;
        ctx.beginPath();
        ctx.arc(x, yy, Math.max(2, px * 3), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${BLUE_RGB},${0.4 + 0.3 * Math.sin(rt * 2 + i)})`;
        ctx.fill();
        // traînée
        ctx.beginPath();
        ctx.moveTo(x, yy);
        ctx.quadraticCurveTo(x - 6, yy + 6, x - 3, yy + 12);
        ctx.strokeStyle = `rgba(${BLUE_RGB},0.3)`;
        ctx.lineWidth = Math.max(1, px * 1.5);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawAttacks(px: number, rt: number) {
    const g = this.game;
    const ctx = this.ctx;
    for (const a of g.s.attacks) {
      const tg = g.settlement(a.targetId);
      if (!tg) continue;
      const color = a.kind === 'holy' ? blue : a.kind === 'bandits' ? '#b8b4ab' : grey;
      const front = g.attackFront(a);
      // trajet prévu
      ctx.beginPath();
      ctx.moveTo(a.fromX, a.fromY);
      ctx.lineTo(front.x, front.y);
      ctx.setLineDash([px * 4, px * 6]);
      ctx.strokeStyle = 'rgba(139,30,45,0.6)';
      ctx.lineWidth = px * 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      if (a.phase === 'warning') {
        // fumée et corbeaux
        for (let i = 0; i < 4; i++) {
          const k = ((rt * 0.3 + i / 4) % 1);
          ctx.beginPath();
          ctx.arc(a.fromX + Math.sin(k * 6 + i) * 6 * px * 3, a.fromY - k * 60 * Math.max(1, px * 2), (4 + k * 10) * Math.max(1, px * 2), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(138,138,138,${0.35 * (1 - k)})`;
          ctx.fill();
        }
        ctx.strokeStyle = paper;
        ctx.lineWidth = px * 1.2;
        for (let i = 0; i < 3; i++) {
          const ang = rt * 1.2 + (i * Math.PI * 2) / 3;
          const cx = a.fromX + Math.cos(ang) * 25 * Math.max(1, px * 2);
          const cy = a.fromY - 50 * Math.max(1, px * 2) + Math.sin(ang) * 8;
          const w = 4 * Math.max(1, px * 2);
          ctx.beginPath();
          ctx.moveTo(cx - w, cy - w * 0.5);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx + w, cy - w * 0.5);
          ctx.stroke();
        }
        continue;
      }
      const pos = g.attackPos(a);
      const n = Math.max(2, Math.min(26, Math.ceil((a.A / a.A0) * 18)));
      const scale = Math.max(1, px * 2.2);
      const ang = Math.atan2(front.y - a.fromY, front.x - a.fromX);
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / 6);
        const col = (i % 6) - 2.5;
        const ox = -Math.cos(ang) * row * 7 * scale - Math.sin(ang) * col * 6 * scale;
        const oy = -Math.sin(ang) * row * 7 * scale + Math.cos(ang) * col * 6 * scale;
        const x = pos.x + ox;
        const y = pos.y + oy;
        const bob = Math.sin(rt * 8 + i) * 0.6 * scale;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(px, 0.9 * scale * 0.6);
        ctx.beginPath();
        ctx.arc(x, y - 6 * scale + bob, 1.5 * scale, 0, Math.PI * 2);
        ctx.moveTo(x, y - 4.5 * scale + bob);
        ctx.lineTo(x, y);
        ctx.moveTo(x + 2 * scale, y - 9 * scale);
        ctx.lineTo(x + 2 * scale, y + 1 * scale);
        ctx.stroke();
        if (i === 0) {
          // bannière
          ctx.fillStyle = a.kind === 'holy' ? blue : grey;
          ctx.fillRect(x + 2 * scale, y - 9 * scale, 4 * scale, 3 * scale);
        }
      }
      if (a.phase === 'battle') {
        ctx.strokeStyle = paper;
        ctx.lineWidth = Math.max(px, 1);
        for (let i = 0; i < 8; i++) {
          const sx = front.x + Math.sin(rt * 13 + i * 3) * 10 * scale;
          const sy = front.y + Math.cos(rt * 11 + i * 5) * 8 * scale;
          ctx.beginPath();
          ctx.moveTo(sx - 2 * scale, sy - 2 * scale);
          ctx.lineTo(sx + 2 * scale, sy + 2 * scale);
          ctx.stroke();
        }
      }
    }
  }

  private drawNight() {
    const ph = (this.game.s.time % DAY_LENGTH) / DAY_LENGTH;
    // 0 en plein jour, 1 en pleine nuit, avec transitions à l'aube et au crépuscule
    let n = 0;
    if (ph >= EVENING_PRAYER_END) n = Math.min(1, (ph - EVENING_PRAYER_END) / 0.06);
    else if (ph >= WORK_END) n = ((ph - WORK_END) / (EVENING_PRAYER_END - WORK_END)) * 0.4;
    else if (ph < MORNING_PRAYER_END) n = 1 - ph / MORNING_PRAYER_END;
    if (ph > 0.96) n = 1 - (ph - 0.96) / 0.04 * 0.3;
    if (n <= 0) return;
    this.ctx.fillStyle = `rgba(4,5,14,${n * 0.38})`;
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  private drawLabels() {
    const g = this.game;
    const ctx = this.ctx;
    const z = this.cam.z;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const st of g.s.settlements) {
      const sx = (st.x - this.cam.x) * z + this.w / 2;
      const sy = (st.y - this.cam.y) * z + this.cy;
      if (sx < -100 || sx > this.w + 100 || sy < -60 || sy > this.h + 60) continue;
      const big = st.radius * z;
      // de loin, on n'affiche que les grands villages pour éviter que les noms se chevauchent
      const far = (st.kind === 'hamlet' && z < 0.3) || ((st.kind === 'town' || st.kind === 'village') && z < 0.1);
      if (st.kind !== 'home' && (big < 3 || far)) continue;
      const y = sy + Math.max(10, big * 1.05);
      ctx.font = `${st.kind === 'home' ? 15 : 13}px Cinzel, serif`;
      ctx.fillStyle = 'rgba(13,13,18,0.7)';
      const label = st.name;
      const wdt = ctx.measureText(label).width;
      ctx.fillRect(sx - wdt / 2 - 4, y - 2, wdt + 8, 32);
      ctx.fillStyle = paper;
      ctx.fillText(label, sx, y);
      ctx.font = '12px "IM Fell English", serif';
      let sub: string;
      if (!st.own) {
        ctx.fillStyle = st.rival ? blue : grey;
        sub = st.rival ? 'hostile · voué à un rival' : 'hostile';
      } else {
        ctx.fillStyle = st.s + st.p >= st.r ? '#c85566' : blue;
        sub = `${g.believersOf(st)} croyants / ${Math.floor(st.pop)}`;
      }
      ctx.fillText(sub, sx, y + 16);
    }
  }
}

// ---------------------------------------------------------------------------

function isNight(t: number) {
  const ph = (t % DAY_LENGTH) / DAY_LENGTH;
  return ph >= EVENING_PRAYER_END - 0.02 || ph < MORNING_PRAYER_END * 0.5;
}

/** Contour irrégulier (côte, île), déterministe. */
function coastPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, seed: number, reverse = false) {
  const n = 90;
  for (let i = 0; i <= n; i++) {
    const k = reverse ? n - i : i;
    const a = (k / n) * Math.PI * 2;
    const rr = r * (1 + 0.06 * Math.sin(a * 5 + seed) + 0.04 * Math.sin(a * 11 + seed * 2.3) + 0.02 * Math.sin(a * 23 + seed));
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function drawVillager(ctx: CanvasRenderingContext2D, v: Villager, px: number, rt: number) {
  const believer = v.s + v.p >= 0.5;
  const rival = v.r > v.s + v.p;
  const sick = v.state === 'sick';
  ctx.strokeStyle = sick ? grey : rival ? blue : paper;
  ctx.lineWidth = Math.max(px * 1.1, 0.7);
  const x = v.x;
  const y = v.y;
  const step = Math.sin(v.anim * 2) * 1.4;
  ctx.beginPath();
  if (v.state === 'kneel' || v.state === 'pray') {
    // agenouillé, tête inclinée
    ctx.moveTo(x - 1.5, y);
    ctx.lineTo(x + 1.5, y);
    ctx.moveTo(x, y);
    ctx.lineTo(x + 1.2, y - 2.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 2, y - 3.4, 1.3, 0, Math.PI * 2);
  } else {
    ctx.moveTo(x - step * 0.6, y);
    ctx.lineTo(x, y - 2.5);
    ctx.lineTo(x + step * 0.6, y);
    ctx.moveTo(x, y - 2.5);
    ctx.lineTo(x, y - 5.2);
    if (v.state === 'fight') {
      ctx.moveTo(x + 1.6, y - 8);
      ctx.lineTo(x + 1.6, y + 0.5);
    } else if (v.state === 'work') {
      // chapeau de paille
      ctx.moveTo(x - 2.4, y - 6.4);
      ctx.lineTo(x, y - 8.2);
      ctx.lineTo(x + 2.4, y - 6.4);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - 6.4, 1.2, 0, Math.PI * 2);
  }
  ctx.fillStyle = ink;
  ctx.fill();
  ctx.stroke();
  if (believer && px < 0.6) {
    ctx.beginPath();
    ctx.arc(x, y - 10 - Math.sin(rt * 2 + v.id) * 0.4, 0.8, 0, Math.PI * 2);
    ctx.fillStyle = '#c0394b';
    ctx.fill();
  }
}

/** Grandes silhouettes des bêtes sacrées (blanc cassé, halo bleu). */
export function drawBeast(ctx: CanvasRenderingContext2D, id: BeastId, dragon: boolean, x: number, y: number, s: number, rt: number, facing: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s * facing, s);
  ctx.shadowColor = blue;
  ctx.shadowBlur = 14;
  ctx.fillStyle = paper;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.9;
  ctx.lineJoin = 'round';
  const bob = Math.sin(rt * 3) * 0.6;
  const leg = (lx: number, phase: number, len = 9) => {
    ctx.beginPath();
    ctx.moveTo(lx, 3);
    ctx.lineTo(lx + Math.sin(rt * 5 + phase) * 1.5, 3 + len);
    ctx.strokeStyle = paper;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.9;
  };
  switch (id) {
    case 'kitsune': {
      leg(-7, 0); leg(-4, 2); leg(6, 1); leg(9, 3);
      ctx.beginPath(); // queue
      ctx.moveTo(-10, -1);
      ctx.bezierCurveTo(-22, -4, -26, -18 + bob, -16, -20 + bob);
      ctx.bezierCurveTo(-20, -12, -14, -6, -8, 2);
      ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 12, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); // tête
      ctx.moveTo(9, -3); ctx.lineTo(12, -12); ctx.lineTo(14, -8); ctx.lineTo(17, -12); ctx.lineTo(17, -6); ctx.lineTo(23, -3); ctx.lineTo(14, -1); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = red; ctx.beginPath(); ctx.arc(16, -5.5, 0.9, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'cerf': {
      leg(-8, 0, 12); leg(-5, 2, 12); leg(6, 1, 12); leg(9, 3, 12);
      ctx.beginPath(); ctx.ellipse(0, 0, 12, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(8, -3); ctx.lineTo(12, -13); ctx.lineTo(15, -12); ctx.lineTo(13, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(15, -14, 4, 2.2, 0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = paper; ctx.lineWidth = 1.3;
      ctx.beginPath(); // bois
      ctx.moveTo(13, -16); ctx.lineTo(10, -24); ctx.lineTo(6, -27); ctx.moveTo(11, -21); ctx.lineTo(15, -25);
      ctx.moveTo(15, -16); ctx.lineTo(17, -24); ctx.lineTo(21, -27); ctx.moveTo(17, -21); ctx.lineTo(13, -26);
      ctx.stroke();
      for (let i = 0; i < 5; i++) { ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(-6 + i * 3, -1 + (i % 2), 0.8, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case 'grue': {
      ctx.strokeStyle = paper; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-1, 3); ctx.lineTo(-2, 18); ctx.moveTo(2, 3); ctx.lineTo(3, 18); ctx.stroke();
      ctx.strokeStyle = ink; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.ellipse(0, 0, 10, 5, -0.15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); // aile
      ctx.moveTo(-6, -2); ctx.quadraticCurveTo(-2, -14 + bob * 3, 6, -4); ctx.stroke();
      ctx.fillStyle = ink; ctx.beginPath(); ctx.moveTo(-10, -1); ctx.lineTo(-15, 2); ctx.lineTo(-9, 3); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = paper; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(7, -2); ctx.quadraticCurveTo(14, -10, 9, -20); ctx.stroke();
      ctx.fillStyle = paper; ctx.beginPath(); ctx.arc(9, -21, 2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = paper; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, -21); ctx.lineTo(17, -19); ctx.stroke();
      ctx.fillStyle = red; ctx.beginPath(); ctx.arc(8.5, -22.5, 1.1, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'loup': {
      leg(-8, 0, 10); leg(-5, 2, 10); leg(6, 1, 10); leg(9, 3, 10);
      ctx.beginPath(); ctx.moveTo(-12, -1); ctx.quadraticCurveTo(-20, 0, -21, 8); ctx.quadraticCurveTo(-17, 4, -11, 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 13, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(9, -4); ctx.lineTo(13, -12); ctx.lineTo(15, -8); ctx.lineTo(17, -11); ctx.lineTo(17, -6); ctx.lineTo(24, -2); ctx.lineTo(15, 1); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(16.5, -5, 0.8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-4, -2); ctx.lineTo(0, -6); ctx.lineTo(4, -2); ctx.lineTo(8, -5); ctx.stroke();
      break;
    }
    case 'koi': {
      if (dragon) {
        ctx.strokeStyle = paper; ctx.lineCap = 'round';
        for (let pass = 0; pass < 2; pass++) {
          ctx.lineWidth = pass === 0 ? 6 : 1;
          ctx.strokeStyle = pass === 0 ? paper : ink;
          ctx.beginPath();
          for (let i = 0; i <= 30; i++) {
            const k = i / 30;
            const xx = -26 + k * 46;
            const yy = Math.sin(k * 9 - rt * 3) * 5;
            if (i === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
          }
          ctx.stroke();
        }
        const hy = Math.sin(9 - rt * 3) * 5;
        ctx.fillStyle = paper; ctx.strokeStyle = ink; ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(18, hy - 4); ctx.lineTo(28, hy - 2); ctx.lineTo(28, hy + 2); ctx.lineTo(18, hy + 4); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = paper; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(20, hy - 4); ctx.lineTo(16, hy - 11); ctx.moveTo(23, hy - 3); ctx.lineTo(21, hy - 10);
        ctx.moveTo(28, hy); ctx.quadraticCurveTo(34, hy + 6, 30, hy + 10); ctx.stroke();
        ctx.fillStyle = red; ctx.beginPath(); ctx.arc(24, hy - 1, 1, 0, Math.PI * 2); ctx.fill();
      } else {
        const wag = Math.sin(rt * 4) * 3;
        ctx.beginPath(); ctx.moveTo(-11, 0); ctx.lineTo(-19, -6 + wag); ctx.lineTo(-17, 0); ctx.lineTo(-19, 6 + wag); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(0, 0, 13, 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = red;
        ctx.beginPath(); ctx.ellipse(3, -1.5, 4, 2.4, 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(-5, 1, 3, 2, -0.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(9, -1.5, 0.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = paper; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(12, 1); ctx.quadraticCurveTo(16, 3, 15, 6); ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}
