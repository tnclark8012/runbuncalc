/* eslint-disable max-len */

import {
  Field, Pokemon
} from '@smogon/calc';
import { playerRng } from '../../../configuration';
import { importTeam } from '../../helper';
import { calculateMoveResult, createMove } from '../../moveScoring';
import { BattleFieldState, PokemonPosition, Trainer } from '../../moveScoring.contracts';
import { inGen } from '../../test-helper';
import { executeMoveOnState, generateAllActionCombinations } from './determine-move-order-and-execute';
import { MoveAction, PossibleTrainerAction } from './move-selection.contracts';

const RunAndBun = 8;
inGen(RunAndBun, ({gen, calculate, Pokemon, Move}) => {
  describe('Determine move order and execute', () => {
    it('applies Discharge to both opponents and the ally without redirecting it', () => {
      const emolga = Pokemon('Emolga');
      const lanturn = Pokemon('Lanturn', { ability: 'Volt Absorb', curHP: 30 });
      const seaking = Pokemon('Seaking', { ability: 'Lightning Rod', moves: ['Ice Beam'] });
      const marowak = Pokemon('Marowak', { ability: 'Lightning Rod' });
      const state = new BattleFieldState(
        new Trainer('Player', [new PokemonPosition(emolga), new PokemonPosition(lanturn)], []),
        new Trainer('CPU', [new PokemonPosition(seaking), new PokemonPosition(marowak)], []),
        new Field({ gameType: 'Doubles' }));
      const action: MoveAction = { type: 'move', pokemon: emolga,
        move: { move: createMove(emolga, 'Discharge'), target: { type: 'opponent', slot: 0 } } };
      const outcome = executeMoveOnState(state, state.player, action).outcome;
      expect(outcome.cpu.active.map(p => p.pokemon.boosts.spa)).toEqual([1, 1]);
      expect(outcome.player.active[1].pokemon.curHP()).toBe(30 + Math.floor(lanturn.maxHP() / 4));
      expect(state.cpu.active[0].pokemon.boosts.spa).toBe(0);
      const target = Pokemon('Grotle');
      expect(calculateMoveResult(outcome.cpu.active[0].pokemon, target, 'Ice Beam', outcome.cpuField, playerRng).highestRollPerHitDamage[0])
        .toBeGreaterThan(calculateMoveResult(seaking, target, 'Ice Beam', state.cpuField, playerRng).highestRollPerHitDamage[0]);
    });

    it.each([
      ['Thunderbolt', 'Lightning Rod'],
      ['Water Pulse', 'Storm Drain'],
    ])('redirects %s to the fastest eligible %s', (move, ability) => {
      const attacker = Pokemon('Pikachu');
      const intended = Pokemon('Snorlax');
      const slow = Pokemon('Marowak', { ability });
      const fast = Pokemon('Jolteon', { ability });
      const state = new BattleFieldState(
        new Trainer('Player', [new PokemonPosition(attacker), new PokemonPosition(fast)], []),
        new Trainer('CPU', [new PokemonPosition(intended), new PokemonPosition(slow)], []),
        new Field({ gameType: 'Doubles' }));
      const action: MoveAction = { type: 'move', pokemon: attacker,
        move: { move: createMove(attacker, move), target: { type: 'opponent', slot: 0 } } };
      const outcome = executeMoveOnState(state, state.player, action).outcome;
      expect(outcome.player.active[1].pokemon.boosts.spa).toBe(1);
      expect(outcome.cpu.active[0].pokemon.curHP()).toBe(intended.curHP());
      expect(outcome.cpu.active[1].pokemon.boosts.spa).toBe(0);
    });

    it('uses the current attacker state rather than its originally selected state', () => {
      const attacker = Pokemon('Seaking', { ability: 'Lightning Rod', moves: ['Ice Beam'] });
      const target = Pokemon('Grotle');
      const state = new BattleFieldState(
        new Trainer('Player', [new PokemonPosition(attacker.clone({ boosts: { spa: 2 } }))], []),
        new Trainer('CPU', [new PokemonPosition(target)], []), new Field());
      const action: MoveAction = { type: 'move', pokemon: attacker,
        move: { move: createMove(attacker, 'Ice Beam'), target: { type: 'opponent', slot: 0 } } };
      const outcome = executeMoveOnState(state, state.player, action).outcome;
      expect(outcome.player.active[0].pokemon.boosts.spa).toBe(2);
      expect(outcome.cpu.active[0].pokemon.curHP()).toBeLessThan(target.curHP());
    });

    it('applies Life Orb recoil once when the last spread target absorbs', () => {
      const attacker = Pokemon('Pikachu', { item: 'Life Orb' });
      const ally = Pokemon('Lanturn', { ability: 'Volt Absorb' });
      const target = Pokemon('Snorlax');
      const state = new BattleFieldState(
        new Trainer('Player', [new PokemonPosition(attacker), new PokemonPosition(ally)], []),
        new Trainer('CPU', [new PokemonPosition(target)], []), new Field({ gameType: 'Doubles' }));
      const action: MoveAction = { type: 'move', pokemon: attacker,
        move: { move: createMove(attacker, 'Discharge'), target: { type: 'opponent', slot: 0 } } };
      const outcome = executeMoveOnState(state, state.player, action).outcome;
      expect(outcome.cpu.active[0].pokemon.curHP()).toBeLessThan(target.curHP());
      expect(outcome.player.active[0].pokemon.curHP()).toBe(attacker.curHP() - Math.floor(attacker.maxHP() / 10));
    });

    it('applies Cotton Down for each spread target hit', () => {
      const attacker = Pokemon('Pikachu');
      const first = Pokemon('Gossifleur', { ability: 'Cotton Down' });
      const second = Pokemon('Eldegoss', { ability: 'Cotton Down' });
      const state = new BattleFieldState(
        new Trainer('Player', [new PokemonPosition(attacker)], []),
        new Trainer('CPU', [new PokemonPosition(first), new PokemonPosition(second)], []),
        new Field({ gameType: 'Doubles' }));
      const action: MoveAction = { type: 'move', pokemon: attacker,
        move: { move: createMove(attacker, 'Discharge'), target: { type: 'opponent', slot: 0 } } };
      expect(executeMoveOnState(state, state.player, action).outcome.player.active[0].pokemon.boosts.spe).toBe(-2);
    });

    it('generateAllActionCombinations', () => {
      let [Golurk, Flapple] = importTeam(`
Golurk @ Lum Berry
Level: 45
Jolly Nature
Ability: Iron Fist
- Earthquake
- Shadow Punch
- Hammer Arm
- Stealth Rock

Flapple @ Starf Berry
Level: 45
Hasty Nature
Ability: Gluttony
- Dragon Pulse
- Grav Apple
- Acrobatics
- Dragon Dance
`);
      let [Gyarados, Armaldo] = importTeam(`
Gyarados
Level: 91
Serious Nature
Ability: Intimidate
IVs: 24 HP / 24 Atk / 24 Def / 16 SpA / 29 SpD / 23 Spe
- Waterfall
- Ice Fang
- Crunch
- Scale Shot

Armaldo
Level: 91
Hardy Nature
Ability: Battle Armor
IVs: 24 HP / 10 Atk / 21 Def / 16 SpA / 28 SpD / 18 Spe
- Rapid Spin
- Leech Life
- Rock Blast
- Stone Edge
`);
      let trainer1: Trainer  = new Trainer('Player', [new PokemonPosition(Gyarados), new PokemonPosition(Armaldo)], []);
      let trainer2: Trainer  = new Trainer('CPU', [new PokemonPosition(Golurk), new PokemonPosition(Flapple)], []);
      let possibleActionsByPokemon: PossibleTrainerAction[][] = [
        generateEqualLikelyhoodActions(trainer1, Gyarados, [Golurk, Flapple]),
        generateEqualLikelyhoodActions(trainer1, Armaldo, [Golurk, Flapple]),
        generateEqualLikelyhoodActions(trainer2, Golurk, [Gyarados, Armaldo]),
        generateEqualLikelyhoodActions(trainer2, Flapple, [Gyarados, Armaldo]),
      ];
      let allPossibleTurns: PossibleTrainerAction[][] = generateAllActionCombinations(possibleActionsByPokemon);
      expect(allPossibleTurns.length).toBe(
        (4 /* moves */ * 2 /* possible targets */)**2 /* per pokemon */ **2 /* per side */); // 4 pokemon, each with 16 possible actions
      const gyaradosActions = allPossibleTurns
        .map(turn => turn.find(action => action.pokemon.pokemon === Gyarados)!);
      const gyaradosTargettingFlapple = gyaradosActions.filter(
        possibleAction => possibleAction?.action.type === 'move' &&
        (possibleAction.action.move.target.type === 'opponent' && 
          possibleAction.action.move.target.slot === 1))
        .map(possibleAction => (possibleAction.action as MoveAction).move.move.name);
      expect(gyaradosTargettingFlapple.length).toBe(allPossibleTurns.length / 2);
      // Each move should be equally represented when targetting Flapple
      const appearingMoves = new Map<string, number>();
      gyaradosTargettingFlapple.forEach(moveName => {
        appearingMoves.set(moveName, (appearingMoves.get(moveName) || 0) + 1);
      });
      appearingMoves.forEach((count, moveName) => {
        expect(count).toBe(gyaradosTargettingFlapple.length / 4);
      });
});
  });
});

function generateEqualLikelyhoodActions(trainer: Trainer, pokemon: Pokemon, targets: Pokemon[]): PossibleTrainerAction[] {
    let possibleActions: PossibleTrainerAction[] = [];

    for (let targetSlot = 0; targetSlot < targets.length; targetSlot++) {
        pokemon.moves.map(moveName => createMove(pokemon, moveName)).forEach(move => {
            possibleActions.push({
                action: {
                  type: 'move',
                  pokemon,
                  move: {
                    move,
                    target: { type: 'opponent', slot: targetSlot }
                  },
                  probability: 1 / (pokemon.moves.length * targets.length)
                },
                pokemon: new PokemonPosition(pokemon),
                slot: { slot: targetSlot },
                trainer,
            });
        });
    }

    return possibleActions;
}