import {webcrypto} from 'crypto';
import {isSameRevision, writebackDisabledReason, writebackParty, type PokeCenterCalculator} from './writeback';
import {writePartyToSnapshot, type CalculatorPartyRequest} from '../../../src/exporter/run-and-bun/party-writer';
import {decodeRunAndBunSnapshot} from '../../../src/exporter/run-and-bun/decoder';
import type {SaveAccessState, SaveRead} from '../storage/save-access.contracts';
import type {GameStateSnapshot} from '../../../src/exporter/run-and-bun/types';

jest.mock('../../../src/exporter/run-and-bun/party-writer', () => ({
  ...jest.requireActual('../../../src/exporter/run-and-bun/party-writer'),
  writePartyToSnapshot: jest.fn(async () => new Uint8Array([100, 101, 102])),
}));
jest.mock('../../../src/exporter/run-and-bun/decoder', () => ({decodeRunAndBunSnapshot: jest.fn()}));
jest.mock('../../../src/exporter/run-and-bun/box-export', () => ({
  snapshotToBoxExport: jest.fn(() => ({
    collection: {Imported: {customSets: {Bulbasaur: {Leaf: {item: ''}}, Pidgey: {Sky: {item: ''}}}, party: ['Pidgey (Sky)']}},
    identities: {'Bulbasaur (Leaf)': {personality: 42, originalTrainerId: 7}, 'Pidgey (Sky)': {personality: 9, originalTrainerId: 7}},
    warnings: [],
  })),
}));

const state: SaveAccessState = {
  source: 'folder', access: 'ready', canWrite: true, folderUri: 'folder', selectedUri: 'save',
  selectedFile: {uri: 'save', name: 'save.jg0', size: 3, modifiedAt: 123},
};
const read: SaveRead = {document: state.selectedFile!, bytes: 3, sha256: 'original', dataBase64: 'YWJj', readAt: 'now'};
const identity = {personality: 42, originalTrainerId: 7};

function snapshot(defeated: number[], hp = 30, owned = [identity]): GameStateSnapshot {
  return {
    progress: {defeatedTrainerIds: defeated, rivalBranch: null, battleActivity: 'outside-battle', battleTypeFlagsRaw: 0, opponentTrainerIdA: null},
    player: {
      party: owned.map((mon, slot) => ({identity: mon, location: {kind: 'party', slot}, isEgg: false, isBadEgg: false, condition: {hp}})),
      boxes: [],
    },
  } as unknown as GameStateSnapshot;
}

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

function setup(planned = snapshot([1]), current = planned) {
  jest.mocked(decodeRunAndBunSnapshot).mockResolvedValue(current);
  const request: CalculatorPartyRequest = {
    snapshot: planned, party: [{id: 'Bulbasaur (Leaf)', item: 'Oran Berry'}],
    selected: {id: 'Bulbasaur (Leaf)', hp: 12, status: 'Burned'}, pokecenterBlockedReason: null,
  };
  const calculator = {
    importBox: jest.fn<void, [string]>(),
    applyTrainer: jest.fn(),
    getRequest: jest.fn((_progress?: unknown) => request),
  } satisfies PokeCenterCalculator;
  const access = {
    getState: jest.fn(async () => state),
    readSelected: jest.fn(async () => read),
    writeSelected: jest.fn<Promise<SaveRead & {backupName: string}>, [unknown]>(async () => ({
      ...read, dataBase64: undefined,
      sha256: 'cb8379ac2098aa165029e3938a51da0bcecfc008fd6795f401178647f96c5b34',
      document: {...read.document, modifiedAt: 124}, backupName: 'save.jg0.bak',
    })),
  };
  return {access, calculator, request, storage: new MemoryStorage()};
}

describe('Poké Center party write-back', () => {
  beforeAll(() => Object.defineProperty(globalThis, 'crypto', {configurable: true, value: webcrypto}));
  beforeEach(() => jest.clearAllMocks());

  it('only requires a ready, writable snapshot connection', () => {
    expect(writebackDisabledReason(state)).toBeNull();
    expect(writebackDisabledReason({...state, access: 'missing'})).not.toBeNull();
    expect(writebackDisabledReason({...state, canWrite: false})).toContain('write access');
  });

  it('treats a changed timestamp or size as a newer revision', () => {
    expect(isSameRevision(state, read)).toBe(true);
    expect(isSameRevision(state, null)).toBe(false);
    expect(isSameRevision({...state, selectedFile: {...state.selectedFile!, modifiedAt: 124}}, read)).toBe(false);
    expect(isSameRevision({...state, selectedFile: {...state.selectedFile!, size: 4}}, read)).toBe(false);
  });

  it('writes an in-sync save directly with the calculator HP, status and items, guarded by its revision', async () => {
    const {access, calculator, storage} = setup();
    const result = await writebackParty(access, calculator, storage);
    expect(calculator.importBox).not.toHaveBeenCalled();
    expect(writePartyToSnapshot).toHaveBeenCalledWith(new Uint8Array([97, 98, 99]), {
      party: [{identity, item: 'Oran Berry'}], selected: {id: 'Bulbasaur (Leaf)', hp: 12, status: 'Burned', identity},
    });
    expect(access.writeSelected).toHaveBeenCalledWith({
      expectedUri: 'save', expectedModifiedAt: 123, expectedSha256: 'original', dataBase64: 'ZGVm',
    });
    expect(result).toMatchObject({rebased: false, backupName: 'save.jg0.bak', warnings: []});
    expect(JSON.parse(storage.getItem('lastPokeCenterWrite')!).party).toEqual(['7:42']);
  });

  it('syncs a newer save first, keeps the planned party, and still pushes the calculator HP', async () => {
    const newer = snapshot([1, 2], 30, [{personality: 9, originalTrainerId: 7}, identity]);
    const {access, calculator, storage} = setup(snapshot([1]), newer);
    const result = await writebackParty(access, calculator, storage);
    expect(result.rebased).toBe(true);
    const imported = JSON.parse(calculator.importBox.mock.calls[0][0]).Imported;
    expect(imported.party).toEqual(['Bulbasaur (Leaf)']);
    expect(imported.customSets.Bulbasaur.Leaf.item).toBe('Oran Berry');
    expect(calculator.applyTrainer).toHaveBeenCalledWith(newer.progress);
    expect(calculator.getRequest).toHaveBeenLastCalledWith(newer.progress);
    expect(writePartyToSnapshot).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      selected: {id: 'Bulbasaur (Leaf)', hp: 12, status: 'Burned', identity},
    }));
  });

  it('syncs but does not write when a planned Pokemon is no longer owned', async () => {
    const {access, calculator, storage} = setup(snapshot([1]), snapshot([1, 2], 30, [{personality: 9, originalTrainerId: 7}]));
    await expect(writebackParty(access, calculator, storage)).rejects.toThrow('kept its party');
    expect(calculator.importBox).toHaveBeenCalled();
    expect(access.writeSelected).not.toHaveBeenCalled();
  });

  it('checks gauntlet restrictions against the newer save before writing', async () => {
    const {access, calculator, request, storage} = setup(snapshot([1]), snapshot([1, 2]));
    calculator.getRequest.mockImplementation(progress => progress ? {...request, pokecenterBlockedReason: 'Unfinished gauntlet.'} : request);
    await expect(writebackParty(access, calculator, storage)).rejects.toThrow('gauntlet');
    expect(writePartyToSnapshot).not.toHaveBeenCalled();
  });

  it('warns that fainted party Pokemon stay fainted', async () => {
    const fainted = snapshot([1], 0);
    const {access, calculator, storage} = setup(fainted, fainted);
    const result = await writebackParty(access, calculator, storage);
    expect(result.warnings).toEqual(['Fainted Pokemon stay fainted: Bulbasaur (Leaf).']);
  });

  it('does not report success for invalid transformations, failed writes or an incorrect fingerprint', async () => {
    const {access, calculator, storage} = setup();
    jest.mocked(writePartyToSnapshot).mockRejectedValueOnce(new Error('Not enough items'));
    await expect(writebackParty(access, calculator, storage)).rejects.toThrow('Not enough');
    expect(access.writeSelected).not.toHaveBeenCalled();
    access.writeSelected.mockRejectedValueOnce(new Error('Backup failed'));
    await expect(writebackParty(access, calculator, storage)).rejects.toThrow('Backup failed');
    access.writeSelected.mockResolvedValueOnce({...read, sha256: 'wrong', backupName: 'save.jg0.bak'});
    await expect(writebackParty(access, calculator, storage)).rejects.toThrow('could not be verified');
    expect(storage.getItem('lastPokeCenterWrite')).toBeNull();
  });
});
