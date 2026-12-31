import * as fs from 'fs';
import { loadPlayer, loadChelle } from './common';
import { newBattle, runBattle, mulberry32 } from './engine';
import { greedy, greedyReplace } from './policy';

test('sanity', () => {
  const all = loadPlayer();
  const pick = (n: string) => all.find(p => p.name === n)!;
  const team = ['Luxray', 'Eldegoss', 'Salazzle', 'Growlithe-Hisui', 'Musharna', 'Diggersby'].map(pick);
  const cpu = loadChelle();
  const out: string[] = [];
  const s = newBattle(team, cpu, [], mulberry32(1), true);
  const r = runBattle(s, greedy, greedyReplace);
  out.push(r, ...s.log!);
  const t0 = Date.now(); let w = 0; let turns = 0;
  for (let i = 0; i < 200; i++) { const s2 = newBattle(team, cpu, [], mulberry32(100 + i)); if (runBattle(s2, greedy, greedyReplace) === 'p') w++; turns += s2.turn; }
  out.push(`greedy win ${w}/200, ${(Date.now() - t0)}ms, ${turns} turns`);
  fs.writeFileSync('/tmp/chelle/sanity.txt', out.join('\n'));
});
