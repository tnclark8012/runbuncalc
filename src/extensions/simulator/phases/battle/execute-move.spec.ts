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

      it.each([
        ['Lightning Rod', 'Thunderbolt', 'spa'],
        ['Storm Drain', 'Surf', 'spa'],
        ['Motor Drive', 'Thunderbolt', 'spe'],
        ['Sap Sipper', 'Energy Ball', 'atk'],
      ])('%s absorbs %s and boosts %s', (ability, move, stat) => {
        const attacker = Pokemon('Pikachu');
        const defender = Pokemon('Marowak', { ability, item: 'Focus Sash' });
        const result = executeMove(attacker, defender, move, new Field(), playerRng);
        expect(result.defender.curHP()).toBe(defender.curHP());
        expect(result.defender.boosts[stat as 'spa' | 'spe' | 'atk']).toBe(1);
        expect(result.defender.item).toBe('Focus Sash');
      });

      it.each([
        ['Volt Absorb', 'Thunderbolt'],
        ['Water Absorb', 'Surf'],
        ['Dry Skin', 'Surf'],
      ])('%s heals on %s and caps at full HP', (ability, move) => {
        const attacker = Pokemon('Pikachu');
        const defender = Pokemon('Lanturn', { ability });
        const injured = defender.clone({ curHP: defender.maxHP() - 1 });
        expect(executeMove(attacker, injured, move, new Field(), playerRng).defender.curHP()).toBe(defender.maxHP());
        const half = defender.clone({ curHP: Math.floor(defender.maxHP() / 2) });
        expect(executeMove(attacker, half, move, new Field(), playerRng).defender.curHP())
          .toBe(half.curHP() + Math.floor(half.maxHP() / 4));
      });

      it('activates Flash Fire for subsequent damage calculations', () => {
        const attacker = Pokemon('Pikachu');
        const defender = Pokemon('Arcanine', { ability: 'Flash Fire' });
        const activated = executeMove(attacker, defender, 'Flamethrower', new Field(), playerRng).defender;
        const target = Pokemon('Snorlax');
        expect(activated.abilityOn).toBe(true);
        expect(executeMove(activated.clone(), target, 'Flamethrower', new Field(), playerRng).defender.curHP())
          .toBeLessThan(executeMove(defender, target, 'Flamethrower', new Field(), playerRng).defender.curHP());
      });

      it('does not absorb through Mold Breaker or protection', () => {
        const attacker = Pokemon('Pikachu', { ability: 'Mold Breaker' });
        const defender = Pokemon('Lanturn', { ability: 'Volt Absorb', curHP: 30 });
        const bypassed = executeMove(attacker, defender, 'Thunderbolt', new Field(), playerRng);
        expect(bypassed.defender.curHP()).toBeLessThan(defender.curHP());
        const protectedField = new Field({ defenderSide: { isProtected: true } });
        expect(executeMove(Pokemon('Pikachu'), defender, 'Thunderbolt', protectedField, playerRng).defender.curHP()).toBe(30);
      });

      it('reports no damage for absorbed and protected hits', () => {
        const attacker = Pokemon('Pikachu');
        const defender = Pokemon('Lanturn', { ability: 'Volt Absorb' });
        expect(executeMove(attacker, defender, 'Thunderbolt', new Field(), playerRng).didDamage).toBe(false);
        expect(executeMove(attacker, defender, 'Fake Out',
          new Field({ defenderSide: { isProtected: true } }), playerRng).didDamage).toBe(false);
      });

      it('absorbs matching status moves and clamps boosts', () => {
        const defender = Pokemon('Marowak', { ability: 'Lightning Rod', boosts: { spa: 6 } });
        const result = executeMove(Pokemon('Pikachu'), defender, 'Thunder Wave', new Field(), playerRng);
        expect(result.defender.boosts.spa).toBe(6);
        expect(result.defender.status).toBe('');
      });
    });

    describe('Move effects', () => {
      it('Relic Song toggles Meloetta forme on hit and can put the target to sleep', () => {
        const meloetta = Pokemon('Meloetta', { level: 41, ability: 'Serene Grace', curHP: 100, boosts: { atk: 1 } });
        const defender = Pokemon('Snorlax', { level: 50 });

        const pirouette = executeMove(meloetta, defender, 'Relic Song', new Field(), cpuRng).attacker;
        expect(pirouette.name).toBe('Meloetta-Pirouette');
        expect(pirouette.id).toBe(meloetta.id);
        expect(pirouette.types).toEqual(['Normal', 'Fighting']);
        expect(pirouette.curHP()).toBe(100);
        expect(pirouette.boosts.atk).toBe(1);
        expect(executeMove(pirouette, defender, 'Relic Song', new Field(), cpuRng).attacker.name).toBe('Meloetta');

        const ghost = Pokemon('Gengar', { level: 50 });
        expect(executeMove(meloetta, ghost, 'Relic Song', new Field(), cpuRng).attacker.name).toBe('Meloetta');

        const outcomes = executeMoveOutcomes(meloetta, defender, Move('Relic Song'), new Field(), cpuRng, true);
        expect(outcomes.filter(outcome => outcome.defender.status === 'slp').reduce((sum, outcome) => sum + outcome.probability, 0)).toBeCloseTo(0.2);
      });

      it('Rock smash', () => {
        const { Gossifleur } = getBox();
        const [_, Clobbopus ] = OpposingTrainer('Triathlete Mikey');
        let executionResult = executeMove(Clobbopus, Gossifleur, 'Rock Smash', new Field(), cpuRng);
        expect(executionResult.defender.boosts.def).toBe(-1);
      })

      it('Iron Defense raises Defense by two stages', () => {
        const kommoo = Pokemon('Kommo-o', { level: 54 });
        const defender = Pokemon('Torterra', { level: 54 });
        const result = executeMove(kommoo, defender, 'Iron Defense', new Field(), cpuRng);
        expect(result.attacker.boosts.def).toBe(2);
      });

      it('Earthquake does not damage a Flying-type target', () => {
        const magmortar = Pokemon('Magmortar', { level: 56 });
        const talonflame = Pokemon('Talonflame', { level: 57 });
        const result = executeMove(magmortar, talonflame, 'Earthquake', new Field(), cpuRng);
        expect(result.didDamage).toBe(false);
        expect(result.defender.curHP()).toBe(talonflame.curHP());
      });

      it('Super Fang halves the target\'s current HP (#213)', () => {
        const attacker = Pokemon('Dedenne', { level: 39 });
        const defender = Pokemon('Torterra', { level: 42, curHP: 101 });
        expect(executeMove(attacker, defender, 'Super Fang', new Field(), cpuRng).defender.curHP()).toBe(51);
        expect(executeMove(attacker, defender.clone({ curHP: 1 }), 'Super Fang', new Field(), cpuRng).defender.curHP()).toBe(0);
      });

      it('Super Fang is a Dark move in Run & Bun, so it hits a Ghost type', () => {
        const attacker = Pokemon('Dedenne', { level: 39 });
        const defender = Pokemon('Gengar', { level: 39 });
        expect(executeMove(attacker, defender, 'Super Fang', new Field(), cpuRng).defender.curHP()).toBe(defender.maxHP() - Math.floor(defender.maxHP() / 2));
      });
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