/* eslint-disable max-len */

import {
  Field, Pokemon
} from '@smogon/calc';
import { attack, Heuristics, PlannedPlayerActionProvider } from '../../../configuration';
import { importTeam } from '../../helper';
import { createMove } from '../../moveScoring';
import { BattleFieldState, CpuTrainer, PlayerTrainer, PokemonPosition, Trainer } from '../../moveScoring.contracts';
import { inGen } from '../../test-helper';
import { runTurn } from '../../turn-state';
import * as endOfTurnAbilities from '../turn-end/end-of-turn-abilities';
import * as cpuSelection from './cpu-move-selection';
import { determineMoveOrderAndExecute, generateAllActionCombinations } from './determine-move-order-and-execute';
import { MoveAction, PossibleTrainerAction } from './move-selection.contracts';

const RunAndBun = 8;
inGen(RunAndBun, ({gen, calculate, Pokemon, Move}) => {
  describe('Determine move order and execute', () => {
    afterEach(() => {
      jest.restoreAllMocks();
      Heuristics.playerActionProvider = undefined;
    });

    function fakeOutScenario(options: { firstTurn?: boolean, target?: string, ability?: string, playerAbility?: string, cpuMove?: string, invulnerable?: boolean } = {}) {
      const [player, cpu] = importTeam(`
Lopunny
Level: 50
Ability: ${options.playerAbility || 'Limber'}
- Fake Out

${options.target || 'Blissey'}
Level: 50
Ability: ${options.ability || 'Natural Cure'}
- ${options.cpuMove || 'Tackle'}
`);
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(player, options.firstTurn ?? true)], []),
        new CpuTrainer([new PokemonPosition(cpu, true, options.invulnerable ? { invulnerable: true } : undefined)], []),
        new Field(),
        1
      );
      Heuristics.playerActionProvider = new PlannedPlayerActionProvider([[attack(player, 'Fake Out')]]);
      jest.spyOn(cpuSelection, 'getCpuPossibleActions').mockImplementation((_state, position) => [{
        type: 'move', pokemon: position.pokemon, probability: 1,
        move: { move: createMove(position.pokemon, options.cpuMove || 'Tackle'), target: { type: 'opponent', slot: 0 } }
      }]);
      return state;
    }

    test('Fake Out hits and prevents a pending move', () => {
      const state = fakeOutScenario();
      state.cpu.active[0].volatileStatus = { berryConsumed: true };
      const result = determineMoveOrderAndExecute(state)[0];
      expect(result.state.cpu.active[0].pokemon.curHP()).toBeLessThan(state.cpu.active[0].pokemon.curHP());
      expect(result.history.some(entry => entry.description.includes("flinched"))).toBe(true);
      expect(result.state.player.active[0].pokemon.curHP()).toBe(state.player.active[0].pokemon.curHP());
      expect(result.state.cpu.active[0].volatileStatus?.flinched).toBeUndefined();
      expect(result.state.cpu.active[0].volatileStatus?.berryConsumed).toBe(true);
    });

    test('planned Fake Out fails after the first turn', () => {
      const state = fakeOutScenario({ firstTurn: false });
      const result = determineMoveOrderAndExecute(state)[0];
      expect(result.state.cpu.active[0].pokemon.curHP()).toBe(state.cpu.active[0].pokemon.curHP());
      expect(result.history.some(entry => entry.description.includes('but it failed'))).toBe(true);
      expect(result.history.some(entry => entry.description.includes("flinched"))).toBe(false);
    });

    test.each(['Inner Focus', 'Shield Dust'])('%s prevents flinching', ability => {
      const state = fakeOutScenario({ ability });
      const result = determineMoveOrderAndExecute(state)[0];
      expect(result.state.cpu.active[0].pokemon.curHP()).toBeLessThan(state.cpu.active[0].pokemon.curHP());
      expect(result.history.some(entry => entry.description.includes('flinched'))).toBe(false);
      expect(result.state.player.active[0].pokemon.curHP()).toBeLessThan(state.player.active[0].pokemon.curHP());
    });

    test.each([
      { target: 'Sableye', ability: 'Prankster' },
      { invulnerable: true }
    ])('Fake Out does not flinch an unhittable target: %o', options => {
      const state = fakeOutScenario(options);
      const result = determineMoveOrderAndExecute(state)[0];
      expect(result.history.some(entry => entry.description.includes('flinched'))).toBe(false);
      expect(result.state.cpu.active[0].pokemon.curHP()).toBe(state.cpu.active[0].pokemon.curHP());
    });

    test('Fake Out does not flinch a target that already moved', () => {
      const state = fakeOutScenario({ target: 'Crobat', ability: 'Infiltrator', playerAbility: 'Inner Focus', cpuMove: 'Fake Out' });
      const result = determineMoveOrderAndExecute(state)[0];
      expect(result.history.filter(entry => entry.description.includes('used Fake Out'))).toHaveLength(2);
      expect(result.history.some(entry => entry.description.includes('flinched'))).toBe(false);
      expect(result.state.cpu.active[0].volatileStatus?.flinched).toBeUndefined();
    });

    test('Fake Out does not leave a flinch on a switched-in target', () => {
      const state = fakeOutScenario();
      const [incoming] = importTeam(`
Snorlax
Level: 50
- Tackle
`);
      state.cpu.party.push(incoming);
      jest.mocked(cpuSelection.getCpuPossibleActions).mockReturnValue([{
        type: 'switch', switchIn: incoming, target: { slot: 0 }, probability: 1
      }]);
      const result = determineMoveOrderAndExecute(state)[0];
      expect(result.state.cpu.active[0].pokemon.curHP()).toBeLessThan(incoming.curHP());
      expect(result.state.cpu.active[0].volatileStatus?.flinched).toBeUndefined();
    });

    test('end of turn clears flinching without clearing other volatile status', () => {
      const state = fakeOutScenario();
      state.turnNumber = 0;
      jest.spyOn(endOfTurnAbilities, 'applyEndOfTurnAbilities').mockImplementation(s => {
        const result = s.clone();
        result.cpu.active[0].volatileStatus = { flinched: true, berryConsumed: true };
        return result;
      });
      const result = runTurn(state)[0].state;
      expect(result.cpu.active[0].volatileStatus).toEqual({ berryConsumed: true });
    });

    test.each([
      { status: 'par' as const, expectedProbabilities: [0.25, 0.75], blockedText: 'fully paralyzed' },
      { status: 'frz' as const, expectedProbabilities: [0.2, 0.8], blockedText: 'frozen solid' }
    ])('$status branches whether the Pokémon can act', ({ status, expectedProbabilities, blockedText }) => {
      const state = statusScenario(status);
      const results = determineMoveOrderAndExecute(state);

      expect(results.map(result => result.probability).sort()).toEqual(expectedProbabilities.sort());
      expect(results.some(result => result.history.some(entry => entry.description.includes(blockedText)))).toBe(true);
    });

    test('tracks sleep turns and prevents actions until waking', () => {
      const state = statusScenario('slp');
      const results = determineMoveOrderAndExecute(state);

      expect(results).toHaveLength(3);
      expect(results.map(result => result.probability)).toEqual([1 / 3, 1 / 3, 1 / 3]);
      expect(results.every(result => result.history.some(entry => entry.description.includes('fast asleep')))).toBe(true);
      expect(results.map(result => result.state.cpu.active[0].volatileStatus?.sleepTurns).sort()).toEqual([1, 2, 3]);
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

function statusScenario(status: 'par' | 'slp' | 'frz'): BattleFieldState {
  const [player, cpu] = importTeam(`
Pikachu
Level: 50
Ability: Lightning Rod
- Tackle

Snorlax
Level: 50
Ability: Immunity
- Tackle
`);
  cpu.status = status;
  const state = new BattleFieldState(
    new PlayerTrainer([new PokemonPosition(player, true)], []),
    new CpuTrainer([new PokemonPosition(cpu, true)], []),
    new Field()
  );
  Heuristics.playerActionProvider = new PlannedPlayerActionProvider([[attack(player, 'Tackle')]]);
  jest.spyOn(cpuSelection, 'getCpuPossibleActions').mockImplementation((_state, position) => [{
    type: 'move',
    pokemon: position.pokemon,
    probability: 1,
    move: { move: createMove(position.pokemon, 'Tackle'), target: { type: 'opponent', slot: 0 } }
  }]);
  return state;
}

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