/* eslint-disable max-len */

import {
  Field, Pokemon
} from '@smogon/calc';
import { usingHeuristics } from '../../../configuration';
import { importTeam } from '../../helper';
import { calculateAllMoves, createMove, toMoveResults } from '../../moveScoring';
import { BattleFieldState, CpuTrainer, PlayerTrainer, PokemonPosition, Trainer } from '../../moveScoring.contracts';
import { inGen } from '../../test-helper';
import { executeSwitch } from '../switching/execute-switch';
import { calculateCpuMoveResults } from './cpu-move-selection';
import { determineMoveOrderAndExecute, generateAllActionCombinations } from './determine-move-order-and-execute';
import { MoveAction, PossibleTrainerAction } from './move-selection.contracts';

const RunAndBun = 8;
inGen(RunAndBun, ({gen, calculate, Pokemon, Move}) => {
  describe('Metronome consecutive moves', () => {
    function battle() {
      const [player, cpu, replacement] = importTeam(`
Blissey
Level: 100
- Splash

Emolga @ Metronome
Level: 10
- Discharge

Snorlax
Level: 100
- Splash
`);
      return new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(player, true)], [replacement]),
        new CpuTrainer([new PokemonPosition(cpu, true)], []),
        new Field());
    }

    function turn(state: BattleFieldState, playerMove = 'Splash') {
      return usingHeuristics({
        playerActionProvider: {
          getPossibleActions: current => [[{
            trainer: current.player,
            pokemon: current.player.active[0],
            slot: { slot: 0 },
            action: {
              type: 'move', pokemon: current.player.active[0].pokemon, probability: 1,
              move: { move: createMove(current.player.active[0].pokemon, playerMove), target: { type: 'opponent', slot: 0 } }
            }
          }]]
        }
      }, () => determineMoveOrderAndExecute(state)[0].state);
    }

    it('uses the same previous-use count in AI scoring and execution, capped at double damage', () => {
      let state = battle();
      const damages: number[] = [];
      for (let i = 0; i < 7; i++) {
        const cpu = state.cpu.active[0];
        const player = state.player.active[0];
        const result = calculateCpuMoveResults(state, cpu, player).find(r => r.move.name === 'Discharge')!;
        expect(result.move.timesUsedWithMetronome).toBe(Math.min(i, 5));
        const hp = player.pokemon.curHP();
        const next = turn(state);
        damages.push(hp - next.player.active[0].pokemon.curHP());
        expect(damages[i]).toBe(result.highestRollPerHitDamage[0]);
        expect(next.cpu.active[0].lastMove).toEqual({ name: 'Discharge', consecutiveUses: Math.min(i + 1, 5) });
        expect(cpu.lastMove?.consecutiveUses ?? 0).toBe(Math.min(i, 5));
        state = next;
      }
      expect(damages[1]).toBeGreaterThan(damages[0]);
      expect(damages[5]).toBe(damages[6]);
      expect(damages[5]).toBeGreaterThan(damages[4]);
    });

    it('starts a new streak for a different move and resets after an avoided or immune move', () => {
      let state = battle();
      state = turn(state);
      state.cpu.active[0].pokemon.moves = [Move('Quick Attack').name];
      state = turn(state);
      expect(state.cpu.active[0].lastMove).toEqual({ name: 'Quick Attack', consecutiveUses: 1 });
      state.player.active[0].volatileStatus = { invulnerable: true };
      state = turn(state);
      expect(state.cpu.active[0].lastMove).toBeUndefined();

      state = battle();
      const [ground] = importTeam(`Garchomp
Level: 100
- Splash`);
      state.player.active[0].pokemon = ground;
      state.cpu.active[0].recordMove('Discharge');
      state = turn(state);
      expect(state.cpu.active[0].lastMove).toBeUndefined();
    });

    it('applies the streak to planned player moves and the AI estimate of those moves', () => {
      const initial = battle();
      let state = new BattleFieldState(
        new PlayerTrainer([initial.cpu.active[0]], []),
        new CpuTrainer([initial.player.active[0]], []),
        new Field());
      const first = turn(state, 'Discharge');
      const player = first.player.active[0];
      const cpu = first.cpu.active[0];
      const predicted = toMoveResults(calculateAllMoves(player.pokemon.gen, player.pokemon, cpu.pokemon, first.playerField, player))[0];
      expect(predicted.move.timesUsedWithMetronome).toBe(1);
      const hp = cpu.pokemon.curHP();
      state = turn(first, 'Discharge');
      expect(hp - state.cpu.active[0].pokemon.curHP()).toBe(predicted.lowestRollPerHitDamage[0]);
      expect(state.player.active[0].lastMove?.consecutiveUses).toBe(2);
    });

    it('does not boost a Pokémon without Metronome and resets a first-turn-only move that fails', () => {
      let state = battle();
      state.cpu.active[0].pokemon.item = undefined;
      const before = calculateCpuMoveResults(state, state.cpu.active[0], state.player.active[0])[0];
      state = turn(state);
      const after = calculateCpuMoveResults(state, state.cpu.active[0], state.player.active[0])[0];
      expect(after.highestRollPerHitDamage).toEqual(before.highestRollPerHitDamage);
      state.cpu.active[0].pokemon.moves = [Move('Fake Out').name];
      state.cpu.active[0].firstTurnOut = false;
      state = turn(state);
      expect(state.cpu.active[0].lastMove).toBeUndefined();
    });

    it('resets on switch and flinch while preserving the original branch', () => {
      let state = battle();
      state = turn(state);
      state.cpu.active[0].volatileStatus = { flinched: true };
      const flinched = turn(state);
      expect(flinched.cpu.active[0].lastMove).toBeUndefined();
      expect(state.cpu.active[0].lastMove?.consecutiveUses).toBe(1);

      const switched = executeSwitch(state, state.player, {
        type: 'switch', switchIn: state.player.party[0], target: { slot: 0 }
      }).outcome;
      const returned = executeSwitch(switched, switched.player, {
        type: 'switch', switchIn: switched.player.party[0], target: { slot: 0 }
      }).outcome;
      expect(returned.player.active[0].lastMove).toBeUndefined();
      expect(returned.cpu.active[0].lastMove?.consecutiveUses).toBe(1);
    });
  });

  describe('Determine move order and execute', () => {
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