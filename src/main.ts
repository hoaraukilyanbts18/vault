// Point d'entrée : crée la partie, l'affichage, l'interface, et fait tourner la boucle.

import './style.css';
import { Game } from './game.ts';
import { Renderer } from './render.ts';
import { clearSave, loadGame, saveGame } from './save.ts';
import { UI } from './ui.ts';

const STEP = 0.1; // pas de simulation fixe : 0,1 s de jeu

const saved = loadGame();
let game = new Game(saved ?? undefined);
const canvas = document.getElementById('world') as HTMLCanvasElement;
const renderer = new Renderer(canvas, game);

const ui = new UI(document.getElementById('ui')!, game, renderer, {
  onNewGame: () => {
    clearSave();
    game = new Game();
    renderer.setGame(game);
    ui.setGame(game);
    saveGame(game.s);
  },
  onContinue: () => {},
  onSave: () => saveGame(game.s),
});
ui.showTitle(saved !== null);

// Sauvegarde automatique
setInterval(() => {
  if (!ui.blocking || game.currentChoice()) saveGame(game.s);
}, 20000);
window.addEventListener('beforeunload', () => saveGame(game.s));

// Boucle principale : simulation à pas fixe + rendu à chaque image
let last = performance.now();
let acc = 0;
function frame(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (!ui.blocking) {
    acc += dt * ui.speed;
    let steps = 0;
    while (acc >= STEP && steps < 80) {
      game.tick(STEP);
      acc -= STEP;
      steps++;
    }
    if (steps >= 80) acc = 0;
  }
  renderer.draw(now / 1000);
  ui.update(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Accès depuis la console du navigateur, pratique pour tester : window.sumi.game
(window as unknown as { sumi: unknown }).sumi = { get game() { return game; }, renderer, ui };
