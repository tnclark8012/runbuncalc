import {rebasePlannedParty, type ResolvedPlannedMember} from './party-rebase';
import type {SnapshotBoxExport} from '../../../src/exporter/run-and-bun/box-export';
import type {GameStateSnapshot} from '../../../src/exporter/run-and-bun/types';

const a = {personality: 1, originalTrainerId: 7};
const b = {personality: 2, originalTrainerId: 7};
const c = {personality: 3, originalTrainerId: 7};

function save(owned: {identity: typeof a; isEgg?: boolean}[]): GameStateSnapshot {
  return {player: {party: owned.slice(0, 1).map(mon => ({isEgg: false, isBadEgg: false, ...mon})),
    boxes: [{pokemon: owned.slice(1).map(mon => ({isEgg: false, isBadEgg: false, ...mon}))}]}} as unknown as GameStateSnapshot;
}

function exported(): SnapshotBoxExport {
  return {
    collection: {Imported: {
      customSets: {
        Gardevoir: {Gala: {item: 'Leftovers'}},
        'Gardevoir-Mega': {Gala: {item: 'Gardevoirite'}},
        Pikachu: {'Sparky 2': {item: ''}},
        Bulbasaur: {Leaf: {item: ''}},
      },
      party: ['Bulbasaur (Leaf)'],
      gameStateSnapshot: {} as GameStateSnapshot,
    }},
    identities: {'Gardevoir (Gala)': a, 'Gardevoir-Mega (Gala)': a, 'Pikachu (Sparky 2)': b, 'Bulbasaur (Leaf)': c},
    warnings: [],
  };
}

describe('planned party rebase', () => {
  it('keeps order and held items by identity, following renamed sets and the planned form', () => {
    const members: ResolvedPlannedMember[] = [
      {id: 'Pikachu (Sparky)', item: 'Light Ball', identity: b},
      {id: 'Gardevoir-Mega (Gala)', item: 'Gardevoirite', identity: a},
    ];
    const result = exported();
    expect(rebasePlannedParty(members, save([{identity: c}, {identity: a}, {identity: b}]), result)).toEqual({kept: true});
    const collection = result.collection.Imported;
    expect(collection.party).toEqual(['Pikachu (Sparky 2)', 'Gardevoir-Mega (Gala)']);
    expect(collection.customSets.Pikachu['Sparky 2'].item).toBe('Light Ball');
  });

  it('prefers the base form when the planned form no longer exists', () => {
    const result = exported();
    rebasePlannedParty([{id: 'Kirlia (Gala)', item: 'Choice Scarf', identity: a}], save([{identity: a}]), result);
    expect(result.collection.Imported.party).toEqual(['Gardevoir (Gala)']);
    expect(result.collection.Imported.customSets.Gardevoir.Gala.item).toBe('Choice Scarf');
  });

  it('leaves the save party when a member was released or is now an egg', () => {
    const result = exported();
    const members: ResolvedPlannedMember[] = [
      {id: 'Pikachu (Sparky)', item: '', identity: b},
      {id: 'Gardevoir (Gala)', item: '', identity: a},
    ];
    expect(rebasePlannedParty(members, save([{identity: c}, {identity: a, isEgg: true}]), result))
      .toEqual({kept: false, reason: 'No longer in your possession: Pikachu (Sparky), Gardevoir (Gala).'});
    expect(result.collection.Imported.party).toEqual(['Bulbasaur (Leaf)']);
  });

  it('does not re-add a planned member excluded from calculator sets', () => {
    const result = exported();
    delete result.identities['Gardevoir (Gala)'];
    delete result.identities['Gardevoir-Mega (Gala)'];
    delete result.collection.Imported.customSets.Gardevoir;
    delete result.collection.Imported.customSets['Gardevoir-Mega'];

    expect(rebasePlannedParty(
      [{id: 'Gardevoir (Gala)', item: '', identity: a}],
      save([{identity: c}, {identity: a}]),
      result,
    )).toEqual({kept: false, reason: 'Excluded from calculator sets: Gardevoir (Gala).'});
    expect(result.collection.Imported.party).toEqual(['Bulbasaur (Leaf)']);
  });
});
