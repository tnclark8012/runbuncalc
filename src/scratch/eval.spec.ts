/* Chelle MC evaluator (scratch harness).
 * POL=script N=2000 TEAM="Luxray,Eldegoss,Salazzle,Diggersby,Musharna,Growlithe-Hisui" \
 *   ITEMS="Chesto Berry,,Oran Berry,,,Hard Stone" TAG=x SCRATCH=1 npx jest src/scratch/eval.spec.ts
 * Scratch specs are skipped by default; SCRATCH=1 opts in. Output dir /tmp/chelle must exist.
 * Output: /tmp/chelle/res-$TAG.txt (WIN, death histogram, KILLS, LOSS-REMAINING, sample logs).
 * Env: CFG='{"knob":v}' (see Cfg in script.ts), OFF=seed offset, AICRIT=1, LOGGREP=text, LOSSFILTER=cpuMon, SHOWWINS=1.
 * Blank ITEMS entries keep the save's item. 1v1 tactics: duel.spec.ts. CPU replacement table: dbg.spec.ts.
 */
import * as fs from 'fs';
import { loadPlayer, loadChelle } from './common';
import { newBattle, runBattle, mulberry32, runTurn, winner, handleFaints, S, Policy, Replace } from './engine';
import { base, baseReplace, planner, planner2 } from './planner';
import { scripted, DEFAULT } from './script';

const kills: Record<string, number> = {};
const losses: Record<string, number> = {};
function run(s: S, pol: Policy, rep: Replace): 'p' | 'c' | 'draw' {
  while (s.turn < 60) {
    const before = s.p.map(m => m.hp), cb = s.c.map(m => m.hp);
    const cName = s.c[s.ca].name;
    runTurn(s, pol(s));
    s.p.forEach((m, i) => { if (before[i] > 0 && m.hp <= 0) { const k = `${cName}>${m.name}`; kills[k] = (kills[k] || 0) + 1; } });
    const w = winner(s);
    if (w) { if (w === 'c') { const alive = s.c.filter(m => m.hp > 0).map(m => m.name).join('+'); losses[alive] = (losses[alive] || 0) + 1; } return w; }
    handleFaints(s, rep);
  }
  return 'draw';
}
test('eval', () => {
  const team = (process.env.TEAM || 'Luxray,Eldegoss,Salazzle,Growlithe-Hisui,Musharna,Diggersby').split(',');
  const items = (process.env.ITEMS || '').split(',').map(x => x || undefined);
  const N = +(process.env.N || 50), K = +(process.env.K || 16), off = +(process.env.OFF || 0);
  const tag = process.env.TAG || 'x';
  const all = loadPlayer();
  const mons = team.map(n => { const p = all.find(q => q.name === n); if (!p) throw new Error(n); return p; });
  const cpu = loadChelle();
  const out: string[] = [`team ${team.join(',')} items ${items.join(',')} N=${N} K=${K}`];
  let w = 0, deaths = 0, clean = 0; const hist = [0, 0, 0, 0, 0, 0]; const deathCount: Record<string, number> = {};
  const useBase = process.env.BASE === '1';
  const cfg = { ...DEFAULT, ...JSON.parse(process.env.CFG || '{}') };
  const useScript = process.env.POL === 'script';
  if (useScript) out[0] += ' script ' + JSON.stringify(cfg);
  let shown = 0;
  for (let i = 0; i < N; i++) {
    const s = newBattle(mons, cpu, items, mulberry32(7777 + off + i), true);
    const pl = planner(K);
    const sc = scripted(cfg);
    const p2 = process.env.POL === 'plan2' ? planner2(K, sc.pol, sc.rep) : null;
    const r = p2 ? run(s, p2.pol, p2.rep) : useScript ? run(s, sc.pol, sc.rep) : useBase ? runBattle(s, base, baseReplace) : runBattle(s, pl.pol, pl.rep);
    const d = s.p.filter(m => m.hp <= 0);
    if (r === 'p') { w++; hist[d.length]++; if (d.length === 0) clean++; }
    deaths += d.length; d.forEach(m => deathCount[m.name] = (deathCount[m.name] || 0) + 1);
    if (shown < 4 && (r !== 'p' || !!process.env.SHOWWINS) && (!process.env.LOSSFILTER || s.c.some(m => m.hp > 0 && m.name === process.env.LOSSFILTER)) && (process.env.SHOWWINS ? r === 'p' : true) && (!process.env.LOGGREP || s.log!.some(l => l.includes(process.env.LOGGREP!)))) { shown++; out.push(`--- battle ${i}: ${r}`, ...s.log!); }
  }
  out.splice(1, 0, `WIN ${w}/${N}  deathless ${clean}/${N}  avgDeaths ${(deaths / N).toFixed(2)}  winDeathsHist ${hist.join('/')}  ${JSON.stringify(deathCount)}`);
  const top = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`).join('  ');
  out.splice(2, 0, 'KILLS ' + top(kills), 'LOSS-REMAINING ' + top(losses));
  fs.writeFileSync(`/tmp/chelle/res-${tag}.txt`, out.join('\n'));
});
