import {getPartyWriteRequest} from './party-write-request';
import {getActiveCollection} from '../core/storage';
import {getTrainerNameByPokemonIndex} from '../trainer-sets';
import type {RunAndBunProgress} from '../../exporter/run-and-bun/progress';

jest.mock('../core/storage', () => ({getActiveCollection: jest.fn()}));
jest.mock('../trainer-sets', () => ({
  ...jest.requireActual('../trainer-sets'), getTrainerNameByPokemonIndex: jest.fn(),
}));

const progress: RunAndBunProgress = {
  defeatedTrainerIds: [605], rivalBranch: null, battleActivity: 'outside-battle', battleTypeFlagsRaw: 0, opponentTrainerIdA: null,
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
  });

  it.each(['Team Aqua Grunt Museum #1', 'Team Aqua Grunt Museum #2'] as const)(
    'allows party preparation with %s selected before the first gauntlet win', trainer => {
      jest.mocked(getTrainerNameByPokemonIndex).mockReturnValue(trainer);
      expect(getPartyWriteRequest(progress).pokecenterBlockedReason).toBeNull();
    },
  );

  it('retains the selected gauntlet restriction when the opener is beaten out of order', () => {
    jest.mocked(getTrainerNameByPokemonIndex).mockReturnValue('Cool Trainer Gerald');
    expect(getPartyWriteRequest(progress).pokecenterBlockedReason).toBeNull();
    // Gerald and Axle beaten with Keegan between them unbeaten is not a snapshot-provable prefix.
    const reason = getPartyWriteRequest({...progress, defeatedTrainerIds: [648, 203]}).pokecenterBlockedReason;
    expect(reason).toContain('Cool Trainer Gerald through Kindler Axle');
    expect(reason).not.toContain('unfinished documented gauntlet');
  });

  it('retains the outer gauntlet restriction when the inner opener is unbeaten', () => {
    jest.mocked(getTrainerNameByPokemonIndex).mockReturnValue('Team Aqua Grunt Mt Pyre #1');
    const reason = getPartyWriteRequest({...progress, defeatedTrainerIds: [247, 858]}).pokecenterBlockedReason;
    expect(reason).toContain('Psychic Kayla through Team Aqua Grunt Mt Pyre #2');
    expect(reason).not.toContain('Team Aqua Grunt Mt Pyre #1 through');
  });

  it('does not allow pre-gauntlet party preparation during battle', () => {
    jest.mocked(getTrainerNameByPokemonIndex).mockReturnValue('Team Aqua Grunt Museum #1');
    expect(getPartyWriteRequest({...progress, battleActivity: 'in-battle'}).pokecenterBlockedReason).toContain('active battle');
  });

  it('does not allow changing the calc trainer to bypass a snapshot-based healing blocker', () => {
    expect(getPartyWriteRequest({...progress, defeatedTrainerIds: [20]}).pokecenterBlockedReason).toContain('unfinished documented gauntlet');
  });
});
