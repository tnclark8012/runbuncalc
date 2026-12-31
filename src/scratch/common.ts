import * as fs from 'fs';
import * as path from 'path';
import { Pokemon, Field, calculate, Move } from '@smogon/calc';
import { gen } from '../extensions/configuration';
import { importTeam } from '../extensions/simulator/helper';
import { OpposingTrainer } from '../extensions/trainer-sets';

export function loadPlayer(): Pokemon[] {
  const txt = fs.readFileSync(path.join(__dirname, 'roster.txt'), 'utf8');
  return importTeam(txt).filter(p => p.level >= 30);
}

export function loadChelle(): Pokemon[] {
  return OpposingTrainer('Trainer Chelle Daycare' as any);
}

export function dmgRange(att: Pokemon, def: Pokemon, move: string, field = new Field({ gameType: 'Singles' }), opts: any = {}) {
  const m = new Move(gen, move, opts);
  const r = calculate(gen, att, def, m, field);
  const d = r.damage as any;
  const arr: number[] = typeof d === 'number' ? [d] : (Array.isArray(d[0]) ? d[0].map((_: number, i: number) => d.reduce((a: number, h: number[]) => a + h[i], 0)) : d);
  const hp = def.maxHP();
  return { min: arr[0], max: arr[arr.length - 1], pmin: Math.round(arr[0] / hp * 100), pmax: Math.round(arr[arr.length - 1] / hp * 100), arr, isCrit: m.isCrit };
}
