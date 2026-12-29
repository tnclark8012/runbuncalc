import { Field, Generations, Pokemon } from '@smogon/calc';
import { gradeMatchup } from './matchup-grading';
import { BattleSimulator } from '../simulator/simulator';
const gen = Generations.get(8);
test('repro', () => {
	const absol = new Pokemon(8, 'Absol-Mega', { level: 76, ability: 'Magic Bounce', nature: 'Impish',
		ivs: { hp: 23, atk: 26, def: 4, spa: 17, spd: 0, spe: 14 }, moves: ['Knock Off', 'Sucker Punch', 'Play Rough', 'Wish'] });
	const golduck = new Pokemon(8, 'Golduck', { level: 75, ability: 'Swift Swim', nature: 'Timid', item: 'Life Orb',
		moves: ['Hydro Pump', 'Focus Blast', 'Ice Beam', 'Psychic'] });
	const r = gradeMatchup(gen, absol, golduck, new Field(), { cpuIsLead: true });
	console.log(r.code, r.speed, r.playerWon);
	const res = new BattleSimulator(gen, absol, golduck, new Field()).getResult({});
	for (const t of res.turnOutcomes) console.log(t.actions.map(a => `${a.attacker.name}:${a.move.name}`).join(' | '), t.endOfTurnState.player.active[0].pokemon.curHP(), t.endOfTurnState.cpu.active[0].pokemon.curHP(), t.endOfTurnState.cpu.active[0].pokemon.item);
});
