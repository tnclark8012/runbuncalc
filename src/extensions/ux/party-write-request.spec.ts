import {getPartyWriteRequest} from './party-write-request';
import {getActiveCollection} from '../core/storage';
import {getSnapshotHealingAvailability, getTrainerHealingAvailability} from '../trainer-sets.metadata';
import {getTrainerNameByPokemonIndex} from '../trainer-sets';
import type {RunAndBunProgress} from '../../exporter/run-and-bun/progress';

jest.mock('../core/storage', () => ({getActiveCollection: jest.fn()}));
jest.mock('../trainer-sets', () => ({getTrainerNameByPokemonIndex: jest.fn()}));
jest.mock('../trainer-sets.metadata', () => ({
  getSnapshotHealingAvailability: jest.fn(), getTrainerHealingAvailability: jest.fn(),
}));

const progress: RunAndBunProgress = {
  defeatedTrainerIds: [605], battleActivity: 'outside-battle', battleTypeFlagsRaw: 0, opponentTrainerIdA: null,
};
const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
const jqueryDescriptor = Object.getOwnPropertyDescriptor(globalThis, '$');

describe('calculator party write request', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    globalThis.nextTrainerId = 34;
    jest.mocked(getTrainerNameByPokemonIndex).mockReturnValue('Lass Janice');
    jest.mocked(getActiveCollection).mockReturnValue({
      party: ['Bulbasaur (Leaf)', 'Bulbasaur (Bud)'], gameStateSnapshot: {fixture: true},
      customSets: {Bulbasaur: {Leaf: {item: 'Leftovers'}, Bud: {item: 'Sitrus Berry'}}},
    });
    jest.mocked(getTrainerHealingAvailability).mockReturnValue({healing: 'unknown', pokecenter: 'unknown', reason: 'Unknown.'});
    jest.mocked(getSnapshotHealingAvailability).mockReturnValue({
      healing: 'unknown', pokecenter: 'unknown', gauntlet: 'unknown', reason: 'Unknown.',
    });
    Object.defineProperty(globalThis, 'document', {configurable: true, value: {
      querySelectorAll: () => [{dataset: {id: 'Bulbasaur (Bud)'}}, {dataset: {id: 'Bulbasaur (Leaf)'}}],
    }});
    const values: Record<string, string> = {
      '.player': 'Bulbasaur (Leaf)', '#p1 .item': '', '#p1 .current-hp': '12', '#p1 .status': 'Burned',
    };
    Object.defineProperty(globalThis, '$', {configurable: true, value: (selector: string) => ({val: () => values[selector]})});
  });

  afterAll(() => {
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor);
    else Reflect.deleteProperty(globalThis, 'document');
    if (jqueryDescriptor) Object.defineProperty(globalThis, '$', jqueryDescriptor);
    else Reflect.deleteProperty(globalThis, '$');
  });

  it('uses visible party order and current selected HP/status/item, not stored order or unrelated edits', () => {
    expect(getPartyWriteRequest(progress)).toEqual({
      snapshot: {fixture: true},
      party: [{id: 'Bulbasaur (Bud)', item: 'Sitrus Berry'}, {id: 'Bulbasaur (Leaf)', item: ''}],
      selected: {id: 'Bulbasaur (Leaf)', hp: 12, status: 'Burned'}, pokecenterBlockedReason: null,
    });
    expect(getSnapshotHealingAvailability).toHaveBeenCalledWith(progress);
  });

  it('blocks documented current-trainer gauntlets', () => {
    jest.mocked(getTrainerHealingAvailability).mockReturnValue({
      healing: 'unavailable', pokecenter: 'unavailable', reason: 'No healing in the selected gauntlet.',
    });
    expect(getPartyWriteRequest(progress).pokecenterBlockedReason).toBe('No healing in the selected gauntlet.');
  });

  it('does not allow changing the calc trainer to bypass a snapshot-based healing blocker', () => {
    jest.mocked(getSnapshotHealingAvailability).mockReturnValue({
      healing: 'unavailable', pokecenter: 'unavailable', gauntlet: 'unknown', reason: 'Snapshot gauntlet is unfinished.',
    });
    expect(getPartyWriteRequest(progress).pokecenterBlockedReason).toBe('Snapshot gauntlet is unfinished.');
  });
});
