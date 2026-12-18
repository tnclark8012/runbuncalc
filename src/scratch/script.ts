/* Scripted, explainable player policy for Chelle. Knobs are in Cfg so MC can compare variants. */
import { S, Mon, PAction, active, foe, cloneS, cpuChoose, cpuMaxDamage, speedOf, isDamaging, mulberry32, Policy, Replace } from './engine';
import { expDmg, bestMove, minDmg } from './policy';
import { matchup, M_CFG, aiDist } from './matchup';

export interface Cfg {
  encore: boolean;        // Salazzle Encore tricks vs Togekiss / Delcatty
  bait: boolean;          // send Grass-Knot bait vs Togekiss, then pivot to Salazzle
  delcattyPivot: boolean; // switch Salazzle in on Delcatty's Fake Out turn
  yawn: boolean;          // Musharna Yawn vs bulky foes
  spin: boolean;          // Eldegoss Rapid Spin when rocks are up and it's safe
  salMin: number;         // min Salazzle HP fraction to commit to the Encore plan
  margin: number;         // matchup gain needed to hard switch
  pess: number;           // incoming damage multiplier for risk aversion
  roles: Record<string, string[]>; // my mon -> CPU mons it is reserved for
  reservePen: number;
  delcattyFB: boolean;
  danger?: number;        // if a likely CPU move (p>=danger) can KO me before I KO it, switch to a winning matchup
  noAccIn?: boolean;      // matchup assumes CPU moves always hit
  togePivot?: number;    // hard-switch to Salazzle vs Togekiss when P(Grass Knot or Draining Kiss into current mon) >= this
  salTogeHp?: number;     // min Salazzle HP (abs) to take on an unpoisoned Togekiss
  togeTV?: boolean;       // Salazzle vs unlocked Togekiss: Toxic then Venoshock (Togekiss always Air Cutters Salazzle)
  noHardSal?: boolean;    // never hard-switch Salazzle into Togekiss except on a predicted Grass Knot
  salDirect?: boolean;    // free-switch Salazzle straight into Togekiss instead of a Grass Knot bait
    // after Encoring Delcatty, Flame Burst (drop it <50% so it can't switch) instead of Toxic
}
export const DEFAULT: Cfg = { encore: true, bait: true, delcattyPivot: true, yawn: true, spin: true, salMin: 0.5, margin: 0.4, pess: 1.15, reservePen: 0.6, delcattyFB: false, togeTV: true, noHardSal: true, salDirect: true, salTogeHp: 78,
  roles: { Salazzle: ['Togekiss', 'Delcatty'], Musharna: ['Slowbro-Galar'], Eldegoss: ['Rhydon'], Diggersby: ['Slowbro-Galar'] } };

const HARMLESS_LOCK = (opp: Mon, me: Mon, mv?: string) => {
  if (!mv) return false;
  if (mv === 'Fake Out' || mv === 'Stealth Rock' || mv === 'Sing' || mv === 'Slack Off') return true;
  if (mv === 'Mystical Fire') return false; // SpA drops wreck Venoshock
  return isDamaging(mv) && expDmg(opp, { ...me, hp: me.maxhp }, mv) < Math.min(me.hp * 0.3, me.maxhp * 0.12);
};

const i_ok = (s: S) => active(s, 'p').trap <= 0;
function idxOf(s: S, name: string) { return s.p.findIndex(m => m.name === name); }
function alive(s: S, name: string, frac = 0) { const i = idxOf(s, name); return i >= 0 && s.p[i].hp > s.p[i].maxhp * frac ? i : -1; }

const baitCache = new Map<string, boolean>();
export function cpuGrassKnotsVs(s: S, i: number): boolean {
  const key = s.p[i].name;
  if (baitCache.has(key)) return baitCache.get(key)!;
  let gk = 0;
  for (let k = 0; k < 20; k++) {
    const t = cloneS(s); t.log = undefined; t.rng = mulberry32(k + 1); t.pa = i;
    t.p[i] = { ...t.p[i], hp: t.p[i].maxhp, status: '' };
    if (cpuChoose(t) === 'Grass Knot') gk++;
  }
  const r = gk >= 18; baitCache.set(key, r); return r;
}

export function scripted(cfg: Cfg = DEFAULT): { pol: Policy; rep: Replace } {
  const sal = (s: S) => alive(s, 'Salazzle', cfg.salMin);
  // preserve Salazzle for its Encore job while Togekiss/Delcatty live
  const keepSal = (s: S, m: Mon) => {
    const r = cfg.roles[m.name]; if (!r) return false;
    return !r.includes(foe(s, 'p').name) && s.c.some(c => c.hp > 0 && r.includes(c.name));
  };
  const pol: Policy = (s: S) => {
    M_CFG.pess = cfg.pess; M_CFG.noAccIn = !!cfg.noAccIn;
    const me = active(s, 'p'), opp = foe(s, 'p');
    if (me.charging) return { kind: 'move', move: me.charging };
    if (me.encore) return { kind: 'move', move: me.encore.move };
    const has = (m: string) => (me.t.moves as string[]).includes(m);

    // Salazzle Encore play
    if (cfg.encore && me.name === 'Salazzle') {
      if (opp.encore) {
        if (opp.status === '' && opp.encore.turns >= 2 && !(cfg.delcattyFB && opp.name === 'Delcatty')) return { kind: 'move', move: 'Toxic' };
        const v = expDmg(me, opp, 'Venoshock'), f = expDmg(me, opp, 'Flame Burst');
        return { kind: 'move', move: v >= f ? 'Venoshock' : 'Flame Burst' };
      }
      if (!opp.first && opp.lastMove && HARMLESS_LOCK(opp, me, opp.lastMove) && speedOf(me) > speedOf(opp)) return { kind: 'move', move: 'Encore' };
      if (cfg.togeTV && opp.name === 'Togekiss' && me.b.spa >= 0) {
        const bm = bestMove(me, opp);
        if (minDmg(me, opp, bm.mv) >= opp.hp) return { kind: 'move', move: bm.mv };
        return { kind: 'move', move: opp.status === '' ? 'Toxic' : 'Venoshock' };
      }
    }
    const salT = (s: S) => { const i = idxOf(s, 'Salazzle'); return i >= 0 && s.p[i].hp >= (cfg.salTogeHp ?? 0) ? i : -1; };
    if (cfg.togePivot && opp.name === 'Togekiss' && !opp.encore && me.name !== 'Salazzle' && salT(s) >= 0 && i_ok(s)) {
      const d = aiDist(opp, me, s.srP);
      if ((d['Grass Knot'] || 0) + (d['Draining Kiss'] || 0) >= cfg.togePivot) return { kind: 'switch', to: salT(s) };
    }
    // Togekiss: pivot bait -> Salazzle
    if (cfg.encore && cfg.bait && opp.name === 'Togekiss' && !opp.encore && me.name !== 'Salazzle' && sal(s) >= 0) {
      if (cpuGrassKnotsVs(s, s.pa)) return { kind: 'switch', to: sal(s) };
    }
    // Delcatty: Salazzle eats Fake Out, then Encores
    if (cfg.encore && cfg.delcattyPivot && opp.name === 'Delcatty' && opp.first && me.name !== 'Salazzle' && sal(s) >= 0) {
      return { kind: 'switch', to: sal(s) };
    }
    // Yawn
    if (cfg.yawn && has('Yawn') && opp.status === '' && opp.yawn === 0 && !opp.encore) {
      const inc = Math.max(...opp.t.moves.map(m => expDmg(opp, me, m)));
      if (inc < me.hp * 0.35 && bestMove(me, opp).d < opp.hp * 0.5) return { kind: 'move', move: 'Yawn' };
    }
    // Rapid Spin
    if (cfg.spin && has('Rapid Spin') && s.srP) {
      const inc = Math.max(...opp.t.moves.map(m => expDmg(opp, me, m)));
      if (inc < me.hp * 0.3 && bestMove(me, opp).d < opp.hp) return { kind: 'move', move: 'Rapid Spin' };
    }
    const r = matchup(me, opp, false, s.srP);
    if (cfg.danger && me.trap <= 0 && opp.status !== 'slp' && !opp.encore) {
      const d = aiDist(opp, me, s.srP);
      const maxHit = Math.max(0, ...Object.entries(d).filter(([m, p]) => p >= cfg.danger! && isDamaging(m)).map(([m]) => cpuMaxDamage(opp, me, m)));
      const bm = bestMove(me, opp);
      const iKoFirst = speedOf(me) > speedOf(opp) && minDmg(me, opp, bm.mv) >= opp.hp;
      if (maxHit >= me.hp && !iKoFirst) {
        let bi = -1, bv = 1;
        s.p.forEach((m, i) => { if (i === s.pa || m.hp <= 0) return; if (cfg.noHardSal && opp.name === 'Togekiss' && m.name === 'Salazzle') return; const v = matchup(m, opp, true, s.srP, me) - (keepSal(s, m) ? cfg.reservePen : 0); if (v > bv) { bv = v; bi = i; } });
        if (bi >= 0) return { kind: 'switch', to: bi };
      }
    }
    if (r < 1 && me.trap <= 0 && opp.status !== 'slp') {
      let bi = -1, bv = r + cfg.margin;
      s.p.forEach((m, i) => { if (i === s.pa || m.hp <= 0) return; if (cfg.noHardSal && opp.name === 'Togekiss' && m.name === 'Salazzle') return; const v = matchup(m, opp, true, s.srP, me) - (keepSal(s, m) ? cfg.reservePen : 0); if (v > bv) { bv = v; bi = i; } });
      if (bi >= 0) return { kind: 'switch', to: bi };
    }
    const bm = bestMove(me, opp);
    if (has('Dig') && speedOf(me) > speedOf(opp) && expDmg(me, opp, 'Dig') * 2 >= 1.1 * Math.max(...me.t.moves.filter(m => m !== 'Dig').map(m => expDmg(me, opp, m)))) {
      if (bm.d < opp.hp) return { kind: 'move', move: 'Dig' };
    }
    return { kind: 'move', move: bm.mv };
  };
  const rep: Replace = (s: S) => {
    M_CFG.pess = cfg.pess; M_CFG.noAccIn = !!cfg.noAccIn;
    const opp = foe(s, 'p');
    if (cfg.salDirect && opp.name === 'Togekiss') { const i = idxOf(s, 'Salazzle'); if (i >= 0 && i !== s.pa && s.p[i].hp >= (cfg.salTogeHp ?? 1)) return i; }
    if (cfg.encore && cfg.bait && opp.name === 'Togekiss' && !opp.encore && sal(s) >= 0) {
      // free switch-in of a Grass Knot bait; the bait then pivots to Salazzle
      const baits = s.p.map((m, i) => i).filter(i => i !== s.pa && s.p[i].hp > 0 && s.p[i].name !== 'Salazzle' && cpuGrassKnotsVs(s, i));
      if (baits.length) return baits.sort((a, b) => s.p[b].hp - s.p[a].hp)[0];
    }
    if (cfg.encore && opp.name === 'Delcatty' && opp.first && sal(s) >= 0) return sal(s);
    let best = -1, bs = -Infinity;
    s.p.forEach((m, i) => {
      if (m.hp <= 0 || i === s.pa) return;
      const v = matchup(m, opp, false, s.srP) - (keepSal(s, m) ? cfg.reservePen : 0); if (v > bs) { bs = v; best = i; }
    });
    return best;
  };
  return { pol, rep };
}
