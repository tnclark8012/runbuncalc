/* eslint-disable max-len */
import {
  Field
} from '@smogon/calc';
import { cpuRng, playerRng } from '../../../configuration';
import { OpposingTrainer } from '../../../trainer-sets';
import { importTeam } from '../../helper';
import { getBox } from '../../playthrough/museum.collection';
import { inGen } from '../../test-helper';
import { executeMove, executeMoveOutcomes } from './execute-move';

const RunAndBun = 8;
inGen(RunAndBun, ({ gen, calculate, Pokemon, Move }) => {
  describe('executeMove', () => {
    describe(`Berries`, () => {
      it('Salac Berry', () => {
        const [, Croagunk,] = OpposingTrainer('Team Aqua Grunt Petalburg Woods');
        const { Starly } = getBox();

        let result = executeMove(Starly, Croagunk.clone({ curHP: 30 }), 'Aerial Ace', new Field(), playerRng);
        expect(result.defender.item).toBeUndefined();
        expect(result.defender.boosts.spe).toBe(1);
      });
    });

    describe('Damage rolls', () => {
      it('uses the attacker RNG strategy roll', () => {
        const [, Croagunk,] = OpposingTrainer('Team Aqua Grunt Petalburg Woods');
        const { Starly } = getBox();

        // Aerial Ace rolls 26-32 against Croagunk's 37 HP.
        expect(executeMove(Starly, Croagunk, 'Aerial Ace', new Field(), playerRng).defender.curHP()).toBe(11);
        expect(executeMove(Starly, Croagunk, 'Aerial Ace', new Field(), cpuRng).defender.curHP()).toBe(5);
      });
    });

    describe('Status and flinch procs', () => {
      it('branches Discharge paralysis at 30%', () => {
        const attacker = Pokemon('Pikachu', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50 });
        const outcomes = executeMoveOutcomes(attacker, defender, Move('Discharge'), new Field(), playerRng, true);

        expect(outcomes).toHaveLength(2);
        expect(outcomes.find(outcome => outcome.defender.status === 'par')?.probability).toBeCloseTo(0.3);
        expect(outcomes.find(outcome => !outcome.defender.status)?.probability).toBeCloseTo(0.7);
      });

      it.each([
        { move: 'Thunderbolt', status: 'par', chance: 0.1 },
        { move: 'Ice Beam', status: 'frz', chance: 0.1 },
        { move: 'Flamethrower', status: 'brn', chance: 0.1 },
        { move: 'Scald', status: 'brn', chance: 0.3 },
        { move: 'Nuzzle', status: 'par', chance: 1 }
      ])('branches $move status at $chance', ({ move, status, chance }) => {
        const attacker = Pokemon('Pikachu', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50 });
        const outcomes = executeMoveOutcomes(attacker, defender, Move(move), new Field(), playerRng, true);

        expect(outcomes.filter(outcome => outcome.defender.status === status).reduce((sum, outcome) => sum + outcome.probability, 0)).toBeCloseTo(chance);
      });

      it('doubles proc odds with Serene Grace and blocks them with Shield Dust', () => {
        const attacker = Pokemon('Togekiss', { level: 50, ability: 'Serene Grace' });
        const defender = Pokemon('Snorlax', { level: 50 });
        const doubled = executeMoveOutcomes(attacker, defender, Move('Discharge'), new Field(), playerRng, true);
        expect(doubled.find(outcome => outcome.defender.status === 'par')?.probability).toBeCloseTo(0.6);

        const shieldDust = Pokemon('Snorlax', { level: 50, ability: 'Shield Dust' });
        const blocked = executeMoveOutcomes(attacker, shieldDust, Move('Discharge'), new Field(), playerRng, true);
        expect(blocked).toHaveLength(1);
        expect(blocked[0].defender.status).toBe('');
      });

      it('does not paralyze a Ground type with an Electric attack', () => {
        const attacker = Pokemon('Pikachu', { level: 50 });
        const defender = Pokemon('Golem', { level: 50 });
        const outcomes = executeMoveOutcomes(attacker, defender, Move('Discharge'), new Field(), playerRng, true);

        expect(outcomes).toHaveLength(1);
        expect(outcomes[0].defender.status).toBe('');
      });

      it.each([
        Pokemon('Pikachu', { level: 50 }),
        Pokemon('Snorlax', { level: 50, ability: 'Limber' })
      ])('respects paralysis immunity for %s', defender => {
        const attacker = Pokemon('Pikachu', { level: 50 });
        const outcomes = executeMoveOutcomes(attacker, defender, Move('Discharge'), new Field(), playerRng, true);

        expect(outcomes).toHaveLength(1);
        expect(outcomes[0].defender.status).toBe('');
      });

      it('branches Static and consumes Cheri Berry only when it cures paralysis', () => {
        const attacker = Pokemon('Snorlax', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50, ability: 'Static', item: 'Cheri Berry' });
        const outcomes = executeMoveOutcomes(attacker, defender, Move('Body Slam'), new Field(), playerRng, true);
        const cured = outcomes.filter(outcome => outcome.defender.item === undefined);

        expect(cured.reduce((sum, outcome) => sum + outcome.probability, 0)).toBeCloseTo(0.3);
        expect(cured.every(outcome => outcome.defender.status === '')).toBe(true);
        expect(outcomes.filter(outcome => outcome.defender.item === 'Cheri Berry').reduce((sum, outcome) => sum + outcome.probability, 0)).toBeCloseTo(0.7);
      });

      it('does not consume Cheri Berry when no paralysis occurs', () => {
        const attacker = Pokemon('Snorlax', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50, item: 'Cheri Berry' });
        const result = executeMove(attacker, defender, 'Tackle', new Field(), playerRng);

        expect(result.defender.item).toBe('Cheri Berry');
      });

      it.each([
        { move: 'Thunder Wave', item: 'Lum Berry' },
        { move: 'Sleep Powder', item: 'Chesto Berry' }
      ])('$item cures status from $move', ({ move, item }) => {
        const attacker = Pokemon('Snorlax', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50, item });
        const result = executeMove(attacker, defender, move, new Field(), playerRng);

        expect(result.defender.status).toBe('');
        expect(result.defender.item).toBeUndefined();
      });

      it('thaws a frozen target hit by a Fire-type move', () => {
        const attacker = Pokemon('Pikachu', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50, status: 'frz' });
        const result = executeMove(attacker, defender, 'Flamethrower', new Field(), playerRng);

        expect(result.defender.status).toBe('');
      });

      it('branches Effect Spore into its three status outcomes', () => {
        const attacker = Pokemon('Snorlax', { level: 50, ability: 'Thick Fat' });
        const defender = Pokemon('Snorlax', { level: 50, ability: 'Effect Spore' });
        const outcomes = executeMoveOutcomes(attacker, defender, Move('Tackle'), new Field(), playerRng, false);

        for (const status of ['psn', 'par', 'slp']) {
          expect(outcomes.filter(outcome => outcome.attacker.status === status).reduce((sum, outcome) => sum + outcome.probability, 0)).toBeCloseTo(0.1);
        }
        expect(outcomes.filter(outcome => !outcome.attacker.status).reduce((sum, outcome) => sum + outcome.probability, 0)).toBeCloseTo(0.7);
      });

      it('accounts for contact ability procs on each hit', () => {
        const attacker = Pokemon('Snorlax', { level: 50, ability: 'Thick Fat' });
        const defender = Pokemon('Snorlax', { level: 50, ability: 'Static' });
        const move = Move('Double Slap');
        const outcomes = executeMoveOutcomes(attacker, defender, move, new Field(), playerRng, false);

        expect(outcomes.filter(outcome => outcome.attacker.status === 'par').reduce((sum, outcome) => sum + outcome.probability, 0))
          .toBeCloseTo(1 - Math.pow(0.7, move.hits));
      });

      it('branches flinch chances only when the target still has a pending move', () => {
        const attacker = Pokemon('Snorlax', { level: 50 });
        const defender = Pokemon('Snorlax', { level: 50 });
        const outcomes = executeMoveOutcomes(attacker, defender, Move('Bite'), new Field(), playerRng, true);

        expect(outcomes.find(outcome => outcome.flinched)?.probability).toBeCloseTo(0.3);
        expect(outcomes.find(outcome => !outcome.flinched)?.probability).toBeCloseTo(0.7);
        expect(executeMoveOutcomes(attacker, defender, Move('Bite'), new Field(), playerRng, false)).toHaveLength(1);
      });
    });

    describe(`Defender abilities`, () => {
      it ('Cotton Down', () => {
        const { Gossifleur } = getBox();
        const [_, Clobbopus ] = OpposingTrainer('Triathlete Mikey');
        let executionResult = executeMove(Clobbopus, Gossifleur, 'Rock Smash', new Field(), cpuRng);
        expect(executionResult.attacker.boosts.spe).toBe(-1);
      });
    });

    describe('Move effects', () => {
      it('Rock smash', () => {
        const { Gossifleur } = getBox();
        const [_, Clobbopus ] = OpposingTrainer('Triathlete Mikey');
        let executionResult = executeMove(Clobbopus, Gossifleur, 'Rock Smash', new Field(), cpuRng);
        expect(executionResult.defender.boosts.def).toBe(-1);
      })
    })

    test('Life orb', () => {
      const [Urshifu, Dragapult] = importTeam(`
Urshifu @ Life Orb
Level: 91
Naive Nature
Ability: Unseen Fist
IVs: 21 SpA / 23 SpD
- Wicked Blow
- Sucker Punch
- Close Combat
- Iron Head

Dragapult @ Power Herb
Level: 89
Adamant Nature
Ability: Clear Body
- Dragon Darts
- Phantom Force
- Aqua Tail
- Infestation
      `);

      let executionResult = executeMove(Urshifu, Dragapult, 'Sucker Punch', new Field(), playerRng);
      expect(executionResult.attacker.curHP()).toBeLessThan(Urshifu.maxHP());
      expect(executionResult.defender.curHP()).toBe(0);
    });
  });
});