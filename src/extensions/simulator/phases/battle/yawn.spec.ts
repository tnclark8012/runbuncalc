import { Field, Move, Pokemon } from '@smogon/calc';
import { AbilityName, ItemName } from '@smogon/calc/dist/data/interface';
import { PokemonReplacer } from '../../battle-field-state-visitor';
import { BattleFieldState, CpuTrainer, PlayerTrainer, PokemonPosition } from '../../moveScoring.contracts';
import { applyTransforms, runTurn } from '../../turn-state';
import { executeSwitch } from '../switching/execute-switch';
import { applyEndOfTurnYawnEffects } from '../turn-end/end-of-turn-effects';
import * as cpuMoveSelection from './cpu-move-selection';
import { determineMoveOrderAndExecute, executeMoveOnState } from './determine-move-order-and-execute';
import { PossibleMoveAction } from './move-selection.contracts';
import * as playerMoveSelection from './player-move-selection';

describe('Yawn', () => {
  function createState(): BattleFieldState {
    return new BattleFieldState(
      new PlayerTrainer([new PokemonPosition(new Pokemon(8, 'Musharna', { moves: ['Yawn'] }))], []),
      new CpuTrainer([new PokemonPosition(new Pokemon(8, 'Emolga', { moves: ['Splash'] }))], []),
      new Field()
    );
  }

  function move(pokemon: Pokemon): PossibleMoveAction {
    return {
      type: 'move', probability: 1, pokemon,
      move: { move: new Move(8, pokemon.moves[0]), target: { type: 'opponent', slot: 0 } }
    };
  }

  beforeEach(() => {
    jest.spyOn(cpuMoveSelection, 'getCpuPossibleActions')
      .mockImplementation((_state, position) => [move(position.pokemon)]);
    jest.spyOn(playerMoveSelection, 'getPlayerPossibleActions')
      .mockImplementation(state => state.player.active.map((position, slot) => [{
        trainer: state.player, pokemon: position, slot: { slot }, action: move(position.pokemon)
      }]));
  });

  afterEach(() => jest.restoreAllMocks());

  it('makes the target drowsy, then branches into 1–3 turns of sleep on the following turn', () => {
    const state = createState();
    const [first] = runTurn(state);
    expect(first.probability).toBe(1);
    expect(first.state.cpu.active[0].pokemon.status).toBe('');
    expect(first.state.cpu.active[0].volatileStatus?.drowsyTurnsRemaining).toBe(1);
    expect(state.cpu.active[0].volatileStatus).toBeUndefined();

    const outcomes = runTurn(first.state);
    expect(outcomes).toHaveLength(3);
    expect(outcomes.map(o => o.probability)).toEqual([1 / 3, 1 / 3, 1 / 3]);
    expect(outcomes.map(o => o.state.cpu.active[0].volatileStatus?.sleepTurns)).toEqual([2, 3, 4]);
    for (const outcome of outcomes) {
      expect(outcome.state.cpu.active[0].pokemon.status).toBe('slp');
      expect(outcome.state.cpu.active[0].volatileStatus?.drowsyTurnsRemaining).toBeUndefined();
      expect(outcome.history.some(entry => entry.description.includes('used Yawn'))).toBe(true);
    }
  });

  it('also supports CPU Yawn users', () => {
    const state = createState();
    state.player.active[0].pokemon.moves = [new Move(8, 'Splash').name];
    state.cpu.active[0].pokemon.moves = [new Move(8, 'Yawn').name];
    const [outcome] = runTurn(state);
    expect(outcome.state.player.active[0].volatileStatus?.drowsyTurnsRemaining).toBe(1);
  });

  it('applies Yawn only to the selected opponent in doubles', () => {
    const state = createState();
    state.field.gameType = 'Doubles';
    state.cpu.active.push(new PokemonPosition(new Pokemon(8, 'Pikachu', { ability: 'Lightning Rod' })));
    const attacker = state.player.active[0].pokemon;
    const [outcome] = executeMoveOnState(state, state.player, {
      ...move(attacker), move: { move: new Move(8, 'Yawn'), target: { type: 'opponent', slot: 1 } }
    });
    expect(outcome.outcome.cpu.active[0].volatileStatus?.drowsyTurnsRemaining).toBeUndefined();
    expect(outcome.outcome.cpu.active[1].volatileStatus?.drowsyTurnsRemaining).toBe(2);
    expect(state.cpu.active[1].volatileStatus).toBeUndefined();
  });

  it('checks the selected target rather than another opponent for Yawn failure', () => {
    const state = createState();
    state.field.gameType = 'Doubles';
    state.cpu.active[0].pokemon.status = 'par';
    state.cpu.active.push(new PokemonPosition(new Pokemon(8, 'Pikachu')));
    const attacker = state.player.active[0].pokemon;
    const [outcome] = executeMoveOnState(state, state.player, {
      ...move(attacker), move: { move: new Move(8, 'Yawn'), target: { type: 'opponent', slot: 1 } }
    });
    expect(outcome.outcome.cpu.active[1].volatileStatus?.drowsyTurnsRemaining).toBe(2);
  });

  it.each(['par', 'slp', 'psn', 'tox', 'brn', 'frz'] as const)('fails against a target with %s', status => {
    const state = createState();
    state.cpu.active[0].pokemon.status = status;
    const [outcome] = determineMoveOrderAndExecute(state);
    expect(outcome.state.cpu.active[0].volatileStatus?.drowsyTurnsRemaining).toBeUndefined();
  });

  it('does not reset an existing Yawn timer', () => {
    const state = createState();
    state.cpu.active[0].volatileStatus = { drowsyTurnsRemaining: 1 };
    const [outcome] = determineMoveOrderAndExecute(state);
    expect(outcome.state.cpu.active[0].volatileStatus?.drowsyTurnsRemaining).toBe(1);
  });

  it.each(['Lum Berry', 'Chesto Berry'] as const)('keeps %s until sleep occurs and then cures it without branching', item => {
    const state = createState();
    state.cpu.active[0].pokemon.item = item as ItemName;
    const [first] = runTurn(state);
    expect(first.state.cpu.active[0].pokemon.item).toBe(item);
    const outcomes = runTurn(first.state);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].probability).toBe(1);
    expect(outcomes[0].state.cpu.active[0].pokemon.status).toBe('');
    expect(outcomes[0].state.cpu.active[0].pokemon.item).toBeUndefined();
    expect(outcomes[0].state.cpu.active[0].volatileStatus).toEqual({ berryConsumed: true });
  });

  it('clears drowsy on switching, including when the target switches back in', () => {
    const state = createState();
    state.cpu.active[0].volatileStatus = { drowsyTurnsRemaining: 1 };
    const incoming = new Pokemon(8, 'Pikachu');
    state.cpu.party.push(incoming);
    const switched = executeSwitch(state, state.cpu, {
      type: 'switch', switchIn: incoming, target: { slot: 0 }
    }).outcome;
    const returned = executeSwitch(switched, switched.cpu, {
      type: 'switch', switchIn: state.cpu.active[0].pokemon, target: { slot: 0 }
    }).outcome;
    expect(returned.cpu.active[0].volatileStatus).toBeUndefined();
    expect(applyEndOfTurnYawnEffects(returned)[0].state.cpu.active[0].pokemon.status).toBe('');
    expect(state.cpu.active[0].volatileStatus?.drowsyTurnsRemaining).toBe(1);
  });

  it.each(['Cheri Berry', 'Sitrus Berry'] as const)('does not consume an unrelated %s', item => {
    const state = createState();
    state.cpu.active[0].pokemon = state.cpu.active[0].pokemon.clone({ item: item as ItemName, curHP: 10 });
    state.cpu.active[0].pokemon.moves = [new Move(8, 'Yawn').name];
    const [first] = runTurn(state);
    expect(first.state.cpu.active[0].pokemon.item).toBe(item);
    for (const outcome of runTurn(first.state)) {
      expect(outcome.state.cpu.active[0].pokemon.item).toBe(item);
      expect(outcome.state.cpu.active[0].pokemon.curHP()).toBe(10);
      expect(outcome.state.cpu.active[0].pokemon.status).toBe('slp');
    }
  });

  it('does not carry flinch into the next turn while asleep', () => {
    const state = createState();
    state.cpu.active[0].pokemon.status = 'slp';
    state.cpu.active[0].volatileStatus = { sleepTurns: 2, flinched: true };
    const [outcome] = runTurn(state);
    expect(outcome.state.cpu.active[0].volatileStatus?.flinched).toBeUndefined();
  });

  it.each([1, 2, 3])('prevents acting for exactly %i turns, then wakes up', duration => {
    let state = createState();
    state.player.active[0].pokemon.moves = [new Move(8, 'Splash').name];
    state.cpu.active[0].pokemon.status = 'slp';
    state.cpu.active[0].volatileStatus = { sleepTurns: duration + 1 };
    for (let turn = 0; turn < duration; turn++) {
      const [outcome] = determineMoveOrderAndExecute(state);
      expect(outcome.history.some(entry => entry.description.includes('fast asleep'))).toBe(true);
      expect(outcome.state.cpu.active[0].volatileStatus?.sleepTurns).toBe(duration - turn);
      state = outcome.state;
    }
    const [awake] = determineMoveOrderAndExecute(state);
    expect(awake.state.cpu.active[0].pokemon.status).toBe('');
    expect(awake.history.some(entry => entry.description.startsWith("CPU's") && entry.description.includes('used Splash'))).toBe(true);
  });

  it('preserves independent volatile effects when a move replaces a Pokemon', () => {
    const state = createState();
    state.cpu.active[0].volatileStatus = { drowsyTurnsRemaining: 1, berryConsumed: true };
    const result = PokemonReplacer.replace(state, state.cpu.active[0].pokemon.clone({ curHP: 10 }));
    expect(result.cpu.active[0].volatileStatus).toEqual(state.cpu.active[0].volatileStatus);
    expect(result.cpu.active[0].volatileStatus).not.toBe(state.cpu.active[0].volatileStatus);
  });

  it('preserves drowsy while charging and executing a two-turn move', () => {
    const state = createState();
    state.cpu.active[0].pokemon.moves = [new Move(8, 'Solar Beam').name];
    const [first] = runTurn(state);
    expect(first.state.cpu.active[0].volatileStatus).toMatchObject({
      chargingMove: 'Solar Beam', drowsyTurnsRemaining: 1
    });
    const outcomes = runTurn(first.state);
    expect(outcomes).toHaveLength(3);
    for (const outcome of outcomes) {
      expect(outcome.state.cpu.active[0].pokemon.status).toBe('slp');
      expect(outcome.state.cpu.active[0].volatileStatus?.chargingMove).toBeUndefined();
    }
  });

  it.each(['status', 'fainted', 'ability', 'terrain'])('does not induce sleep if blocked by %s at resolution', blocker => {
    const state = createState();
    const target = state.player.active[0];
    target.volatileStatus = { drowsyTurnsRemaining: 1 };
    if (blocker === 'status') target.pokemon.status = 'par';
    if (blocker === 'fainted') target.pokemon = target.pokemon.clone({ curHP: 0 });
    if (blocker === 'ability') target.pokemon.ability = 'Insomnia' as AbilityName;
    if (blocker === 'terrain') state.field.terrain = 'Electric';
    const outcomes = applyEndOfTurnYawnEffects(state);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0].state.player.active[0].pokemon.status).not.toBe('slp');
    expect(outcomes[0].state.player.active[0].volatileStatus?.drowsyTurnsRemaining).toBeUndefined();
  });

  it('multiplies incoming probabilities and independent sleep durations', () => {
    const state = createState();
    state.player.active[0].volatileStatus = { drowsyTurnsRemaining: 1 };
    state.cpu.active[0].volatileStatus = { drowsyTurnsRemaining: 1 };
    const outcomes = applyTransforms(state, [
      s => [{ type: 'possible', probability: 0.5, state: s, history: [] }],
      applyEndOfTurnYawnEffects
    ]);
    expect(outcomes).toHaveLength(9);
    expect(outcomes.reduce((total, outcome) => total + outcome.probability, 0)).toBeCloseTo(0.5);
    expect(new Set(outcomes.map(o => [
      o.state.player.active[0].volatileStatus?.sleepTurns,
      o.state.cpu.active[0].volatileStatus?.sleepTurns
    ].join(','))).size).toBe(9);
  });

  it('combines status proc branches with Yawn resolution', () => {
    const state = createState();
    state.cpu.active[0].pokemon = new Pokemon(8, 'Snorlax', { moves: ['Splash'] });
    const [first] = runTurn(state);
    first.state.player.active[0].pokemon.moves = [new Move(8, 'Discharge').name];
    const outcomes = runTurn(first.state);
    const paralyzed = outcomes.filter(outcome => outcome.state.cpu.active[0].pokemon.status === 'par');
    const asleep = outcomes.filter(outcome => outcome.state.cpu.active[0].pokemon.status === 'slp');
    expect(paralyzed).toHaveLength(1);
    expect(paralyzed[0].probability).toBeCloseTo(0.3);
    expect(asleep).toHaveLength(3);
    for (const outcome of asleep) expect(outcome.probability).toBeCloseTo(0.7 / 3);
    expect(outcomes.reduce((total, outcome) => total + outcome.probability, 0)).toBeCloseTo(1);
  });
});
