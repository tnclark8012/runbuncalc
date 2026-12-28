import { Field, Generations, Pokemon } from '@smogon/calc';
import { OpposingTrainer } from '../trainer-sets';
import { gradeMatchup } from './matchup-grading';
import { BattleSimulator } from '../simulator/simulator';

const gen = Generations.get(8);
test('repro', () => {
	const castform = new Pokemon(8, 'Castform', {
		level: 25, ability: 'Forecast', item: 'Life Orb', nature: 'Careful',
		ivs: { hp: 31, atk: 22, def: 31, spa: 24, spd: 8, spe: 31 },
		moves: ['Powder Snow', 'Water Gun', 'Headbutt', 'Weather Ball'],
	});
	const lick = OpposingTrainer('Ninja Boy Keigo').find(p => p.name === 'Lickilicky')!;
	for (const field of [new Field(), new Field({ weather: 'Rain' })]) {
		const r = gradeMatchup(gen, castform, lick, field);
		console.log(field.weather, r.code, r.playerWon, r.finalState.player.active[0].pokemon.curHP(), r.finalState.cpu.active[0].pokemon.curHP());
	}
});
