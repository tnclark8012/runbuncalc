import { Pokemon } from '@smogon/calc';
import { moveAcc, S, Mon, PAction, active, foe, damageRolls, critChance, speedOf, isDamaging, cpuMaxDamage, newBattle, runBattle, mulberry32, Policy, Replace, cloneS, runTurn, winner, handleFaints } from './engine';
import { gen } from '../extensions/configuration';

const md = (name: string) => gen.moves.get(name.toLowerCase().replace(/[^a-z0-9]/g, '') as any)!;

export function expDmg(att: Mon, def: Mon, mv: string): number {
  if (!isDamaging(mv)) return 0;
  if (mv === 'Fake Out' && !att.first) return 0;
  const r = damageRolls(att, def, mv, false);
  const pc = critChance(att, def, mv);
  const avg = r.reduce((a, b) => a + b, 0) / 16;
  const hits = mv === 'Dual Wingbeat' || mv === 'Double Kick' ? 2 : mv === 'Pin Missile' ? 3.1 : 1;
  const a = moveAcc(mv); const acc = a === true ? 1 : a / 100;
  return Math.min(def.hp, avg * hits * (1 + pc * 0.5)) * acc * (mv === 'Dig' ? 0.5 : 1);
}
export function minDmg(att: Mon, def: Mon, mv: string): number {
  if (!isDamaging(mv) || (mv === 'Fake Out' && !att.first)) return 0;
  const r = damageRolls(att, def, mv, false);
  const hits = mv === 'Dual Wingbeat' || mv === 'Double Kick' ? 2 : mv === 'Pin Missile' ? 2 : 1;
  return r[0] * hits;
}
export function maxIncoming(att: Mon, def: Mon): number {
  return Math.max(0, ...att.t.moves.filter(isDamaging).filter(m => !(m === 'Fake Out' && !att.first)).filter(m => !(m === 'Last Resort' && !att.t.moves.filter(x => x !== 'Last Resort').every(x => att.used.has(x)) && !att.used.has('Fake Out') && !att.first)).map(m => {
    const pc = critChance(att, def, m);
    return cpuMaxDamage(att, def, m) * (pc >= 1 ? 1 : 1);
  }));
}
export function bestMove(me: Mon, opp: Mon): { mv: string; d: number } {
  let best = { mv: me.t.moves[0], d: -1 };
  for (const mv of me.t.moves) { const d = expDmg(me, opp, mv); if (d > best.d) best = { mv, d }; }
  return best;
}
export const greedy: Policy = (s: S) => {
  const me = active(s, 'p'), opp = foe(s, 'p');
  return { kind: 'move', move: bestMove(me, opp).mv };
};
export const greedyReplace: Replace = (s: S) => {
  let best = -1, bs = -Infinity;
  s.p.forEach((m, i) => { if (m.hp <= 0 || i === s.pa) return; const sc = bestMove(m, foe(s, 'p')).d / foe(s, 'p').hp - maxIncoming(foe(s, 'p'), m) / m.hp; if (sc > bs) { bs = sc; best = i; } });
  return best;
};
