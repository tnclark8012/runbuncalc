/* CPU post-KO replacement scores (docs/ai.md switch AI) per player mon and HP%. Ties -> earlier party slot. */
import { loadPlayer, loadChelle } from './common';
import { newBattle, mulberry32, cpuSwitchScore } from './engine';

test('order', () => {
  const names = (process.env.MONS || 'Mienfoo,Eldegoss,Salazzle,Luxray,Musharna,Diggersby,Tirtouga,Qwilfish').split(',');
  const all = loadPlayer();
  const team = names.map(n => all.find(p => p.name === n)!);
  const s = newBattle(team, loadChelle(), [], mulberry32(1));
  const out: string[] = ['order: ' + s.c.map(c => c.name).join(' > ')];
  for (let i = 0; i < team.length; i++) {
    const rows: string[] = []; let prev = '';
    for (let hp = s.p[i].maxhp; hp >= 1; hp--) {
      const pl = { ...s.p[i], hp };
      const sc = s.c.map(c => cpuSwitchScore(s, c, pl)).join('');
      if (sc !== prev) { rows.push(`  hp>=${String(hp).padStart(3)} (${Math.round(100 * hp / s.p[i].maxhp)}%): ` + s.c.map((c, k) => `${c.name.slice(0, 5)}${sc[k]}`).join(' ')); prev = sc; }
    }
    out.push(`${team[i].name} (${s.p[i].maxhp}hp)`, ...rows);
  }
  console.log(out.join('\n'));
});
