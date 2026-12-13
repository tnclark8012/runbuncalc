/* eslint-disable max-len */
import {
  Field
} from '@smogon/calc';
import { cpuRng, playerRng } from '../../../configuration';
import { OpposingTrainer } from '../../../trainer-sets';
import { importTeam } from '../../helper';
import { getBox } from '../../playthrough/museum.collection';
import { inGen } from '../../test-helper';
import { executeMove } from './execute-move';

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