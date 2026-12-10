// Simulation sans affichage pour équilibrer le jeu.
// Un bot simple joue la carte la plus utile dès qu'il peut.
// Lancer : npm run sim   (ou : node scripts/sim.ts 180  pour 180 minutes)

declare const process: { argv: string[] };
import { Game } from '../src/game.ts';
import { CARDS } from '../src/cards.ts';
import { TIERS } from '../src/config.ts';

const minutes = Number(process.argv[2] ?? 180);
const g = new Game();
g.onLog = (e) => {
  if (/Palier|bête|Victoire|Défaite|soulève|dieu de l’archipel|rival|yokai|kami|temple/i.test(e.text)) {
    console.log(`[${(e.t / 60).toFixed(1).padStart(5)} min] ${e.text}`);
  }
};

const priority = ['courage', 'mur', 'foudre', 'brouillard', 'rugissement', 'illusion', 'orage', 'guerison', 'longuevie', 'sanctuaire', 'pelerins', 'signe', 'recolte', 'lanternes', 'pretre', 'purification', 'oracle', 'pluie', 'offrande', 'foretvive', 'crue', 'presage'];

const dt = 0.25;
let nextReport = 0;
for (let step = 0; step < (minutes * 60) / dt; step++) {
  // Résoudre les choix
  let c = g.currentChoice();
  while (c) {
    if (c.type === 'tierCard') g.chooseTierCard(c.options[0]);
    else if (c.type === 'beast') g.chooseBeast(c.options[0]);
    else if (c.type === 'fate') g.chooseFate('clemence');
    else g.dismissVictory();
    c = g.currentChoice();
  }
  // Jouer
  const hand = g.hand().filter((x) => x !== null);
  hand.sort((a, b) => priority.indexOf(a!.defId) - priority.indexOf(b!.defId));
  for (const ci of hand) if (ci && !g.whyNot(ci) && CARDS[ci.defId].id !== 'peur') g.playCard(ci.uid);
  // Main bloquée (aucune carte n'a de cible) : on relance
  if (g.hand().every((ci) => !ci || (CARDS[ci.defId].blocked?.(g) ?? null) !== null)) g.reroll();
  if (g.s.rivals.yokai.active && g.s.rivals.yokai.status === 'hostile') {
    if (!g.tameYokai() && g.s.rivals.yokai.power > 0.006) g.exorcise();
  }
  if (g.s.rivals.temple.active && g.s.rivals.temple.status === 'hostile') g.coexistTemple();
  g.tick(dt);

  if (g.s.time >= nextReport) {
    nextReport += 600;
    console.log(
      `  t=${(g.s.time / 60).toFixed(0).padStart(3)} min | palier ${g.s.tier} ${TIERS[g.s.tier - 1].name.padEnd(8)} | croyants ${g.believers()} / pop ${g.population()} | P=${g.lastProduction().toFixed(1)}/s | M=${g.multiplier().toFixed(2)} | foi s=${g.home().s.toFixed(2)} p=${g.home().p.toFixed(2)} r=${g.home().r.toFixed(2)} h=${g.home().h.toFixed(2)}`,
    );
  }
}
console.log('\nStats :', g.s.stats, '| croyants max', g.s.maxBelievers);
