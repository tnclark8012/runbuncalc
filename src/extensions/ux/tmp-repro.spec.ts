import { Field, Generations, Pokemon } from '@smogon/calc';
import { gradeMatchup } from './matchup-grading';
const gen = Generations.get(8);
test('repro', () => {
	const salazzle = new Pokemon(8, 'Salazzle', {
		level: 35, ability: 'Corrosion', nature: 'Bold',
		ivs: { hp: 27, atk: 3, def: 29, spa: 14, spd: 12, spe: 16 },
		moves: ['Flamethrower', 'Venoshock', 'Toxic', 'Encore'],
	});
	const galvantula = new Pokemon(8, 'Galvantula', {
		level: 32, ability: 'Unnerve', nature: 'Timid', item: 'Lum Berry',
		ivs: { spe: 30 },
		moves: ['Thunderbolt', 'Signal Beam', 'Giga Drain', 'Hidden Power Ice'],
	});
	console.log(salazzle.stats, galvantula.stats);
	const result = gradeMatchup(gen, salazzle, galvantula, new Field());
	console.log(result.code, result.playerWon, result.speed);
	const { BattleSimulator } = require('../simulator/simulator');
	const res = new BattleSimulator(gen, salazzle, galvantula, new Field()).getResult({ playerSwitchingIn: true });
	for (const t of res.turnOutcomes) console.log(t.actions.map((a: any) => a.attacker.name + ':' + a.move.name).join(' | '), t.endOfTurnState.player.active[0].pokemon.curHP(), t.endOfTurnState.cpu.active[0].pokemon.curHP(), t.endOfTurnState.player.active[0].pokemon.status, t.endOfTurnState.cpu.active[0].pokemon.status, t.endOfTurnState.cpu.active[0].pokemon.item);
});
