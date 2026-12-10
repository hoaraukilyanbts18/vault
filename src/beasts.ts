import type { BeastId } from './types.ts';

export interface BeastDef {
  id: BeastId;
  name: string;
  bonus: string;
  drawback: string;
  card: string;
}

export const BEASTS: Record<BeastId, BeastDef> = {
  kitsune: {
    id: 'kitsune', name: 'Renard blanc (kitsune)',
    bonus: 'M +0,15 et un voyageur arrive toutes les 60 s',
    drawback: 'le temple bouddhiste gagne 0,01 de puissance',
    card: 'illusion',
  },
  cerf: {
    id: 'cerf', name: 'Cerf sacré',
    bonus: 'bonheur +0,1 en permanence',
    drawback: 's’il est blessé par des bandits, le bonus disparaît 5 min',
    card: 'foretvive',
  },
  grue: {
    id: 'grue', name: 'Grue',
    bonus: 'l’érosion de la foi sincère est divisée par 2',
    drawback: 'M +0,05 seulement',
    card: 'longuevie',
  },
  loup: {
    id: 'loup', name: 'Loup (ōkami)',
    bonus: 'bandits et yokai attaquent deux fois moins',
    drawback: 'la peur augmente de 0,01 par minute',
    card: 'rugissement',
  },
  koi: {
    id: 'koi', name: 'Carpe koï',
    bonus: 'M +0,05, puis +0,05 toutes les 5 min jusqu’à +0,5 (elle devient dragon)',
    drawback: 'lente à démarrer',
    card: 'crue',
  },
};

export const BEAST_IDS = Object.keys(BEASTS) as BeastId[];
