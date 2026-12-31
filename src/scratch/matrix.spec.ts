import * as fs from 'fs';
import { loadPlayer, loadChelle, dmgRange } from './common';
import { create1v1BattleState } from '../extensions/simulator/helper';
import { getCpuPossibleActions } from '../extensions/simulator/phases/battle/cpu-move-selection';

test('matrix', () => {
  const me = loadPlayer();
  const cpu = loadChelle();
  const out: string[] = [];
  out.push('CPU: ' + cpu.map(c => `${c.name} L${c.level} ${c.ability} @${c.item} HP${c.maxHP()} Spe${c.stats.spe} Atk${c.stats.atk} Def${c.stats.def} SpA${c.stats.spa} SpD${c.stats.spd} [${c.moves.join(', ')}]`).join('\n     '));
  out.push('ME: ' + me.map(c => `${c.name} ${c.ability} @${c.item ?? '-'} HP${c.maxHP()} Spe${c.stats.spe} [${c.moves.join(', ')}]`).join('\n    '));
  for (const c of cpu) {
    out.push(`\n=== vs ${c.name} (Spe ${c.stats.spe}) ===`);
    for (const p of me) {
      const mine = p.moves.map(mv => { try { const r = dmgRange(p, c, mv); return r.max > 0 ? `${mv} ${r.pmin}-${r.pmax}` : null; } catch { return null; } }).filter(Boolean).join(' | ');
      const theirs = c.moves.map(mv => { try { const r = dmgRange(c, p, mv); return r.max > 0 ? `${mv} ${r.pmin}-${r.pmax}${r.isCrit ? 'C' : ''}` : null; } catch { return null; } }).filter(Boolean).join(' | ');
      let ai = '';
      try {
        const st = create1v1BattleState(p.clone(), c.clone());
        ai = getCpuPossibleActions(st, st.cpu.active[0]).map((a: any) => `${a.move?.move?.name ?? a.type}:${Math.round((a.probability ?? 1) * 100)}`).join(',');
      } catch (e: any) { ai = 'ERR ' + e.message; }
      out.push(`${p.name.padEnd(16)} spe ${String(p.stats.spe).padStart(3)} ${p.stats.spe > c.stats.spe ? 'FASTER' : p.stats.spe === c.stats.spe ? 'TIE   ' : 'slower'} | ME: ${mine}\n${''.padEnd(34)}THEM: ${theirs}\n${''.padEnd(34)}AI: ${ai}`);
    }
  }
  fs.writeFileSync('/tmp/chelle/matrix.txt', out.join('\n'));
});
