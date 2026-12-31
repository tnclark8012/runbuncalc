/* Scratch singles Monte Carlo engine for Chelle. Not part of the app. */
import { Pokemon, Field, calculate, Move } from '@smogon/calc';
import { gen } from '../extensions/configuration';

export type Status = '' | 'slp' | 'psn' | 'tox' | 'par' | 'brn' | 'frz';
export interface Boosts { atk: number; def: number; spa: number; spd: number; spe: number; acc: number; }
export interface Mon {
  t: Pokemon; name: string; side: 'p' | 'c';
  hp: number; maxhp: number; status: Status; slp: number; toxN: number; item?: string;
  b: Boosts;
  encore?: { move: string; turns: number }; yawn: number; flinch: boolean; first: boolean; lastMove?: string;
  charging?: string; trap: number; used: Set<string>; movedThisTurn: boolean; hitBy?: boolean; protectN: number; protecting: boolean;
}
export interface S { p: Mon[]; c: Mon[]; pa: number; ca: number; srP: boolean; srC: boolean; turn: number; log?: string[]; rng: () => number; }
export type PAction = { kind: 'move'; move: string } | { kind: 'switch'; to: number };

const zeroB = (): Boosts => ({ atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0 });

export function mkMon(t: Pokemon, side: 'p' | 'c', item?: string): Mon {
  const it = item === undefined ? (t.item as string | undefined) : (item || undefined);
  return { t, name: t.name, side, hp: t.maxHP(), maxhp: t.maxHP(), status: '', slp: 0, toxN: 0, item: it, b: zeroB(), yawn: 0, flinch: false, first: true, trap: 0, used: new Set(), movedThisTurn: false, protectN: 0, protecting: false };
}
export function cloneMon(m: Mon): Mon { return { ...m, b: { ...m.b }, used: new Set(m.used), encore: m.encore && { ...m.encore } }; }
export function cloneS(s: S): S { return { ...s, p: s.p.map(cloneMon), c: s.c.map(cloneMon), log: s.log ? [...s.log] : undefined }; }

const log = (s: S, msg: string) => { if (s.log) s.log.push(msg); };
const md = (name: string) => gen.moves.get(name.toLowerCase().replace(/[^a-z0-9]/g, '') as any)!;

// ---------- calc wrapper with cache ----------
const calcCache = new Map<string, number[]>();
function toCalcMon(m: Mon): Pokemon {
  const t = m.t;
  const p = new Pokemon(gen, t.name, {
    level: t.level, ability: t.ability as any, item: m.item as any, nature: t.nature as any, ivs: t.ivs, evs: t.evs,
    moves: t.moves, boosts: { atk: m.b.atk, def: m.b.def, spa: m.b.spa, spd: m.b.spd, spe: m.b.spe },
    status: (m.status === 'slp' || m.status === 'frz') ? m.status : m.status as any, curHP: m.hp,
  });
  return p;
}
export function damageRolls(att: Mon, def: Mon, move: string, crit: boolean, opts: { bp?: number } = {}): number[] {
  const brine = move === 'Brine' && def.hp * 2 <= def.maxhp;
  const key = [att.name, att.item, att.b.atk, att.b.spa, att.status, def.name, def.item, def.b.def, def.b.spd, def.status, move, crit, brine, opts.bp ?? '', att.side].join('|');
  let r = calcCache.get(key);
  if (!r) {
    const mv = new Move(gen, move, { isCrit: crit, overrides: opts.bp ? { basePower: opts.bp } as any : undefined, hits: 1 });
    const res = calculate(gen, toCalcMon(att), toCalcMon(def), mv, new Field({ gameType: 'Singles' }));
    const d = res.damage as any;
    r = typeof d === 'number' ? Array(16).fill(d) : Array.isArray(d[0]) ? d[0] : d;
    calcCache.set(key, r!);
  }
  return r!;
}

// ---------- move data ----------
const HIGH_CRIT = new Set(['Air Cutter', 'Attack Order', 'Leaf Blade', 'Razor Leaf', 'Slash', 'Stone Edge', 'Night Slash']);
export function critStage(att: Mon, def: Mon, move: string): number {
  if (def.t.ability === 'Shell Armor' || def.t.ability === 'Battle Armor') return -1;
  if (move === 'Frost Breath') return 3;
  let st = 0;
  if (HIGH_CRIT.has(move)) st++;
  if (att.t.ability === 'Super Luck') st++;
  if (att.item === 'Scope Lens') st++;
  return st;
}
const CRIT_P = [1 / 24, 1 / 8, 1 / 2, 1];
export function critChance(att: Mon, def: Mon, move: string) { const st = critStage(att, def, move); return st < 0 ? 0 : CRIT_P[Math.min(3, st)]; }

export function isDamaging(move: string) { return md(move).category !== 'Status'; }
function priority(move: string) { return md(move).priority || 0; }
const CONTACT = (move: string) => !!(md(move) as any).flags?.contact || !!(md(move) as any).makesContact;

export function speedOf(m: Mon): number {
  const st = m.t.stats.spe;
  const b = m.b.spe; const mult = b >= 0 ? (2 + b) / 2 : 2 / (2 - b);
  let v = Math.floor(st * mult);
  if (m.status === 'par') v = Math.floor(v / 2);
  return v;
}
const typeEff = (move: string, def: Mon) => {
  const t = md(move).type;
  let e = 1;
  for (const dt of def.t.types) { e *= (gen.types.get(t.toLowerCase() as any) as any).effectiveness[dt]; }
  return e;
};

// ---------- core helpers ----------
export const active = (s: S, side: 'p' | 'c') => side === 'p' ? s.p[s.pa] : s.c[s.ca];
export const foe = (s: S, side: 'p' | 'c') => side === 'p' ? s.c[s.ca] : s.p[s.pa];
function sideMons(s: S, side: 'p' | 'c') { return side === 'p' ? s.p : s.c; }

function heal(s: S, m: Mon, amt: number) { if (m.hp <= 0) return; m.hp = Math.min(m.maxhp, m.hp + Math.floor(amt)); }
function checkBerry(s: S, m: Mon) {
  if (m.hp <= 0 || !m.item) return;
  if (m.item === 'Sitrus Berry' && m.hp * 2 <= m.maxhp) { heal(s, m, m.maxhp / 4); m.item = undefined; log(s, `${m.name} Sitrus`); cheek(s, m); }
  else if (m.item === 'Oran Berry' && m.hp * 2 <= m.maxhp) { heal(s, m, 10); m.item = undefined; log(s, `${m.name} Oran`); cheek(s, m); }
}
function cheek(s: S, m: Mon) { if (m.t.ability === 'Cheek Pouch') heal(s, m, m.maxhp / 3); }
function checkStatusBerry(s: S, m: Mon) {
  if (!m.item || !m.status) return;
  const cures: Record<string, Status[]> = { 'Lum Berry': ['slp', 'psn', 'tox', 'par', 'brn', 'frz'], 'Chesto Berry': ['slp'], 'Cheri Berry': ['par'], 'Pecha Berry': ['psn', 'tox'], 'Rawst Berry': ['brn'] };
  if (cures[m.item]?.includes(m.status)) { log(s, `${m.name} ${m.item} cures ${m.status}`); m.status = ''; m.slp = 0; m.toxN = 0; m.item = undefined; cheek(s, m); }
}
function dealDamage(s: S, m: Mon, dmg: number) {
  m.hp = Math.max(0, m.hp - dmg);
}
function canStatus(m: Mon, st: Status, fieldTypes = true): boolean {
  if (m.hp <= 0 || m.status) return false;
  const ty = m.t.types;
  if ((st === 'psn' || st === 'tox') && (ty.includes('Poison') || ty.includes('Steel'))) return false;
  if (st === 'par' && ty.includes('Electric')) return false;
  if (st === 'brn' && ty.includes('Fire')) return false;
  if (st === 'frz' && ty.includes('Ice')) return false;
  if (st === 'slp' && (m.t.ability === 'Vital Spirit' || m.t.ability === 'Insomnia')) return false;
  return true;
}
export function setStatus(s: S, m: Mon, st: Status, src?: Mon, corrosion = false) {
  if (m.hp <= 0 || m.status) return false;
  if (!corrosion && !canStatus(m, st)) return false;
  if (corrosion && (m.t.types.includes('Poison') || m.t.types.includes('Steel'))) { /* allowed */ }
  else if (!canStatus(m, st)) return false;
  m.status = st;
  if (st === 'slp') m.slp = 2 + Math.floor(s.rng() * 3); // 1-3 turns asleep
  if (st === 'tox') m.toxN = 0;
  log(s, `${m.name} -> ${st}`);
  // Synchronize
  if (src && m.t.ability === 'Synchronize' && (st === 'psn' || st === 'tox' || st === 'par' || st === 'brn') && src !== m) setStatus(s, src, st === 'tox' ? 'psn' : st);
  checkStatusBerry(s, m);
  return true;
}
function boost(m: Mon, stat: keyof Boosts, n: number) { m.b[stat] = Math.max(-6, Math.min(6, m.b[stat] + n)); }

// ---------- switching ----------
export function switchIn(s: S, side: 'p' | 'c', idx: number) {
  const out = active(s, side);
  if (out && out.hp > 0) {
    if (out.t.ability === 'Regenerator') heal(s, out, out.maxhp / 3);
    out.b = zeroB(); out.encore = undefined; out.yawn = 0; out.flinch = false; out.charging = undefined; out.trap = 0; out.protectN = 0;
    if (out.status === 'tox') out.toxN = 0;
  }
  if (side === 'p') s.pa = idx; else s.ca = idx;
  const m = active(s, side);
  m.first = true; m.b = zeroB(); m.lastMove = undefined; m.encore = undefined; m.yawn = 0; m.trap = 0; m.charging = undefined; m.protectN = 0; m.used = new Set();
  log(s, `${side} sends ${m.name} (${m.hp}/${m.maxhp})`);
  const sr = side === 'p' ? s.srP : s.srC;
  if (sr) { const e = typeEff('Rock Slide', m); dealDamage(s, m, Math.floor(m.maxhp * e / 8)); log(s, `SR ${m.name} -> ${m.hp}`); checkBerry(s, m); }
  if (m.hp > 0 && m.t.ability === 'Intimidate') { const f = foe(s, side); if (f && f.hp > 0) boost(f, 'atk', -1); }
}

// ---------- CPU AI ----------
function rollIdx(s: S) { return Math.floor(s.rng() * 16); }
export function cpuMaxDamage(att: Mon, def: Mon, move: string) {
  const crit = AI_CFG.stageCrit && critChance(att, def, move) >= 1;
  const r = damageRolls(att, def, move, crit); const hits = move === 'Dual Wingbeat' ? 2 : 1; return r[15] * hits;
}
function aiKOableBy(s: S, attacker: Mon, defender: Mon): boolean {
  return attacker.t.moves.some(mv => isDamaging(mv) && cpuMaxDamage(attacker, defender, mv) >= defender.hp);
}
function shouldRecover(s: S, ai: Mon, player: Mon): boolean {
  if (ai.status === 'tox') return false;
  const best = Math.max(0, ...player.t.moves.filter(isDamaging).map(mv => cpuMaxDamage(player, ai, mv)));
  if (best >= ai.maxhp / 2) return false;
  const aiFaster = speedOf(ai) >= speedOf(player);
  const pct = ai.hp / ai.maxhp;
  if (aiFaster) {
    if (best >= ai.hp && best < ai.hp + ai.maxhp / 2) return true;
    if (best < ai.hp) { if (pct < 0.4) return true; if (pct < 0.66) return s.rng() < 0.5; }
    return false;
  } else {
    if (pct < 0.5) return true;
    if (pct < 0.7) return s.rng() < 0.75;
    return false;
  }
}
export const AI_CFG = { stageCrit: process.env.AICRIT === '1' };
const TRAPPING = new Set(['Whirlpool', 'Sand Tomb', 'Fire Spin', 'Infestation']);
export function cpuChoose(s: S): string {
  const ai = s.c[s.ca], pl = s.p[s.pa];
  if (ai.charging) return ai.charging;
  if (ai.encore) return ai.encore.move;
  const aiFaster = speedOf(ai) >= speedOf(pl);
  const scores: { mv: string; sc: number }[] = [];
  const dmg: Record<string, number> = {};
  for (const mv of ai.t.moves) {
    if (!isDamaging(mv) || TRAPPING.has(mv)) continue;
    if (mv === 'Last Resort' && !ai.t.moves.filter(m => m !== 'Last Resort').every(m => ai.used.has(m))) continue;
    if (mv === 'Fake Out' && !ai.first) continue;
    const crit = AI_CFG.stageCrit && critChance(ai, pl, mv) >= 1;
    const r = damageRolls(ai, pl, mv, crit); const hits = mv === 'Dual Wingbeat' ? 2 : 1;
    dmg[mv] = Math.min(pl.hp, r[rollIdx(s)] * hits);
  }
  const maxD = Math.max(0, ...Object.values(dmg));
  for (const mv of ai.t.moves) {
    let sc = 0;
    const d = md(mv);
    if (isDamaging(mv)) {
      if (mv === 'Last Resort' && !ai.t.moves.filter(m => m !== 'Last Resort').every(m => ai.used.has(m))) { scores.push({ mv, sc: -20 }); continue; }
      if (mv === 'Fake Out') { scores.push({ mv, sc: ai.first ? 9 : -20 }); continue; }
      const eff = typeEff(mv, pl);
      if (eff === 0) { scores.push({ mv, sc: -20 }); continue; }
      let dm = dmg[mv];
      if (TRAPPING.has(mv)) {
        sc = s.rng() < 0.8 ? 6 : 8;
        const r = damageRolls(ai, pl, mv, false); dm = r[rollIdx(s)];
      } else if (dm === maxD && maxD > 0) sc = s.rng() < 0.8 ? 6 : 8;
      else if (mv === 'Mystical Fire') sc = pl.t.moves.some(m => md(m).category === 'Special') ? 6 : 5;
      if (dm >= pl.hp) sc += (aiFaster || priority(mv) > 0) ? 6 : 3;
      if (HIGH_CRIT.has(mv) && eff > 1 && s.rng() < 0.5) sc += 1;
    } else {
      switch (mv) {
        case 'Sing': case 'Yawn': case 'Sleep Powder': case 'Hypnosis':
          if (pl.status || (mv === 'Yawn' && pl.yawn)) sc = -20; else { sc = 6; if (s.rng() < 0.25 && canStatus(pl, 'slp')) sc += 1; }
          break;
        case 'Stealth Rock':
          if (s.srP) sc = -20; else sc = ai.first ? (s.rng() < 0.25 ? 8 : 9) : (s.rng() < 0.25 ? 6 : 7);
          break;
        case 'Slack Off': case 'Recover': case 'Roost':
          if (ai.hp >= ai.maxhp) sc = -20; else if (ai.hp >= ai.maxhp * 0.85) sc = -6; else sc = shouldRecover(s, ai, pl) ? 7 : 5;
          break;
        default: sc = 0;
      }
    }
    scores.push({ mv, sc });
  }
  const top = Math.max(...scores.map(x => x.sc));
  const cands = scores.filter(x => x.sc === top);
  return cands[Math.floor(s.rng() * cands.length)].mv;
}

// R&B post-KO switch AI (mirrors src/extensions/simulator/phases/switching/cpu-switch-in.ts)
export function cpuSwitchScore(s: S, cand: Mon, pl: Mon): number {
  const aiFaster = speedOf(cand) >= speedOf(pl);
  const aiMax = Math.max(0, ...cand.t.moves.filter(isDamaging).filter(m => m !== 'Fake Out' || true).map(mv => Math.min(pl.hp, cpuMaxDamage(cand, pl, mv))));
  const aiOHKO = aiMax >= pl.hp;
  // player's assumed move = highest damage move
  const plBest = Math.max(0, ...pl.t.moves.filter(isDamaging).map(mv => damageRolls(pl, cand, mv, false)[15] * (mv === 'Dual Wingbeat' ? 2 : 1)));
  const plOHKO = plBest >= cand.hp;
  const outdmg = aiMax > plBest;
  if (aiFaster && aiOHKO) return 5;
  if (!aiFaster && aiOHKO && !plOHKO) return 4;
  if (aiFaster && outdmg) return 3;
  if (!aiFaster && outdmg) return 2;
  if (aiFaster) return 1;
  return 0;
}
export function cpuPickReplacement(s: S): number {
  const pl = s.p[s.pa];
  let best = -1, bestSc = -Infinity;
  s.c.forEach((m, i) => { if (i === s.ca || m.hp <= 0) return; const sc = cpuSwitchScore(s, m, pl); if (sc > bestSc) { bestSc = sc; best = i; } });
  return best;
}

// ---------- move execution ----------
const ACC: Record<string, number | true> = {
  'Leaf Tornado': 90, 'Magical Leaf': true, 'Toxic': 90, 'Rock Slide': 90, 'Fire Fang': 95, 'Mud Shot': 95, 'Pin Missile': 95, 'Icy Wind': 95,
  'Sand Tomb': 85, 'Muddy Water': 85, 'Aerial Ace': true, 'Will-O-Wisp': 85, 'Frost Breath': 90, 'Sing': 55, 'Drill Run': 95, 'Air Cutter': 95,
  'Dual Wingbeat': 90, 'Zen Headbutt': 90, 'Whirlpool': 85, 'Yawn': true, 'Hypnosis': 60, 'Sleep Powder': 75, 'Poison Powder': 75, 'Stun Spore': 75,
  'Thunder Wave': 90, 'Synthesis': true, 'Roost': true, 'Slack Off': true, 'Stealth Rock': true, 'Protect': true, 'Hydro Pump': 80,
};
export function moveAcc(move: string): number | true { return ACC[move] ?? 100; }
function accuracyHits(s: S, att: Mon, def: Mon, move: string): boolean {
  const a = moveAcc(move);
  if (a === true) return true;
  if (move === 'Toxic' && att.t.types.includes('Poison')) return true;
  let acc = a;
  const st = att.b.acc; acc *= st >= 0 ? (3 + st) / 3 : 3 / (3 - st);
  return s.rng() * 100 < acc;
}

function useMove(s: S, side: 'p' | 'c', move: string) {
  const att = active(s, side), def = foe(s, side);
  if (att.hp <= 0) return;
  att.movedThisTurn = true;
  // sleep / freeze / par / flinch
  if (att.status === 'slp') { att.slp--; if (att.slp <= 0) { att.status = ''; log(s, `${att.name} wakes`); } else { log(s, `${att.name} asleep`); att.charging = undefined; return; } }
  if (att.status === 'frz') { if (s.rng() < 0.2) { att.status = ''; } else { log(s, `${att.name} frozen`); return; } }
  if (att.flinch) { log(s, `${att.name} flinched`); att.flinch = false; att.charging = undefined; return; }
  if (att.status === 'par' && s.rng() < 0.25) { log(s, `${att.name} full para`); att.charging = undefined; return; }
  att.lastMove = move; att.used.add(move);
  const d = md(move);
  // failure checks
  if (move === 'Fake Out' && !att.first) { log(s, `${att.name} Fake Out fails`); return; }
  if (move === 'Last Resort' && !att.t.moves.filter(m => m !== 'Last Resort').every(m => att.used.has(m))) { log(s, `${att.name} Last Resort fails`); return; }
  if (move === 'Dig' && !att.charging) { att.charging = 'Dig'; log(s, `${att.name} digs`); return; }
  if (move === 'Dig') att.charging = undefined;
  if (move === 'Protect') {
    const p = Math.pow(1 / 3, att.protectN);
    if (s.rng() < p) { att.protecting = true; att.protectN++; log(s, `${att.name} protects`); } else { att.protectN = 0; log(s, `${att.name} protect fails`); }
    return;
  }
  att.protectN = 0;
  if (d.category === 'Status') return statusMove(s, side, move);
  if (def.hp <= 0) return;
  if (def.protecting) { log(s, `${def.name} protected`); return; }
  if (def.charging === 'Dig' && move !== 'Earthquake') { log(s, `${att.name} ${move} misses (underground)`); return; }
  if (!accuracyHits(s, att, def, move)) { log(s, `${att.name} ${move} misses`); return; }
  const eff = typeEff(move, def);
  if (eff === 0) { log(s, `${move} no effect`); return; }
  if (def.t.ability === 'Water Absorb' && md(move).type === 'Water') { heal(s, def, def.maxhp / 4); return; }
  // damage
  let hits = 1;
  if (move === 'Dual Wingbeat' || move === 'Double Kick') hits = 2;
  if (move === 'Pin Missile') { const r = s.rng(); hits = r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5; }
  let total = 0;
  const pc = critChance(att, def, move);
  let bp: number | undefined;
  if (move === 'Revenge' && att.hitBy) bp = 120;
  for (let h = 0; h < hits && def.hp > 0; h++) {
    const crit = s.rng() < pc;
    const r = damageRolls(att, def, move, crit, { bp });
    const dmg = Math.min(def.hp, r[rollIdx(s)]);
    // Focus Sash / Sturdy not present in this fight
    dealDamage(s, def, dmg); total += dmg;
    def.hitBy = true;
    if (CONTACT(move) && def.hp > 0) contactEffects(s, att, def);
    if (def.t.ability === 'Cotton Down') boost(att, 'spe', -1);
  }
  log(s, `${att.name} ${move} -> ${def.name} ${total} (${def.hp}/${def.maxhp})`);
  // drain / recoil
  if (move === 'Draining Kiss') heal(s, att, Math.ceil(total * 0.75));
  if (move === 'Drain Punch' || move === 'Mega Drain') heal(s, att, Math.ceil(total * 0.5));
  if (move === 'Wild Charge') { dealDamage(s, att, Math.max(1, Math.floor(total / 4))); }
  if (move === 'Double-Edge' && att.t.ability !== 'Rock Head') { dealDamage(s, att, Math.max(1, Math.floor(total / 3))); }
  // secondaries
  const r = () => s.rng();
  if (def.hp > 0) {
    const flinchP: Record<string, number> = { 'Rock Slide': 0.3, 'Bite': 0.3, 'Waterfall': 0.2, 'Zen Headbutt': 0.2, 'Fire Fang': 0.1, 'Air Slash': 0.3 };
    if (flinchP[move] && !def.movedThisTurn && r() < flinchP[move] && def.t.ability !== 'Inner Focus') def.flinch = true;
    if (move === 'Fake Out' && !def.movedThisTurn && def.t.ability !== 'Inner Focus') def.flinch = true;
    if (move === 'Thunderbolt' && r() < 0.1) setStatus(s, def, 'par', att);
    if (move === 'Nuzzle') setStatus(s, def, 'par', att);
    if (move === 'Poison Jab' && r() < 0.3) setStatus(s, def, 'psn', att);
    if ((move === 'Ember' || move === 'Flamethrower' || move === 'Fire Fang') && r() < 0.1) setStatus(s, def, 'brn', att);
    if ((move === 'Ice Beam' || move === 'Aurora Beam') && false) { }
    if (move === 'Mystical Fire') boost(def, 'spa', -1);
    if (move === 'Icy Wind' || move === 'Mud Shot' || move === 'Bulldoze') boost(def, 'spe', -1);
    if (move === 'Aurora Beam' && r() < 0.1) boost(def, 'atk', -1);
    if (move === 'Muddy Water' && r() < 0.3) boost(def, 'acc', -1);
    if (move === 'Leaf Tornado' && r() < 0.5) boost(def, 'acc', -1);
    if (move === 'Crunch' && r() < 0.2) boost(def, 'def', -1);
    if (move === 'Rock Smash' && r() < 0.5) boost(def, 'def', -1);
    if (TRAPPING.has(move) && !def.trap) def.trap = 4 + (r() < 0.5 ? 1 : 0);
    checkBerry(s, def);
  }
  if (move === 'Rapid Spin') { boost(att, 'spe', 1); if (side === 'p') s.srP = false; else s.srC = false; }
  checkBerry(s, att);
}
function contactEffects(s: S, att: Mon, def: Mon) {
  if (def.t.ability === 'Flame Body' && s.rng() < 0.3) setStatus(s, att, 'brn', def);
  if (def.t.ability === 'Static' && s.rng() < 0.3) setStatus(s, att, 'par', def);
}
function statusMove(s: S, side: 'p' | 'c', move: string) {
  const att = active(s, side), def = foe(s, side);
  const targetsFoe = !['Synthesis', 'Roost', 'Slack Off', 'Stealth Rock', 'Protect'].includes(move);
  if (targetsFoe && def.protecting) { log(s, `${def.name} protected`); return; }
  if (targetsFoe && def.hp <= 0) return;
  if (targetsFoe && def.charging === 'Dig') { log(s, `${move} misses (dig)`); return; }
  if (targetsFoe && !accuracyHits(s, att, def, move)) { log(s, `${att.name} ${move} misses`); return; }
  switch (move) {
    case 'Sing': case 'Hypnosis': case 'Sleep Powder': if (!def.yawn) setStatus(s, def, 'slp', att); else setStatus(s, def, 'slp', att); break;
    case 'Yawn': if (!def.status && !def.yawn && canStatus(def, 'slp')) { def.yawn = 2; log(s, `${def.name} drowsy`); } else log(s, 'Yawn fails'); break;
    case 'Toxic': setStatus(s, def, 'tox', att, att.t.ability === 'Corrosion'); break;
    case 'Poison Powder': setStatus(s, def, 'psn', att); break;
    case 'Stun Spore': case 'Thunder Wave': setStatus(s, def, 'par', att); break;
    case 'Will-O-Wisp': setStatus(s, def, 'brn', att); break;
    case 'Charm': boost(def, 'atk', -2); break;
    case 'Growl': boost(def, 'atk', -1); break;
    case 'Sand Attack': boost(def, 'acc', -1); break;
    case 'Synthesis': case 'Roost': case 'Slack Off': heal(s, att, att.maxhp / 2); log(s, `${att.name} heals -> ${att.hp}`); break;
    case 'Stealth Rock': if (side === 'c') s.srP = true; else s.srC = true; log(s, 'SR set'); break;
    case 'Encore': {
      const lm = def.lastMove;
      if (!lm || def.encore || lm === 'Encore') { log(s, 'Encore fails'); break; }
      def.encore = { move: lm, turns: def.movedThisTurn ? 4 : 3 };
      log(s, `${def.name} encored into ${lm}`);
      break;
    }
    case 'Roar': break;
  }
}

// docs/ai.md switch AI: faster & not OHKO'd, or slower & not 2HKO'd; once a faster mon is seen, later mons are treated as faster (bug)
function plMax(pl: Mon, def: Mon) { return Math.max(0, ...pl.t.moves.filter(isDamaging).map(mv => damageRolls(pl, def, mv, false)[15] * (mv === 'Dual Wingbeat' || mv === 'Double Kick' ? 2 : 1))); }
export function encoreSwitchQualifiers(s: S): number[] {
  const pl = s.p[s.pa]; const out: number[] = []; let fasterSeen = false;
  s.c.forEach((m, i) => {
    if (i === s.ca || m.hp <= 0) return;
    if (speedOf(m) >= speedOf(pl)) fasterSeen = true;
    const d = plMax(pl, m);
    if (fasterSeen ? d < m.hp : 2 * d < m.hp) out.push(i);
  });
  return out;
}

// ---------- turn ----------
export function runTurn(s: S, pAct: PAction) {
  s.turn++;
  const P = s.p[s.pa], C = s.c[s.ca];
  for (const m of [P, C]) { m.movedThisTurn = false; m.hitBy = false; m.protecting = false; }
  let cMove = cpuChoose(s);
  if (C.encore) cMove = C.encore.move;
  // CPU encore-forced switch AI (only useless moves)
  let cSwitch = -1;
  if (C.encore && ((cMove === 'Fake Out' && !C.first) || typeEff(cMove, P) === 0) && C.hp * 2 >= C.maxhp) {
    const q = encoreSwitchQualifiers(s);
    if (q.length && s.rng() < 0.5) {
      const pl = P; let best = -1, bs = -Infinity;
      for (const i of q) { const sc = cpuSwitchScore(s, s.c[i], pl); if (sc > bs) { bs = sc; best = i; } }
      cSwitch = best;
    }
  }
  // switches first
  if (pAct.kind === 'switch') {
    if (P.trap > 0 && false) { /* trapped: caller must avoid */ }
    switchIn(s, 'p', pAct.to);
  }
  if (cSwitch >= 0) { switchIn(s, 'c', cSwitch); }
  const order: ('p' | 'c')[] = [];
  const pMove = pAct.kind === 'move' ? (s.p[s.pa].encore ? s.p[s.pa].encore!.move : pAct.move) : undefined;
  if (pMove && cSwitch < 0) {
    const pp = priority(pMove), cp = priority(cMove);
    let pFirst: boolean;
    if (pp !== cp) pFirst = pp > cp;
    else {
      const cQuick = (C.item === 'Quick Claw' && s.rng() < 0.2) || (C.t.ability === 'Quick Draw' && isDamaging(cMove) && s.rng() < 0.3);
      const pQuick = (P.item === 'Quick Claw' && s.rng() < 0.2);
      if (cQuick && !pQuick) pFirst = false; else if (pQuick && !cQuick) pFirst = true;
      else { const ps = speedOf(s.p[s.pa]), cs = speedOf(C); pFirst = ps === cs ? s.rng() < 0.5 : ps > cs; }
    }
    order.push(...(pFirst ? ['p', 'c'] as const : ['c', 'p'] as const));
  } else if (pMove) order.push('p');
  else if (cSwitch < 0) order.push('c');
  for (const side of order) {
    const m = active(s, side);
    if (m.hp <= 0 || foe(s, side).hp <= 0 && isDamaging(side === 'p' ? pMove! : cMove)) { if (m.hp > 0) m.movedThisTurn = true; continue; }
    let mv = side === 'p' ? pMove! : cMove;
    if (m.charging) mv = m.charging; else if (m.encore) mv = m.encore.move;
    useMove(s, side, mv);
  }
  endOfTurn(s);
}

function endOfTurn(s: S) {
  for (const side of ['c', 'p'] as const) {
    const m = active(s, side);
    if (m.hp <= 0) continue;
    if (m.status === 'brn') dealDamage(s, m, Math.max(1, Math.floor(m.maxhp / 16)));
    if (m.status === 'psn') dealDamage(s, m, Math.max(1, Math.floor(m.maxhp / 8)));
    if (m.status === 'tox') { m.toxN++; dealDamage(s, m, Math.max(1, Math.floor(m.maxhp * m.toxN / 16))); }
    if (m.trap > 0 && m.hp > 0) { dealDamage(s, m, Math.max(1, Math.floor(m.maxhp / 8))); m.trap--; }
    checkBerry(s, m);
    if (m.yawn > 0) { m.yawn--; if (m.yawn === 0) setStatus(s, m, 'slp'); }
    if (m.encore) { m.encore.turns--; if (m.encore.turns <= 0) m.encore = undefined; }
    m.first = false; m.flinch = false;
  }
}

export function winner(s: S): 'p' | 'c' | undefined {
  if (s.c.every(m => m.hp <= 0)) return 'p';
  if (s.p.every(m => m.hp <= 0)) return 'c';
  return undefined;
}

// After faints: CPU picks replacement via AI; player via policy.
export type Policy = (s: S) => PAction;
export type Replace = (s: S) => number;
export function newBattle(me: Pokemon[], cpu: Pokemon[], items: (string | undefined)[], rng: () => number, withLog = false): S {
  const s: S = { p: me.map((t, i) => mkMon(t, 'p', items[i])), c: cpu.map(t => mkMon(t, 'c')), pa: 0, ca: 0, srP: false, srC: false, turn: 0, rng, log: withLog ? [] : undefined };
  log(s, `lead ${s.p[0].name} vs ${s.c[0].name}`);
  if (s.p[0].t.ability === 'Intimidate') boost(s.c[0], 'atk', -1);
  return s;
}
export function handleFaints(s: S, rep: Replace): boolean {
  // returns false if battle over
  const w = winner(s); if (w) return false;
  if (s.c[s.ca].hp <= 0) { const i = cpuPickReplacement(s); switchInAfterFaint(s, 'c', i); }
  if (s.p[s.pa].hp <= 0) { const i = rep(s); switchInAfterFaint(s, 'p', i); }
  return true;
}
function switchInAfterFaint(s: S, side: 'p' | 'c', idx: number) { switchIn(s, side, idx); }

export function runBattle(s: S, pol: Policy, rep: Replace, maxTurns = 60): 'p' | 'c' | 'draw' {
  while (s.turn < maxTurns) {
    const a = pol(s);
    runTurn(s, a);
    const w = winner(s); if (w) return w;
    handleFaints(s, rep);
  }
  return 'draw';
}

export function mulberry32(a: number) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
