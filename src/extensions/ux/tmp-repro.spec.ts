import { Field, Generations, Pokemon } from '@smogon/calc';
import { getBestResult, gradeMatchup } from './matchup-grading';
import { BattleSimulator } from '../simulator/simulator';
const gen = Generations.get(8);
const dedenne = () => new Pokemon(8, 'Dedenne', { level: 39, ability: 'Cheek Pouch', nature: 'Timid', item: 'Focus Sash', moves: ['Thunderbolt', 'Dazzling Gleam', 'Electric Terrain', 'Super Fang'] });
const torterra = () => new Pokemon(8, 'Torterra', { level: 42, ability: 'Shell Armor', nature: 'Quirky', ivs: { hp: 31, atk: 31, def: 31, spe: 0, spa: 27, spd: 16 }, moves: ['Giga Drain', 'Seed Bomb', 'Bite', 'Stomping Tantrum'] });
const carracosta = () => new Pokemon(8, 'Carracosta', { level: 40, ability: 'Solid Rock', nature: 'Modest', ivs: { hp: 11, atk: 2, def: 18, spe: 0, spa: 16, spd: 30 }, moves: ['Protect', 'Razor Shell', 'Rock Slide', 'Aqua Jet'] });
test('repro', () => {
  for (const p of [torterra(), carracosta()]) {
    const r = gradeMatchup(gen, p, dedenne(), new Field());
    console.log(p.name, r.code, r.playerWon, r.finalState.player.active[0].pokemon.curHP(), '/', p.maxHP(), 'cpu', r.finalState.cpu.active[0].pokemon.curHP());
    const sim = new BattleSimulator(gen, p.clone(), dedenne(), new Field(), (require('../configuration') as any).cpuRng);
    const res = sim.getResult({ playerSwitchingIn: true });
    for (const t of res.turnOutcomes) console.log(t.actions.map((a: any) => `${a.attacker.name}:${a.move?.move?.name ?? a.move?.name ?? JSON.stringify(Object.keys(a))}`).join(' | '), 'P', t.endOfTurnState.player.active[0].pokemon.curHP(), 'C', t.endOfTurnState.cpu.active[0].pokemon.curHP(), t.endOfTurnState.field?.terrain);
  }
});
