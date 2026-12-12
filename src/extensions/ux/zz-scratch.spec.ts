import { Field, Generations, Pokemon, calculate, Move } from '@smogon/calc';
import { gradeMatchup } from './matchup-grading';
const gen = Generations.get(8);
const grotle = () => new Pokemon(8, 'Grotle', { level: 32, ability: 'Shell Armor', nature: 'Quirky',
  ivs: { hp: 31, atk: 31, def: 31, spa: 27, spd: 16, spe: 0 }, moves: ['Mega Drain', 'Seed Bomb', 'Bite', 'Sand Tomb'] });
const cin = (hits?: number) => new Pokemon(8, 'Cinccino', { level: 30, ability: 'Skill Link', nature: 'Jolly', item: 'Lum Berry',
  moves: ['Tail Slap', 'Rock Blast', 'Triple Axel', 'Sing'].map(m => new Move(8, m, { ability: 'Skill Link', hits })) as any });
test('x', () => {
  for (const h of [undefined, 5]) {
    const c = cin(h);
    const r = calculate(gen, c, grotle(), c.moves[2] as any, new Field());
    console.log(h, r.move.hits, r.fullDesc());
    const g = gradeMatchup(gen, grotle(), c, new Field());
    console.log(g.code, g.playerWon, g.finalState.cpu.active[0].pokemon.curHP(), g.finalState.player.active[0].pokemon.curHP());
  }
});
