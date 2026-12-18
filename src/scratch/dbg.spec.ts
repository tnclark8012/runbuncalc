import { loadPlayer, loadChelle } from './common';
import { newBattle, mulberry32, cpuSwitchScore } from './engine';

test('dbg', () => {
  const all = loadPlayer();
  const names = ['Luxray', 'Eldegoss', 'Salazzle', 'Diggersby', 'Musharna', 'Growlithe-Hisui', 'Tirtouga', 'Qwilfish', 'Palpitoad', 'Grotle', 'Sealeo', 'Mienfoo'];
  const team = names.map(n => all.find(p => p.name === n)!);
  const s = newBattle(team, loadChelle(), [undefined, undefined, undefined, undefined, undefined, 'Hard Stone'], mulberry32(1));
  const out: string[] = ['CPU order: ' + s.c.map(c => c.name).join(', ')];
  for (const frac of [1, 0.5]) for (let i = 0; i < team.length; i++) {
    const pl = { ...s.p[i], hp: Math.round(s.p[i].maxhp * frac) };
    out.push(`${frac} ${pl.name.padEnd(16)} ` + s.c.map(c => `${c.name.slice(0, 6)}:${cpuSwitchScore(s, c, pl)}`).join(' '));
  }
  console.log(out.join('\n'));
});
