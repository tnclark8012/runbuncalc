import { loadPlayer, loadChelle } from './common';
import { newBattle, runBattle, mulberry32, active, foe, S, PAction, isDamaging } from './engine';

function duel(me: string, tactic: (s: S) => PAction, item?: string, N = 2000) {
  const P = loadPlayer().find(p => p.name === me)!, C = loadChelle().find(c => c.name === 'Slowbro-Galar')!;
  let w = 0, hp = 0;
  for (let i = 0; i < N; i++) {
    const s = newBattle([P], [C], [item], mulberry32(i + 1));
    if (runBattle(s, tactic, () => -1, 40) === 'p') { w++; hp += s.p[0].hp / s.p[0].maxhp; }
  }
  return { w: w / N, hp: hp / Math.max(1, w) };
}
const mv = (m: string) => (s: S): PAction => ({ kind: 'move', move: active(s, 'p').charging || m });
const statusThen = (st: string, m: string) => (s: S): PAction => {
  const me = active(s, 'p'), o = foe(s, 'p');
  if (me.charging) return { kind: 'move', move: me.charging };
  if (st === 'Yawn' && o.status === '' && o.yawn === 0) return { kind: 'move', move: 'Yawn' };
  if (st !== 'Yawn' && !me.used.has(st)) return { kind: 'move', move: st };
  return { kind: 'move', move: m };
};

test('slowbro', () => {
  const out: string[] = [];
  for (const p of loadPlayer()) {
    const moves = p.moves as string[];
    const res: string[] = [];
    for (const m of moves.filter(isDamaging)) {
      const r = duel(p.name, mv(m)); res.push(`${m} ${(100 * r.w).toFixed(0)}%/${(100 * r.hp).toFixed(0)}`);
      for (const st of ['Yawn', 'Toxic', 'Growl', 'Charm', 'Nuzzle', 'Protect']) if (moves.includes(st)) {
        const r2 = duel(p.name, statusThen(st, m)); res.push(`${st}>${m} ${(100 * r2.w).toFixed(0)}%/${(100 * r2.hp).toFixed(0)}`);
      }
    }
    out.push(`${p.name.padEnd(16)} ${res.join(' | ')}`);
  }
  console.log(out.join('\n'));
});
