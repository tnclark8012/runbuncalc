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