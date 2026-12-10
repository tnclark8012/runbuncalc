import {checkLastPartyWrite, recordPartyWrite, syncSelectedSnapshot} from './sync';
import type {GameStateSnapshot} from '../../../src/exporter/run-and-bun/types';
import {decodeRunAndBunSnapshot} from '../../../src/exporter/run-and-bun/decoder';
import {snapshotToBoxExport} from '../../../src/exporter/run-and-bun/box-export';
import type {SaveAccessState, SaveRead, SaveTargetOptions} from '../storage/save-access.contracts';

jest.mock('../../../src/exporter/run-and-bun/decoder', () => ({
  decodeRunAndBunSnapshot: jest.fn(async () => ({source: {format: 'john-gba-v10'}})),
}));
jest.mock('../../../src/exporter/run-and-bun/box-export', () => ({
  snapshotToBoxExport: jest.fn(() => ({
    collection: {Imported: {
      customSets: {Bulbasaur: {Leaf: {moves: ['Tackle']}}},
      party: ['Bulbasaur (Leaf)'], gameStateSnapshot: {schemaVersion: 1},
    }},
    warnings: ['An egg was retained only in snapshot metadata.'],
  })),
}));

const ready: SaveAccessState = {
  source: 'file', access: 'ready', folderUri: null, selectedUri: 'content://test/save',
  selectedFile: {uri: 'content://test/save', name: 'save.jg0', size: 3, modifiedAt: 1},
};
const read: SaveRead = {
  document: ready.selectedFile!, bytes: 3, dataBase64: 'YWJj', sha256: 'hash', readAt: 'now',
};

function setup() {
  const access = {
    getState: jest.fn(async (_options?: SaveTargetOptions) => ready),
    readSelected: jest.fn(async (_options?: SaveTargetOptions & {includeData?: boolean}) => read),
  };
  const importer = jest.fn<void, [string]>();
  return {access, importer};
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
const storage = new MemoryStorage();

describe('manual snapshot sync', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reads only the snapshot selection, decodes without a ROM, and sends compatible JSON to Import box', async () => {
    const {access, importer} = setup();
    access.getState.mockImplementation(async options => {
      if (options?.target !== 'snapshot') throw new Error('No ROM connection exists.');
      return ready;
    });
    const result = await syncSelectedSnapshot(access, importer, null, storage);
    expect(access.getState.mock.calls).toEqual([[{target: 'snapshot'}]]);
    expect(access.readSelected.mock.calls).toEqual([
      [{target: 'snapshot', includeData: true}],
    ]);
    expect(decodeRunAndBunSnapshot).toHaveBeenCalledWith(
      new Uint8Array([97, 98, 99]), {stateFileName: 'save.jg0'},
    );
    const imported = JSON.parse(importer.mock.calls[0][0]);
    expect(imported.Imported.party).toEqual(['Bulbasaur (Leaf)']);
    expect(imported.Imported.gameStateSnapshot).toEqual({schemaVersion: 1});
    expect(result).toMatchObject({pokemon: 1, warnings: ['An egg was retained only in snapshot metadata.'], read});
  });

  it('rejects missing snapshot access without reading or importing', async () => {
    const {access, importer} = setup();
    access.getState.mockResolvedValue({...ready, access: 'permission-required'});
    await expect(syncSelectedSnapshot(access, importer, null, storage)).rejects.toThrow('App settings');
    expect(access.readSelected).not.toHaveBeenCalled();
    expect(importer).not.toHaveBeenCalled();
  });

  it.each([
    {...read, dataBase64: undefined},
    {...read, bytes: 4},
  ])('does not import an incomplete native read', async incomplete => {
    const {access, importer} = setup();
    access.readSelected.mockResolvedValueOnce(incomplete);
    await expect(syncSelectedSnapshot(access, importer, null, storage)).rejects.toThrow();
    expect(importer).not.toHaveBeenCalled();
  });

  it('preserves the current collection if the snapshot changes while being read', async () => {
    const {access, importer} = setup();
    access.readSelected.mockRejectedValueOnce(new Error('The save changed during the read.'));
    await expect(syncSelectedSnapshot(access, importer, null, storage)).rejects.toThrow('changed during the read');
    expect(importer).not.toHaveBeenCalled();
  });

  it('does not import when decoding or calculator conversion fails', async () => {
    const {access, importer} = setup();
    jest.mocked(decodeRunAndBunSnapshot).mockRejectedValueOnce(new Error('Invalid snapshot'));
    await expect(syncSelectedSnapshot(access, importer, null, storage)).rejects.toThrow('Invalid snapshot');
    expect(importer).not.toHaveBeenCalled();
    jest.mocked(snapshotToBoxExport).mockImplementationOnce(() => { throw new Error('Unsupported species'); });
    await expect(syncSelectedSnapshot(access, importer, null, storage)).rejects.toThrow('Unsupported species');
    expect(importer).not.toHaveBeenCalled();
  });

  it('propagates persistence failures instead of reporting a successful sync', async () => {
    const {access, importer} = setup();
    importer.mockImplementation(() => { throw new Error('Storage full'); });
    await expect(syncSelectedSnapshot(access, importer, null, storage)).rejects.toThrow('Storage full');
  });

  it('falls back to the save party with a warning when the planned party was not synced from a save', async () => {
    const {access, importer} = setup();
    const result = await syncSelectedSnapshot(access, importer, {snapshot: undefined, party: [{id: 'Bulbasaur (Leaf)', item: ''}]}, storage);
    expect(result.partyKept).toBe(false);
    expect(result.warnings).toContain('Using the save\'s party. The calculator party was not synced from a save.');
    expect(JSON.parse(importer.mock.calls[0][0]).Imported.party).toEqual(['Bulbasaur (Leaf)']);
  });
});

describe('last Poké Center write tracking', () => {
  const partyOf = (...personalities: number[]) => ({player: {party: personalities.map(personality =>
    ({identity: {personality, originalTrainerId: 7}}))}}) as unknown as GameStateSnapshot;

  it('stays quiet until the save changes, then warns once if the party differs from the write', () => {
    const memory = new MemoryStorage();
    recordPartyWrite('written', [{personality: 1, originalTrainerId: 7}, {personality: 2, originalTrainerId: 7}], memory);
    expect(checkLastPartyWrite({...read, sha256: 'written'}, partyOf(9), memory)).toBeNull();
    expect(checkLastPartyWrite({...read, sha256: 'newer'}, partyOf(2, 1), memory)).toContain('differs');
    expect(checkLastPartyWrite({...read, sha256: 'newer'}, partyOf(2, 1), memory)).toBeNull();
  });

  it('does not warn when the newer save still has the written party', () => {
    const memory = new MemoryStorage();
    recordPartyWrite('written', [{personality: 1, originalTrainerId: 7}], memory);
    expect(checkLastPartyWrite({...read, sha256: 'newer'}, partyOf(1), memory)).toBeNull();
  });
});
