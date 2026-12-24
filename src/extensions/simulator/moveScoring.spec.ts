/* eslint-disable max-len */

import {
  calculate, Field
} from '@smogon/calc';
import { gen } from '../configuration';
import { create1v1BattleState, importTeam } from './helper';
import { calculateAllMoves, createMove, megaEvolve, scoreCPUMoves, toMoveResult } from './moveScoring';
import { inGen } from './test-helper';
import { combinePerHitDamageRolls } from './utils';

const RunAndBun = 8;
inGen(RunAndBun, ({ }) => {
  describe('Move Scoring', () => {
    test('Download boost is only applied by the simulator, not again by the calc', () => {
      const [porygon2, mudsdale] = importTeam(`
Porygon2 @ Eviolite
Level: 41
Modest Nature
Ability: Download
- Ice Beam

Mudsdale
Level: 42
Ability: Stamina
- Earthquake
`);
      const unboosted = toMoveResult(calculateAllMoves(gen, porygon2, mudsdale, new Field())[0]);
      const boostedPorygon2 = porygon2.clone({ boosts: { spa: 1 } });
      const boostedResult = calculateAllMoves(gen, boostedPorygon2, mudsdale, new Field())[0];
      const boosted = toMoveResult(boostedResult);
      const manual = calculate(gen, porygon2.clone({ ability: undefined, boosts: { spa: 1 } }), mudsdale, createMove(porygon2, 'Ice Beam'), new Field());

      expect(boosted.highestRollPerHitDamage).toEqual(toMoveResult(manual).highestRollPerHitDamage);
      expect(combinePerHitDamageRolls(unboosted.highestRollPerHitDamage)).toBeLessThan(combinePerHitDamageRolls(boosted.highestRollPerHitDamage));
      expect(boostedResult.attacker.ability).toBe('Download');
    });

    test('AI never uses Thunder Wave against a Ground type', () => {
      const [porygon2, mudsdale] = importTeam(`
Porygon2 @ Eviolite
Level: 41
Modest Nature
Ability: Download
- Thunder Wave
- Ice Beam

Mudsdale
Level: 42
Ability: Stamina
- High Horsepower
`);
      const field = new Field();
      const cpuResults = calculateAllMoves(gen, porygon2, mudsdale, field);
      const playerMove = toMoveResult(calculateAllMoves(gen, mudsdale, porygon2, field)[0]);
      const scores = scoreCPUMoves(cpuResults, playerMove, create1v1BattleState(mudsdale, porygon2));
      const thunderWave = scores.find(score => score.move.move.name === 'Thunder Wave');

      expect(thunderWave?.getScores().some(score => score.modifier >= 0) ?? false).toBe(false);
    });

    test('AI never uses Earthquake against a Flying type', () => {
      const [magmortar] = importTeam(`
Magmortar
Level: 56
- Flamethrower
- Earthquake
`);
      const [talonflame] = importTeam(`
Talonflame
Level: 57
- Acrobatics
`);
      const field = new Field();
      const cpuResults = calculateAllMoves(gen, magmortar, talonflame, field);
      const playerMove = toMoveResult(calculateAllMoves(gen, talonflame, magmortar, field)[0]);
      const scores = scoreCPUMoves(cpuResults, playerMove, create1v1BattleState(talonflame, magmortar));

      expect(scores.some(score => score.move.move.name === 'Earthquake')).toBe(false);
    });

    test.each([
      { scratchRolls: [8, 8, 12] },
      { scratchRolls: [[3, 3, 5], [5, 5, 7]] },
    ])('weights duplicate rolls and ties ($scratchRolls)', ({ scratchRolls }) => {
      const [cpu, player] = importTeam(`
Meowth
Level: 20
- Scratch
- Pound

Snorlax
Level: 20
- Tackle
`);
      const field = new Field();
      const scratch = calculate(gen, cpu, player, createMove(cpu, 'Scratch'), field);
      const pound = calculate(gen, cpu, player, createMove(cpu, 'Pound'), field);
      const playerMove = toMoveResult(calculate(gen, player, cpu, createMove(player, 'Tackle'), field));
      scratch.damage = scratchRolls;
      pound.damage = [8, 10, 10, 10];
      const scores = scoreCPUMoves([scratch, pound], playerMove, create1v1BattleState(player, cpu));

      expect(scores.map(score => score.move.move.name)).toEqual(['Scratch', 'Pound']);
      // Among the 12 equally likely raw tuples, Scratch wins 4, Pound wins 6, and 2 tie.
      expect(scores[0].getScores().find(score => score.modifier === 1)?.percentChance).toBeCloseTo(5 / 12, 12);
      expect(scores[1].getScores().find(score => score.modifier === 1)?.percentChance).toBeCloseTo(7 / 12, 12);
    });

    describe('Mega evolution', () => {
      test(`Mega evolve`, () => {
        let [Lopunny] = importTeam(`
Lopunny @ Lopunnite
Level: 1
- Fake out
- Hyper Beam
`);
        let mega = megaEvolve(Lopunny);
        expect(mega.name).toBe('Lopunny-Mega');
        expect(mega.ability).toBe('Scrappy');
        expect(mega.stats.atk).toBeGreaterThan(Lopunny.stats.atk);
        expect(mega.moves).toEqual(Lopunny.moves);
      });
    });

    describe('toMoveResult', () => {
      test('should calculate per-hit percentage without multiplying by hits', () => {
        // Import Braviary with Dual Wingbeat (2-hit move)
        let [Braviary] = importTeam(`
Braviary (M) @ Choice Band
Level: 38
Ability: Defiant
IVs: 31 HP / 31 Atk / 31 Def / 31 SpA / 31 SpD / 31 Spe
- Dual Wingbeat
`);
        
        // Import Talonflame as the defender
        let [Talonflame] = importTeam(`
Talonflame
Level: 38
Jolly Nature
Ability: Flame Body
IVs: 11 Def / 30 SpA / 25 SpD
- Acrobatics
- Flame Charge
- Will-O-Wisp
- Roost
`);

        // Calculate damage for Dual Wingbeat
        const move = createMove(Braviary, Braviary.moves[0]);
        const result = calculate(gen, Braviary, Talonflame, move);
        const moveResult = toMoveResult(result);

        // Dual Wingbeat hits 2 times
        expect(moveResult.move.hits).toBe(2);

        // The per-hit percentage should be approximately half of what the total would be
        // since it hits 2 times
        const totalLowestPct = combinePerHitDamageRolls(moveResult.lowestRollPerHitHpPercentage);
        const totalHighestPct = combinePerHitDamageRolls(moveResult.highestRollPerHitHpPercentage);

        // Verify that per-hit percentage is indeed per-hit (not already multiplied by hits)
        // For a 2-hit move, the per-hit should be roughly half the total
        expect(moveResult.lowestRollPerHitHpPercentage[0]).toBeLessThan(totalLowestPct);
        expect(moveResult.highestRollPerHitHpPercentage[0]).toBeLessThan(totalHighestPct);

        // Verify the per-hit damage is the basis for the percentage calculation
        const expectedLowestPct = combinePerHitDamageRolls(moveResult.lowestRollPerHitDamage) / Talonflame.stats.hp * 100;
        const expectedHighestPct = combinePerHitDamageRolls(moveResult.highestRollPerHitDamage) / Talonflame.stats.hp * 100;
        
        expect(combinePerHitDamageRolls(moveResult.lowestRollPerHitHpPercentage)).toBeCloseTo(expectedLowestPct, 2);
        expect(combinePerHitDamageRolls(moveResult.highestRollPerHitHpPercentage)).toBeCloseTo(expectedHighestPct, 2);
      });

      test('should calculate per-hit percentage correctly for single-hit move', () => {
        let [Talonflame] = importTeam(`
Talonflame
Level: 38
Jolly Nature
Ability: Flame Body
- Acrobatics
`);
        
        let [Braviary] = importTeam(`
Braviary (M)
Level: 38
Ability: Defiant
`);

        // Calculate damage for Acrobatics (single-hit move)
        const move = createMove(Talonflame, Talonflame.moves[0]);
        const result = calculate(gen, Talonflame, Braviary, move);
        const moveResult = toMoveResult(result);

        // Acrobatics hits 1 time
        expect(moveResult.move.hits).toBe(1);

        // For a single-hit move, per-hit percentage should equal total percentage
        const expectedLowestPct = (combinePerHitDamageRolls(moveResult.lowestRollPerHitDamage) / Braviary.stats.hp) * 100;
        const expectedHighestPct = (combinePerHitDamageRolls(moveResult.highestRollPerHitDamage) / Braviary.stats.hp) * 100;
        
        expect(combinePerHitDamageRolls(moveResult.lowestRollPerHitHpPercentage)).toBeCloseTo(expectedLowestPct, 2);
        expect(combinePerHitDamageRolls(moveResult.highestRollPerHitHpPercentage)).toBeCloseTo(expectedHighestPct, 2);
      });
    });
  });
});