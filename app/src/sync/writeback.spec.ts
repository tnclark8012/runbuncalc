import {webcrypto} from 'crypto';
import {writebackDisabledReason, writebackParty, type SyncBaseline} from './writeback';
import {writePartyToSnapshot, type CalculatorPartyRequest} from '../../../src/exporter/run-and-bun/party-writer';
import type {SaveAccessState, SaveRead} from '../storage/save-access.contracts';
import type {GameStateSnapshot} from '../../../src/exporter/run-and-bun/types';

jest.mock('../../../src/exporter/run-and-bun/party-writer', () => ({
  writePartyToSnapshot: jest.fn(async () => new Uint8Array([100, 101, 102])),
}));

const state: SaveAccessState = {
  source: 'folder', access: 'ready', canWrite: true, folderUri: 'folder', selectedUri: 'save',
  selectedFile: {uri: 'save', name: 'save.jg0', size: 3, modifiedAt: 123},
};
const read: SaveRead = {document: state.selectedFile!, bytes: 3, sha256: 'original', dataBase64: 'YWJj', readAt: 'now'};
const identity = {personality: 42, originalTrainerId: 7};
const snapshot: GameStateSnapshot = {
  schemaVersion: 1, game: 'run-and-bun', source: {format: 'john-gba-v10'},
  coverage: {party: 'decoded', boxes: 'decoded', bag: 'decoded', progress: 'trainer-defeat-flags-only', battle: 'partial-memory-with-unverified-phase'},
  progress: {defeatedTrainerIds: [], battleActivity: 'outside-battle', battleTypeFlagsRaw: 0, opponentTrainerIdA: null},
  limitations: [], player: {party: [], boxes: [], bag: [], currentBox: 0, itemTotals: []},
  battleMemory: {
    activity: 'outside-battle', phase: 'unknown', flagsRaw: 0, battlerCount: 0, battlers: [], opponentParty: [],
    completedTurnsCandidate: 0, weatherFlagsRaw: 0, fieldFlagsRaw: 0, sides: [], ai: null, rngSeed: 0,
    fieldTimers: {wonderRoom: 0, magicRoom: 0, trickRoom: 0, gravity: 0, raw: []},
  },
};
const baseline: SyncBaseline = {
  read, snapshot, collectionSnapshot: JSON.stringify(snapshot), identities: {'Bulbasaur (Leaf)': identity},
};
const request: CalculatorPartyRequest = {
  snapshot, party: [{id: 'Bulbasaur (Leaf)', item: ''}],
  selected: {id: 'Bulbasaur (Leaf)', hp: 12, status: 'Healthy'},
  pokecenterBlockedReason: null,
};

function setup() {
  return {
    getState: jest.fn(async () => state),
    readSelected: jest.fn(async () => read),
    writeSelected: jest.fn<Promise<SaveRead & {backupName: string}>, [unknown]>(async () => ({
      ...read, dataBase64: undefined,
      sha256: 'cb8379ac2098aa165029e3938a51da0bcecfc008fd6795f401178647f96c5b34',
      document: {...read.document, modifiedAt: 124}, backupName: 'save.jg0.bak',
    })),
  };
}

describe('guarded party write-back', () => {
  beforeAll(() => Object.defineProperty(globalThis, 'crypto', {configurable: true, value: webcrypto}));
  beforeEach(() => jest.clearAllMocks());

  it('requires a sync, an unchanged timestamp/selection, write access and an out-of-battle snapshot', () => {
    expect(writebackDisabledReason(state, null)).toContain('first');
    expect(writebackDisabledReason(state, baseline)).toBeNull();
    for (const changed of [
      {...state, access: 'missing' as const},
      {...state, canWrite: false},
      {...state, selectedFile: {...state.selectedFile!, uri: 'other'}},
      {...state, selectedFile: {...state.selectedFile!, modifiedAt: null}},
      {...state, selectedFile: {...state.selectedFile!, modifiedAt: 124}},
    ]) expect(writebackDisabledReason(changed, baseline)).not.toBeNull();
    expect(writebackDisabledReason(state, {...baseline, snapshot: {
      ...baseline.snapshot, battleMemory: {...baseline.snapshot.battleMemory, activity: 'in-battle'},
    }})).toContain('battle');
  });

  it('passes file revision guards to native and advances the baseline only after verified success', async () => {
    const access = setup();
    const result = await writebackParty(access, baseline, request);
    expect(writePartyToSnapshot).toHaveBeenCalledWith(new Uint8Array([97, 98, 99]), {
      party: [{identity, item: ''}], selected: {...request.selected, identity},
    });
    expect(access.writeSelected).toHaveBeenCalledWith({
      expectedUri: 'save', expectedModifiedAt: 123, expectedSha256: 'original', dataBase64: 'ZGVm',
    });
    expect(result.backupName).toBe('save.jg0.bak');
    expect(result.baseline.read.document.modifiedAt).toBe(124);
    expect(result.baseline.collectionSnapshot).toBe(baseline.collectionSnapshot);
    expect(baseline.read.document.modifiedAt).toBe(123);
  });

  it('blocks changed contents even when the file timestamp is unchanged', async () => {
    const access = setup();
    access.readSelected.mockResolvedValue({...read, sha256: 'changed'});
    await expect(writebackParty(access, baseline, request)).rejects.toThrow('changed');
    expect(access.writeSelected).not.toHaveBeenCalled();
    expect(writePartyToSnapshot).not.toHaveBeenCalled();
  });

  it('refuses healing in a documented gauntlet before reading or writing snapshot bytes', async () => {
    const access = setup();
    await expect(writebackParty(access, baseline, {...request, pokecenterBlockedReason: 'No Pokemon Center in this gauntlet.'}))
      .rejects.toThrow('gauntlet');
    expect(access.readSelected).not.toHaveBeenCalled();
    expect(access.writeSelected).not.toHaveBeenCalled();
  });

  it('blocks a different collection, unknown Pokemon and invalid transformations before native writes', async () => {
    const access = setup();
    await expect(writebackParty(access, baseline, {...request, snapshot: {}})).rejects.toThrow('collection changed');
    await expect(writebackParty(access, baseline, {...request, party: [{id: 'unknown', item: ''}]})).rejects.toThrow('Cannot match');
    jest.mocked(writePartyToSnapshot).mockRejectedValueOnce(new Error('Not enough items'));
    await expect(writebackParty(access, baseline, request)).rejects.toThrow('Not enough');
    expect(access.writeSelected).not.toHaveBeenCalled();
  });

  it('does not report success for a failed backup/write or an incorrect returned fingerprint', async () => {
    const access = setup();
    access.writeSelected.mockRejectedValueOnce(new Error('Backup failed'));
    await expect(writebackParty(access, baseline, request)).rejects.toThrow('Backup failed');
    access.writeSelected.mockResolvedValueOnce({...read, sha256: 'wrong', backupName: 'save.jg0.bak'});
    await expect(writebackParty(access, baseline, request)).rejects.toThrow('could not be verified');
    expect(baseline.read.document.modifiedAt).toBe(123);
  });
});
