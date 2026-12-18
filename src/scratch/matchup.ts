/* Matchup valuation using the CPU's sampled move distribution. */
import { S, Mon, cpuChoose, speedOf, isDamaging, mulberry32, cloneMon, moveAcc } from './engine';
import { expDmg, bestMove } from './policy';

const distCache = new Map<string, Record<string, number>>();
export function aiDist(opp: Mon, me: Mon, srP: boolean): Record<string, number> {
  const hb = (m: Mon) => Math.min(3, Math.floor(4 * m.hp / m.maxhp));
  const key = [opp.name, me.name, opp.first, srP, hb(me), hb(opp), opp.status, me.status, [...opp.used].sort().join('/'), opp.encore?.move].join('|');
  const c = distCache.get(key); if (c) return c;
  const out: Record<string, number> = {};
  const N = 24;
  for (let k = 0; k < N; k++) {
    const st: S = { p: [cloneMon(me)], c: [cloneMon(opp)], pa: 0, ca: 0, srP, srC: false, turn: 0, rng: mulberry32(k * 7 + 3) };
    const mv = cpuChoose(st); out[mv] = (out[mv] || 0) + 1 / N;
  }
  distCache.set(key, out); return out;
}
export function incoming(opp: Mon, me: Mon, srP: boolean, chosenVs: Mon = me): { first: number; later: number } {
  const d = aiDist(opp, chosenVs, srP);
  let first = 0, dmgP = 0, dmgSum = 0;
  for (const [mv, p] of Object.entries(d)) {
    const a = moveAcc(mv); const acc = M_CFG.noAccIn && a !== true ? a / 100 : 1;
    const e = isDamaging(mv) ? expDmg(opp, me, mv) / acc : 0;
    first += p * e; if (isDamaging(mv)) { dmgP += p; dmgSum += p * e; }
  }
  // after a status move is spent, assume the best damaging move
  if (chosenVs !== me) return { first, later: incoming(opp, me, srP).later };
  const later = dmgP > 0.5 ? dmgSum / dmgP : Math.max(first, ...opp.t.moves.filter(isDamaging).filter(m => m !== 'Fake Out').map(m => expDmg(opp, me, m)));
  return { first, later: Math.max(1, later) };
}
// Expected-value 1v1 race. >1: I win (1 + my hp frac left). <=0: I lose (minus opp hp frac left).
export const M_CFG = { pess: 1.0, noAccIn: false };
export function matchup(me: Mon, opp: Mon, switchingIn: boolean, srP: boolean, outgoing?: Mon): number {
  let hp = me.hp, ohp = opp.hp;
  const inc0 = incoming(opp, me, srP, switchingIn && outgoing ? outgoing : me);
  const inc = { first: inc0.first * M_CFG.pess, later: inc0.later * M_CFG.pess };
  if (switchingIn) { hp -= inc.first; if (srP) hp -= me.maxhp / 8; }
  if (hp <= 0) return -1.2;
  const out = Math.max(0.5, bestMove(me, opp).d);
  const faster = speedOf(me) > speedOf(opp);
  let firstHit = !switchingIn;
  for (let t = 0; t < 30; t++) {
    const theirs = firstHit ? inc.first : inc.later; firstHit = false;
    if (faster) { ohp -= out; if (ohp <= 0) return 1 + hp / me.maxhp; hp -= theirs; if (hp <= 0) return -ohp / opp.maxhp; }
    else { hp -= theirs; if (hp <= 0) return -ohp / opp.maxhp; ohp -= out; if (ohp <= 0) return 1 + hp / me.maxhp; }
  }
  return 0;
}
