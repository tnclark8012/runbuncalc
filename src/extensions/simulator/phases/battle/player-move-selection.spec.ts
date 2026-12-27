/* eslint-disable max-len */

import {
  Field,
  Pokemon
} from '@smogon/calc';
import { OpposingTrainer } from '../../../trainer-sets';
import { importTeam } from '../../helper';
import { BattleFieldState, CpuTrainer, PlayerTrainer, PokemonPosition } from '../../moveScoring.contracts';
import { getBox } from '../../playthrough/museum.collection';
import { isMoveAction, PossibleAction } from './move-selection.contracts';
import { getPlayerPossibleActions } from './player-move-selection';

describe('Player Move Selection', () => {
  test.each([true, false])('Fake Out availability with firstTurnOut=%s', firstTurnOut => {
    let [player, cpu] = importTeam(`
Lopunny @ Lopunnite
- Fake Out
- Quick Attack

Blissey
- Tackle
`);
    const state = new BattleFieldState(
      new PlayerTrainer([new PokemonPosition(player, firstTurnOut)], []),
      new CpuTrainer([new PokemonPosition(cpu, true)], []),
      new Field()
    );
    const moves = getPlayerPossibleActions(state)[0]
      .map(a => a.action)
      .filter(isMoveAction);
    expect(moves.filter(a => a.move.move.name === 'Fake Out')).toHaveLength(firstTurnOut ? 2 : 0);
    expect(moves.filter(a => a.move.move.name === 'Quick Attack')).toHaveLength(2);
  });

  test('Excludes self-fainting moves', () => {
    let [player, cpu] = importTeam(`
Snorlax
- Explosion
- Self-Destruct
- Misty Explosion
- Body Slam

Blissey
- Tackle
`);
    const moves = getPlayerActionsFor1v1(player, cpu)
      .filter(isMoveAction)
      .map(action => action.move.move.name);

    expect(moves).not.toContain('Explosion');
    expect(moves).not.toContain('Self-Destruct');
    expect(moves).not.toContain('Misty Explosion');
    expect(moves).toContain('Body Slam');
  });

  describe('Mega evolution', () => {
    test(`Considers mega evolving`, () => {
      let [Lopunny, Aerodactyl] = importTeam(`
Lopunny @ Lopunnite
Level: 1
- Fake out
- Hyper Beam

Aerodactyl
Level: 100
- Stone Edge
`);

      let possibleActions = getPlayerActionsFor1v1(Lopunny, Aerodactyl);
      expect(possibleActions.length).toBe(4); // 2 moves + 2 mega moves
      expect(possibleActions.filter(action => isMoveAction(action) && action.pokemon.name === "Lopunny-Mega").length).toBe(2);
      expect(possibleActions.filter(action => isMoveAction(action) && action.pokemon.name === "Lopunny").length).toBe(2);
    });
  });

  describe('Switches', () => {
    test('Any time switching', () => {
      let { Gossifleur, Turtwig, Starly, Poochyena } = getBox();
      let [Grubbin, Pineco, Sizzlipede] = OpposingTrainer('Bug Catcher Rick');

      // Grubbin = Grubbin.clone({ curHP: 0 });
      let state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(Turtwig)], [Gossifleur, Starly, Poochyena]),
        new CpuTrainer([new PokemonPosition(Grubbin, true)], [Pineco, Sizzlipede]),
        new Field()
      );

      let actions = getPlayerPossibleActions(state);
      expect(actions.length).toBe(1);
      let actionsForTurtwig = actions[0];
      expect(actionsForTurtwig.filter(action => action.action.type === 'switch').length).toBe(3);
    });
  })
});

function getPlayerActionsFor1v1(playerPokemon: Pokemon, cpuPokemon: Pokemon): PossibleAction[] {
  const state = new BattleFieldState(
    new PlayerTrainer(
      [new PokemonPosition(playerPokemon, true)],
      [],
    ),
    new CpuTrainer(
      [new PokemonPosition(cpuPokemon)],
      [],
    ),
    new Field()
  );
  let possibleActions = getPlayerPossibleActions(state);
  return possibleActions[0].map(p => p.action);
}