import {decodeRunAndBunSnapshot} from '../../../src/exporter/run-and-bun/decoder';
import {snapshotToBoxExport} from '../../../src/exporter/run-and-bun/box-export';
import type {GameStateSnapshot, SnapshotPokemon} from '../../../src/exporter/run-and-bun/types';
import type {SaveAccessPlugin, SaveRead} from '../storage/save-access.contracts';
import {rebasePlannedParty, resolvePlannedParty, type PlannedParty, type ResolvedPlannedMember} from './party-rebase';

const LAST_WRITE_KEY = 'lastPokeCenterWrite';

export function bytesFromRead(read: SaveRead): Uint8Array {
  if (typeof read.dataBase64 !== 'string') throw new Error('The native file read returned no data. Update the app and retry.');
  const binary = atob(read.dataBase64);
  if (binary.length !== read.bytes) throw new Error('The native file read was incomplete. Retry sync.');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function decodeRead(read: SaveRead): Promise<GameStateSnapshot> {
  return decodeRunAndBunSnapshot(bytesFromRead(read), {stateFileName: read.document.name});
}

const identityKey = (identity: SnapshotPokemon['identity']) => `${identity.originalTrainerId}:${identity.personality}`;

export function recordPartyWrite(sha256: string, party: SnapshotPokemon['identity'][], storage: Storage = localStorage): void {
  storage.setItem(LAST_WRITE_KEY, JSON.stringify({sha256, party: party.map(identityKey)}));
}

/** Warns once when a newer save's party differs from the last Poké Center write, e.g. the emulator saved before reloading it. */
export function checkLastPartyWrite(read: SaveRead, snapshot: GameStateSnapshot, storage: Storage = localStorage): string | null {
  let last: {sha256?: unknown; party?: unknown};
  try {
    last = JSON.parse(storage.getItem(LAST_WRITE_KEY) ?? 'null') ?? {};
  } catch {
    last = {};
  }
  if (typeof last.sha256 !== 'string' || !Array.isArray(last.party)) return null;
  if (last.sha256 === read.sha256) return null;
  storage.removeItem(LAST_WRITE_KEY);
  const current = snapshot.player.party.map(mon => identityKey(mon.identity));
  return current.join() === last.party.join() ? null
    : 'The save\'s party differs from the last Poké Center write. Did the emulator save before loading the updated snapshot?';
}

/** Imports a decoded save, keeping the planned party when every member is still owned. */
export function importSnapshot(
  read: SaveRead, snapshot: GameStateSnapshot, importBox: (json: string) => void,
  members: ResolvedPlannedMember[] | null, storage: Storage = localStorage,
) {
  const exported = snapshotToBoxExport(snapshot);
  const warnings = [...exported.warnings];
  let partyKept = false;
  if (members?.length) {
    const result = rebasePlannedParty(members, snapshot, exported);
    partyKept = result.kept;
    if (!result.kept) warnings.push(`Using the save's party. ${result.reason}`);
  }
  const lastWrite = checkLastPartyWrite(read, snapshot, storage);
  if (lastWrite) warnings.push(lastWrite);
  importBox(JSON.stringify(exported.collection));
  const pokemon = Object.values(exported.collection).reduce((total, collection) =>
    total + Object.values(collection.customSets).reduce((count, sets) => count + Object.keys(sets).length, 0), 0);
  return {pokemon, warnings, partyKept, identities: exported.identities};
}

/** Reads, decodes and imports the selected snapshot. Pass the planned party to keep it, or null to replace it. */
export async function syncSelectedSnapshot(
  access: Pick<SaveAccessPlugin, 'getState' | 'readSelected'>,
  importBox: (json: string) => void,
  planned: PlannedParty | null,
  storage: Storage = localStorage,
) {
  const state = await access.getState({target: 'snapshot'});
  if (state.access !== 'ready' || !state.selectedFile) {
    throw new Error('The snapshot is unavailable. Select or reconnect it in App settings.');
  }
  const read = await access.readSelected({target: 'snapshot', includeData: true});
  const snapshot = await decodeRead(read);
  let members: ResolvedPlannedMember[] | null = null;
  const warnings: string[] = [];
  if (planned?.party.length) {
    try {
      members = resolvePlannedParty(planned);
    } catch (error) {
      warnings.push(`Using the save's party. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const result = importSnapshot(read, snapshot, importBox, members, storage);
  return {...result, warnings: [...warnings, ...result.warnings], read, snapshot};
}
