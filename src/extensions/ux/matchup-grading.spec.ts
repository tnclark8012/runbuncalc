import { Field, Generations, Pokemon } from '@smogon/calc';
import { OpposingTrainer } from '../trainer-sets';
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
// Set from the bug report in #176; the calc auto-applies Toxic Orb's status.
const flareon = () => new Pokemon(8, 'Flareon', {
	level: 75, ability: 'Guts', item: 'Toxic Orb', nature: 'Jolly', status: 'tox',
	moves: ['Flare Blitz', 'Flame Charge', 'Superpower', 'Facade'],
});
const paras = () => new Pokemon(8, 'Paras', {
	level: 17, ability: 'Effect Spore', nature: 'Hardy',
	ivs: { hp: 25, atk: 9, def: 2, spa: 22, spd: 17, spe: 11 },
	moves: ['Mega Drain', 'Stun Spore', 'Poison Powder', 'Bug Bite'],
});

describe('gradeMatchup', () => {
	describe('effective speed', () => {
		const lead = { cpuIsLead: true };
		const duelist = (name: string, ability?: string) => new Pokemon(8, name, {
			level: 50, ability, curHP: 1, moves: ['Body Slam'],
		});

		test.each([
			{ species: 'Golduck', ability: 'Swift Swim', weather: 'Rain' },
			{ species: 'Stoutland', ability: 'Sand Rush', weather: 'Sand' },
			{ species: 'Venusaur', ability: 'Chlorophyll', weather: 'Sun' },
			{ species: 'Beartic', ability: 'Slush Rush', weather: 'Hail' },
		] as const)('$ability flips the speed border and winner in $weather', ({ species, ability, weather }) => {
			const player = duelist(species, ability);
			const cpu = duelist('Garchomp');

			expect(gradeMatchup(gen, player, cpu, new Field(), lead)).toMatchObject({
				speed: 'S', playerWon: false, code: MatchupResultCode.GetsOneHitKOd,
			});
			expect(gradeMatchup(gen, player, cpu, new Field({ weather }), lead)).toMatchObject({
				speed: 'F', playerWon: true, code: MatchupResultCode.SwitchAndFastKO,
			});
		});

		test('Air Lock prevents Swift Swim from changing turn order in rain', () => {
			const player = duelist('Golduck', 'Swift Swim');
			const cpu = duelist('Rayquaza', 'Air Lock');
			const rain = new Field({ weather: 'Rain' });

			expect(gradeMatchup(gen, player, cpu, rain, lead)).toMatchObject({
				speed: 'S', playerWon: false, code: MatchupResultCode.GetsOneHitKOd,
			});
			expect(rain.weather).toBe('Rain');
		});

		test('the CPU goes for the OHKO instead of priority when Air Lock makes it faster', () => {
			// Only Dragon Ascent KOs Golduck from 90 HP; Extreme Speed gives Golduck a turn to KO back.
			const player = duelist('Golduck', 'Swift Swim').clone({ curHP: 90 });
			const cpu = new Pokemon(8, 'Rayquaza', {
				level: 50, ability: 'Air Lock', curHP: 1, moves: ['Dragon Ascent', 'Extreme Speed'],
			});

			expect(gradeMatchup(gen, player, cpu, new Field({ weather: 'Rain' }), lead)).toMatchObject({
				speed: 'S', playerWon: false, code: MatchupResultCode.GetsOneHitKOd,
			});
		});

		test('opposing Tailwind breaks an otherwise equal speed tie', () => {
			const player = duelist('Golduck');
			const cpu = duelist('Golduck');
			const field = new Field();
			expect(gradeMatchup(gen, player, cpu, field, lead).speed).toBe('T');

			field.defenderSide.isTailwind = true;
			expect(gradeMatchup(gen, player, cpu, field, lead).speed).toBe('S');
		});
	});

	test('grades a multi-turn loss with the simulator', () => {
		const result = gradeMatchup(gen, prinplup(), mienfoo(), new Field());
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.Neutral);
		expect(result.finalState.cpu.active[0].pokemon.curHP()).toBeGreaterThan(0);
	});

	test('does not call surviving the switch-in hit and fainting before acting an OHKO (#176)', () => {
		// Paras survives the switch-in Rock Tomb, then faints to the next one before it can act.
		const result = gradeMatchup(gen, paras(), mienfoo(), new Field());
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.Neutral);
	});

	test('grades fainting to the switch-in hit as getting OHKOd', () => {
		const boltund = new Pokemon(8, 'Boltund', {
			level: 79, ability: 'Strong Jaw', nature: 'Brave',
			ivs: { hp: 20, atk: 30, def: 4, spa: 14, spd: 18, spe: 21 },
			moves: ['Crunch', 'Charm', 'Thunder Fang', 'Play Rough'],
		});
		const result = gradeMatchup(gen, boltund, flareon(), new Field());
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.GetsOneHitKOd);
	});

	test('a status orb only activates after the CPU\'s first attack', () => {
		// Guts Superpower OHKOs Pangoro, but the switch-in hit comes before Toxic Orb activates.
		const pangoro = new Pokemon(8, 'Pangoro', {
			level: 79, ability: 'Iron Fist', item: 'Lum Berry', nature: 'Bashful',
			ivs: { hp: 29, atk: 30, def: 29, spa: 9, spd: 16, spe: 19 },
			moves: ['Brick Break', 'Knock Off', 'Sky Uppercut', 'Crunch'],
		});
		const result = gradeMatchup(gen, pangoro, flareon(), new Field());
		expect(result.code).not.toBe(MatchupResultCode.GetsOneHitKOd);
		expect(result.finalState.cpu.active[0].pokemon.status).toBe('tox');
	});

	test('Carracosta loses to Maxie\'s Kommo-o after Iron Defense', () => {
		const carracosta = new Pokemon(8, 'Carracosta', {
			level: 47, ability: 'Solid Rock', item: 'Cheri Berry', nature: 'Modest',
			ivs: { hp: 11, atk: 2, def: 18, spa: 16, spd: 30, spe: 0 },
			moves: ['Protect', 'Razor Shell', 'Rock Slide', 'Aqua Jet'],
		});
		const kommoO = OpposingTrainer('Magma Leader Maxie Mt Chimney').find(pokemon => pokemon.name === 'Kommo-o')!;
		const result = gradeMatchup(gen, carracosta, kommoO, new Field());
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.Neutral);
	});

	test('does not count on a high roll to OHKO first (#173)', () => {
		const salandit = new Pokemon(8, 'Salandit', {
			level: 17, ability: 'Corrosion', nature: 'Bold', item: 'Oran Berry',
			ivs: { hp: 27, atk: 3, def: 29, spa: 14, spd: 12, spe: 16 },
			moves: ['Scratch', 'Smog', 'Flame Burst', 'Venom Drench'],
		});
		const smoochum = new Pokemon(8, 'Smoochum', {
			level: 14, ability: 'Hydration', nature: 'Timid', item: 'Never-Melt Ice',
			moves: ['Aurora Beam', 'Psybeam', 'Lovely Kiss'],
		});
		// Flame Burst rolls 32-42 against 40 HP, and Psybeam can KO back.
		const result = gradeMatchup(gen, salandit, smoochum, new Field(), { cpuIsLead: true });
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
		const player = machop('Guts');
		const guts = gradeMatchup(gen, player, mienfoo(), new Field(), { cpuIsLead: true });
		const noGuts = gradeMatchup(gen, machop('No Guard'), mienfoo(), new Field(), { cpuIsLead: true });
		expect(guts.finalState.player.active[0].pokemon.status).toBe('brn');
		expect(noGuts.finalState.player.active[0].pokemon.status).toBe('');
		expect(guts.playerStartedBurned).toBe(true);
		expect(noGuts.playerStartedBurned).toBe(false);
		expect(player.status).toBe('');
	});

	test.each(['brn', 'par', 'psn', 'tox'] as const)('preserves an existing %s status on a Guts user', status => {
		const player = new Pokemon(8, 'Machop', {
			level: 17, ability: 'Guts', status, moves: ['Karate Chop'],
		});
		const result = gradeMatchup(gen, player, mienfoo(), new Field(), { cpuIsLead: true });
		expect(result.playerStartedBurned).toBe(status === 'brn');
		expect(result.finalState.player.active[0].pokemon.status).toBe(status);
		expect(player.status).toBe(status);
	});

	test('marks an already burned player without Guts', () => {
		const player = prinplup();
		player.status = 'brn';
		expect(gradeMatchup(gen, player, mienfoo(), new Field()).playerStartedBurned).toBe(true);
	});

	test('does not mark a burn inflicted during the simulation as a starting burn', () => {
		const cpu = new Pokemon(8, 'Vulpix', { level: 17, moves: ['Will-O-Wisp'] });
		const result = gradeMatchup(gen, prinplup(), cpu, new Field());
		expect(result.finalState.player.active[0].pokemon.status).toBe('brn');
		expect(result.playerStartedBurned).toBe(false);
	});

	describe('secondary effects (#206)', () => {
		// Sets from the bug report in #206.
		const salazzle = () => new Pokemon(8, 'Salazzle', {
			level: 35, ability: 'Corrosion', nature: 'Bold',
			ivs: { hp: 27, atk: 3, def: 29, spa: 14, spd: 12, spe: 16 },
			moves: ['Flamethrower', 'Venoshock', 'Toxic', 'Encore'],
		});
		const galvantula = (moves = ['Thunderbolt', 'Signal Beam', 'Giga Drain', 'Hidden Power Ice']) => new Pokemon(8, 'Galvantula', {
			level: 32, ability: 'Unnerve', nature: 'Timid', item: 'Lum Berry',
			ivs: { spe: 30 },
			moves,
		});

		test('does not count on a chance secondary effect', () => {
			// Thunderbolt's 10% paralysis would make Salazzle slower.
			const result = gradeMatchup(gen, salazzle(), galvantula(), new Field());
			expect(result.playerWon).toBe(true);
			expect(result.code).toBe(MatchupResultCode.SwitchAndFastKO);
			expect(result.finalState.player.active[0].pokemon.status).toBe('');
		});

		test('applies a guaranteed secondary effect', () => {
			const result = gradeMatchup(gen, salazzle(), galvantula(['Nuzzle']), new Field());
			expect(result.finalState.player.active[0].pokemon.status).toBe('par');
		});
	});

	describe('Super Fang and Electric Terrain (#213)', () => {
		// Sets from the bug report in #213.
		const dedenne = () => new Pokemon(8, 'Dedenne', {
			level: 39, ability: 'Cheek Pouch', nature: 'Timid', item: 'Focus Sash',
			moves: ['Thunderbolt', 'Dazzling Gleam', 'Super Fang', 'Electric Terrain'],
		});
		const torterra = () => new Pokemon(8, 'Torterra', {
			level: 42, ability: 'Shell Armor', nature: 'Quirky',
			ivs: { hp: 31, atk: 31, def: 31, spa: 27, spd: 16, spe: 0 },
			moves: ['Giga Drain', 'Seed Bomb', 'Bite', 'Stomping Tantrum'],
		});
		const carracosta = () => new Pokemon(8, 'Carracosta', {
			level: 40, ability: 'Solid Rock', nature: 'Modest',
			ivs: { hp: 11, atk: 2, def: 18, spa: 16, spd: 30, spe: 0 },
			moves: ['Protect', 'Razor Shell', 'Rock Slide', 'Aqua Jet'],
		});

		test('the CPU sets Electric Terrain once, then attacks', () => {
			const result = gradeMatchup(gen, torterra(), dedenne(), new Field());
			expect(result.playerWon).toBe(true);
			expect(result.finalState.field.terrain).toBe('Electric');
			// Super Fang and Dazzling Gleam chip Torterra while it breaks the Focus Sash.
			expect(result.finalState.player.active[0].pokemon.curHP()).toBeLessThan(torterra().maxHP());
		});

		test('picks the Pokemon that wins', () => {
			const torterraResult = gradeMatchup(gen, torterra(), dedenne(), new Field());
			const carracostaResult = gradeMatchup(gen, carracosta(), dedenne(), new Field());
			// Electric Terrain boosts Thunderbolt enough to beat Carracosta.
			expect(carracostaResult.playerWon).toBe(false);
			expect(getBestResult([carracostaResult, torterraResult])).toBe(torterraResult);
		});
	});

	describe('Explosion (#230)', () => {
		const lickilicky = () => OpposingTrainer('Ninja Boy Keigo').find(pokemon => pokemon.name === 'Lickilicky')!;
		const rain = () => new Field({ weather: 'Rain' });

		test('does not use self-fainting moves when grading a matchup', () => {
			const player = new Pokemon(8, 'Aerodactyl', {
				level: 50,
				moves: ['Explosion', 'Self-Destruct', 'Misty Explosion', 'Quick Attack'],
			});
			const cpu = new Pokemon(8, 'Snorlax', {
				level: 50,
				curHP: 1,
				moves: ['Tackle'],
			});
			const result = gradeMatchup(gen, player, cpu, new Field(), { cpuIsLead: true });

			expect(result.finalState.player.active[0].pokemon.curHP()).toBeGreaterThan(0);
			expect(result.finalState.cpu.active[0].pokemon.curHP()).toBe(0);
		});

		test('fainting to the CPU\'s switch-in Explosion is getting OHKOd', () => {
			const castform = new Pokemon(8, 'Castform', {
				level: 25, ability: 'Forecast', item: 'Life Orb', nature: 'Careful',
				ivs: { hp: 31, atk: 22, def: 31, spa: 24, spd: 8, spe: 31 },
				moves: ['Powder Snow', 'Water Gun', 'Headbutt', 'Weather Ball'],
			});
			const result = gradeMatchup(gen, castform, lickilicky(), rain());
			expect(result.playerWon).toBe(false);
			expect(result.code).toBe(MatchupResultCode.GetsOneHitKOd);
		});

		test('the CPU exploding after surviving the player\'s hit is not a player win', () => {
			const gorebyss = new Pokemon(8, 'Gorebyss', {
				level: 73, ability: 'Swift Swim', nature: 'Bashful',
				ivs: { hp: 15, atk: 1, def: 18, spa: 27, spd: 13, spe: 23 },
				moves: ['Surf', 'Psychic', 'Flip Turn', 'Draining Kiss'],
			});
			const result = gradeMatchup(gen, gorebyss, lickilicky(), rain());
			expect(result.playerWon).toBe(false);
			expect(result.code).toBe(MatchupResultCode.Neutral);
		});
	});

	test('assumes the CPU picks the worst of its tied moves for the player (#239)', () => {
		// Hydro Pump and Focus Blast both KO and tie, but only Focus Blast still KOs after Knock Off removes Life Orb.
		const golduck = OpposingTrainer('Psychic Kayla').find(pokemon => pokemon.name === 'Golduck')!;
		const absol = new Pokemon(8, 'Absol-Mega', {
			level: 76, ability: 'Magic Bounce', nature: 'Impish',
			ivs: { hp: 23, atk: 26, def: 4, spa: 17, spd: 0, spe: 14 },
			moves: ['Knock Off', 'Sucker Punch', 'Play Rough', 'Wish'],
		});
		const result = gradeMatchup(gen, absol, golduck, new Field(), { cpuIsLead: true });
		expect(result.playerWon).toBe(false);
		expect(result.code).toBe(MatchupResultCode.GetsOneHitKOd);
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
