import { loadPlayer, loadChelle } from './common';
import { newBattle, runBattle, mulberry32, active, foe, S, PAction } from './engine';
import { expDmg } from './policy';

function duel(me: string, them: string, tactic: (s: S) => PAction, N = 2000, setup?: (s: S) => void) {
  const all = loadPlayer(), cpu = loadChelle();
  const P = all.find(p => p.name === me)!, C = cpu.find(c => c.name === them)!;
  let w = 0, hpLeft = 0;
  for (let i = 0; i < N; i++) {
    const s = newBattle([P], [C], [], mulberry32(i + 1));
    if (setup) setup(s);
    const r = runBattle(s, tactic, () => -1, 40);
    if (r === 'p') { w++; hpLeft += s.p[0].hp / s.p[0].maxhp; }
  }
  return `${me} vs ${them}: win ${(100 * w / N).toFixed(1)}%  avgHPleft ${(100 * hpLeft / Math.max(1, w)).toFixed(0)}%`;
}
const mv = (m: string) => (s: S): PAction => ({ kind: 'move', move: active(s, 'p').charging || m });
const seq = (...ms: string[]) => (s: S): PAction => ({ kind: 'move', move: active(s, 'p').charging || ms[Math.min(ms.length - 1, s.turn)] });
const yawnThen = (m: string) => (s: S): PAction => {
  const me = active(s, 'p'), o = foe(s, 'p');
  if (o.status === '' && o.yawn === 0) return { kind: 'move', move: 'Yawn' };
  return { kind: 'move', move: m };
};

test('duels', () => {
  const out = [
    duel('Musharna', 'Slowbro-Galar', mv('Psyshock')),
    duel('Musharna', 'Slowbro-Galar', mv('Psybeam')),
    duel('Musharna', 'Slowbro-Galar', yawnThen('Psyshock')),
    duel('Diggersby', 'Slowbro-Galar', mv('Dig')),
    duel('Diggersby', 'Slowbro-Galar', mv('Bulldoze')),
    duel('Salazzle', 'Slowbro-Galar', seq('Toxic', 'Flame Burst')),
    duel('Luxray', 'Slowbro-Galar', mv('Wild Charge')),
    duel('Palpitoad', 'Slowbro-Galar', mv('Mud Shot')),
    duel('Luxray', 'Vespiquen', mv('Wild Charge')),
    duel('Growlithe-Hisui', 'Vespiquen', mv('Rock Slide')),
    duel('Salazzle', 'Vespiquen', mv('Flame Burst')),
    duel('Tirtouga', 'Vespiquen', mv('Rock Slide')),
    duel('Eldegoss', 'Rhydon', mv('Magical Leaf')),
    duel('Eldegoss', 'Rhydon', mv('Leaf Tornado')),
    duel('Grotle', 'Rhydon', mv('Seed Bomb')),
    duel('Palpitoad', 'Rhydon', mv('Muddy Water')),
    duel('Luxray', 'Lapras', mv('Wild Charge')),
    duel('Grotle', 'Lapras', mv('Seed Bomb')),
    duel('Mienfoo', 'Lapras', mv('Drain Punch')),
    duel('Luxray', 'Togekiss', mv('Wild Charge')),
    duel('Qwilfish', 'Togekiss', mv('Poison Jab')),
    duel('Growlithe-Hisui', 'Togekiss', mv('Rock Slide')),
    duel('Salazzle', 'Togekiss', mv('Venoshock')),
    duel('Salazzle', 'Delcatty', seq('Flame Burst')),
    duel('Tirtouga', 'Delcatty', seq('Protect', 'Rock Slide')),
    duel('Tirtouga', 'Delcatty', mv('Rock Slide')),
    duel('Qwilfish', 'Delcatty', mv('Revenge')),
    duel('Musharna', 'Delcatty', mv('Psyshock')),
    duel('Luxray', 'Delcatty', mv('Wild Charge')),
    duel('Grotle', 'Delcatty', mv('Seed Bomb')),
  ];
  console.log(out.join('\n'));
});
