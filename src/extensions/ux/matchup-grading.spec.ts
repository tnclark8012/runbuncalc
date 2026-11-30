import { Field, Generations, Pokemon } from '@smogon/calc';
import { getBestResult, gradeMatchup, MatchupResultCode } from './matchup-grading';

const gen = Generations.get(8);

// Sets from the bug report in #170.
const mienfoo = () => new Pokemon(8, 'Mienfoo', {
	level: 14, ability: 'Inner Focus', nature: 'Jolly', item: 'Black Belt',
	moves: ['Force Palm', 'Reversal', 'Rock Tomb', 'Helping Hand'],
});
const prinplup = () => new Pokemon(8, 'Prinplup', {
	level: 17, ability: 'Clear Body', nature: 'Docile',
	ivs: { hp: 26, atk: 31, def: 23, spa: 31, spd: 31, spe: 31 },
	moves: ['Bubble Beam', 'Growl', 'Pluck', 'Metal Claw'],
});
const paras = () => new Pokemon(8, 'Paras', {
	level: 17, ability: 'Effect Spore', nature: 'Hardy',
	ivs: { hp: 25, atk: 9, def: 2, spa: 22, spd: 17, spe: 11 },
	moves: ['Mega Drain', 'Stun Spore', 'Poison Powder', 'Bug Bite'],
});

describe('gradeMatchup', () => {
	test('grades a multi-turn loss with the simulator', () => {
		const result = gradeMatchup(gen, prinplup(), mienfoo(), new Field());
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.Neutral);
		expect(result.finalState.cpu.active[0].pokemon.curHP()).toBeGreaterThan(0);
	});

	test('grades a loss on the first contested turn as getting OHKOd', () => {
		const result = gradeMatchup(gen, paras(), mienfoo(), new Field());
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.GetsOneHitKOd);
	});

	test('does not take a switch-in hit against the CPU lead', () => {
		const result = gradeMatchup(gen, prinplup(), mienfoo(), new Field(), { cpuIsLead: true });
		expect(result.playerWon).toBe(true);
		expect(result.code).toBe(MatchupResultCode.SafeOneVOne);
	});

	test('grades Guts users as burned', () => {
		const machop = (ability: string) => new Pokemon(8, 'Machop', {
			level: 17, ability, nature: 'Adamant', moves: ['Karate Chop'],
		});
		const guts = gradeMatchup(gen, machop('Guts'), mienfoo(), new Field(), { cpuIsLead: true });
		const noGuts = gradeMatchup(gen, machop('No Guard'), mienfoo(), new Field(), { cpuIsLead: true });
		expect(guts.finalState.player.active[0].pokemon.status).toBe('brn');
		expect(noGuts.finalState.player.active[0].pokemon.status).toBe('');
	});
});

describe('getBestResult', () => {
	test('when every matchup loses, picks the one leaving the CPU with the least HP', () => {
		const parasResult = gradeMatchup(gen, paras(), mienfoo(), new Field());
		const prinplupResult = gradeMatchup(gen, prinplup(), mienfoo(), new Field());
		expect(getBestResult([parasResult, prinplupResult])).toBe(prinplupResult);
	});

	test('prefers a win over a loss that left the CPU with less HP', () => {
		const win = gradeMatchup(gen, prinplup(), mienfoo(), new Field(), { cpuIsLead: true });
		const loss = gradeMatchup(gen, prinplup(), mienfoo(), new Field());
		loss.finalState.cpu.active[0].pokemon.originalCurHP = 0;
		expect(getBestResult([loss, win])).toBe(win);
	});

	test('ranks wins by the player HP remaining', () => {
		const win = gradeMatchup(gen, prinplup(), mienfoo(), new Field(), { cpuIsLead: true });
		const healthierWin = gradeMatchup(gen, prinplup(), mienfoo(), new Field(), { cpuIsLead: true });
		healthierWin.finalState.player.active[0].pokemon.originalCurHP += 1;
		expect(getBestResult([win, healthierWin])).toBe(healthierWin);
	});
});
