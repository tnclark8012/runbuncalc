import { S, Mon, PAction, active, foe, cloneS, runTurn, winner, handleFaints, runBattle, mulberry32, Policy, Replace, isDamaging, speedOf, critChance } from './engine';
import { expDmg, maxIncoming, bestMove } from './policy';

export function legal(s: S): PAction[] {
  const P = active(s, 'p');
  if (P.charging) return [{ kind: 'move', move: P.charging }];
  const out: PAction[] = [];
  if (P.encore) out.push({ kind: 'move', move: P.encore.move });
  else for (const mv of P.t.moves) {
    if (mv === 'Fake Out' && !P.first) continue;
    out.push({ kind: 'move', move: mv });
  }
  if (P.trap <= 0) s.p.forEach((m, i) => { if (i !== s.pa && m.hp > 0) out.push({ kind: 'switch', to: i }); });
  return out;
}

// Heuristic base policy used inside rollouts.
export const base: Policy = (s: S) => {
  const me = active(s, 'p'), opp = foe(s, 'p');
  if (me.charging) return { kind: 'move', move: me.charging };
  if (me.encore) return { kind: 'move', move: me.encore.move };
  const has = (m: string) => (me.t.moves as string[]).includes(m);
  if (has('Encore') && !opp.encore && opp.lastMove && !opp.first && speedOf(me) > speedOf(opp)) {
    const lmDmg = isDamaging(opp.lastMove) ? expDmg(opp, me, opp.lastMove) : 0;
    if (lmDmg < me.hp * 0.2 && opp.lastMove !== 'Stealth Rock') return { kind: 'move', move: 'Encore' };
  }
  if (has('Toxic') && opp.status === '' && opp.hp > opp.maxhp * 0.5 && (opp.encore || maxIncoming(opp, me) < me.hp * 0.4) && !opp.t.types.includes('Steel')) return { kind: 'move', move: 'Toxic' };
  if (has('Yawn') && opp.status === '' && opp.yawn === 0 && maxIncoming(opp, me) < me.hp * 0.4 && bestMove(me, opp).d < opp.hp * 0.4) return { kind: 'move', move: 'Yawn' };
  // race-based switching
  const r = race(me, opp, false);
  if (r < 0 && me.trap <= 0) {
    let bi = -1, bv = r;
    s.p.forEach((m, i) => { if (i === s.pa || m.hp <= 0) return; const v = race(m, opp, true, s.srP); if (v > bv + 0.5) { bv = v; bi = i; } });
    if (bi >= 0) return { kind: 'switch', to: bi };
  }
  return { kind: 'move', move: bestMove(me, opp).mv };
};

function avgIncoming(att: Mon, def: Mon): number {
  return Math.max(1, ...att.t.moves.map(m => expDmg(att, def, m)));
}
// >0: me wins the 1v1 race; magnitude ~ hp fraction left
export function race(me: Mon, opp: Mon, switchingIn: boolean, sr = false): number {
  let hp = me.hp;
  const inc = avgIncoming(opp, me);
  if (switchingIn) { hp -= inc; if (sr) hp -= me.maxhp * 0.125; }
  if (hp <= 0) return -2;
  const out = Math.max(1, bestMove(me, opp).d);
  const myT = Math.ceil(opp.hp / out), thT = Math.ceil(hp / inc);
  const faster = speedOf(me) > speedOf(opp);
  const win = faster ? myT <= thT : myT < thT;
  const left = (hp - inc * (faster ? myT - 1 : myT)) / me.maxhp;
  return win ? 0.2 + Math.max(0, left) : -1 + Math.min(1, (myT > 0 ? 1 / myT : 0)) * 0;
}
export const baseReplace: Replace = (s: S) => {
  let best = -1, bs = -Infinity;
  const opp = foe(s, 'p');
  s.p.forEach((m, i) => {
    if (m.hp <= 0 || i === s.pa) return;
    const faster = speedOf(m) > speedOf(opp);
    const out = bestMove(m, opp).d / opp.hp, inc = maxIncoming(opp, m) / m.hp;
    const sc = (faster && out >= 1 ? 3 : 0) + out - inc + (inc >= 1 ? -2 : 0);
    if (sc > bs) { bs = sc; best = i; }
  });
  return best;
};

export function score(s: S, w: string): number {
  if (w !== 'p') return 0;
  return 1 + 0.08 * s.p.filter(m => m.hp > 0).length;
}

function rollout(s0: S, act: PAction | null, rep: number | null, seed: number): number {
  const s = cloneS(s0); s.log = undefined; s.rng = mulberry32(seed);
  if (rep !== null) { (s as any)._rep = rep; }
  if (act) {
    runTurn(s, act);
    const w = winner(s); if (w) return score(s, w);
    handleFaints(s, baseReplace);
  }
  const r = runBattle(s, base, baseReplace, 60);
  return score(s, r);
}

let seedCtr = 1e6;
export function planner(K: number): { pol: Policy; rep: Replace } {
  const pol: Policy = (s: S) => {
    const acts = legal(s);
    if (acts.length === 1) return acts[0];
    const seeds = Array.from({ length: K }, () => seedCtr++);
    let best = acts[0], bv = -1;
    for (const a of acts) {
      let v = 0; for (const sd of seeds) v += rollout(s, a, null, sd);
      if (v > bv) { bv = v; best = a; }
    }
    return best;
  };
  const rep: Replace = (s: S) => {
    const cands = s.p.map((m, i) => i).filter(i => s.p[i].hp > 0 && i !== s.pa);
    if (cands.length === 1) return cands[0];
    const seeds = Array.from({ length: K }, () => seedCtr++);
    let best = cands[0], bv = -1;
    for (const i of cands) {
      let v = 0;
      for (const sd of seeds) {
        const s2 = cloneS(s); s2.log = undefined; s2.rng = mulberry32(sd);
        const old = s2.pa;
        // emulate switch-in after faint
        handleFaints(s2, () => i);
        const r = runBattle(s2, base, baseReplace, 60);
        v += score(s2, r);
        void old;
      }
      if (v > bv) { bv = v; best = i; }
    }
    return best;
  };
  return { pol, rep };
}

// Rollout planner over an arbitrary base policy (common random numbers across actions).
export function planner2(K: number, bpol: Policy, brep: Replace, depthTurns = 60): { pol: Policy; rep: Replace } {
  let ctr = 5e6;
  const evalFrom = (s0: S, first: (s: S) => void, seed: number) => {
    const s = cloneS(s0); s.log = undefined; s.rng = mulberry32(seed);
    first(s);
    let w = winner(s);
    if (!w) { handleFaints(s, brep); w = runBattle(s, bpol, brep, depthTurns) as any; }
    return score(s, w as string);
  };
  const pol: Policy = (s: S) => {
    const acts = legal(s);
    if (acts.length === 1) return acts[0];
    const seeds = Array.from({ length: K }, () => ctr++);
    const def = bpol(s);
    let best = def, bv = -1;
    for (const a of acts) {
      let v = 0; for (const sd of seeds) v += evalFrom(s, t => runTurn(t, a), sd);
      if (JSON.stringify(a) === JSON.stringify(def)) v += 0.5; // tie-break toward script
      if (v > bv) { bv = v; best = a; }
    }
    return best;
  };
  const rep: Replace = (s: S) => {
    const cands = s.p.map((m, i) => i).filter(i => s.p[i].hp > 0 && i !== s.pa);
    if (cands.length === 1) return cands[0];
    const seeds = Array.from({ length: K }, () => ctr++);
    const def = brep(s);
    let best = def, bv = -1;
    for (const i of cands) {
      let v = 0; for (const sd of seeds) v += evalFrom(s, t => handleFaints(t, () => i), sd);
      if (i === def) v += 0.5;
      if (v > bv) { bv = v; best = i; }
    }
    return best;
  };
  return { pol, rep };
}
