import {snapshotToBoxExport, type SnapshotBoxExport} from '../../../src/exporter/run-and-bun/box-export';
import type {GameStateSnapshot, SnapshotPokemon} from '../../../src/exporter/run-and-bun/types';

type Identity = SnapshotPokemon['identity'];

export interface PlannedParty {
  /** The decoded snapshot the calculator's collection was imported from. */
  snapshot: unknown;
  party: {id: string; item: string}[];
}

export interface ResolvedPlannedMember {id: string; item: string; identity: Identity}

const sameIdentity = (a: Identity, b: Identity) =>
  a.personality === b.personality && a.originalTrainerId === b.originalTrainerId;

function speciesOf(id: string): string {
  return /^(.+?) \(.+\)$/.exec(id)?.[1] ?? id;
}

/** Resolves planned calculator IDs to Pokemon identities using the snapshot the collection came from. */
export function resolvePlannedParty(planned: PlannedParty): ResolvedPlannedMember[] {
  const snapshot = planned.snapshot as GameStateSnapshot | undefined;
  if (!snapshot || typeof snapshot !== 'object' || !snapshot.player) {
    throw new Error('The calculator party was not synced from a save.');
  }
  const {identities} = snapshotToBoxExport(snapshot);
  return planned.party.map(entry => {
    const identity = identities[entry.id];
    if (!identity) throw new Error(`Cannot match ${entry.id} to the synced save.`);
    return {...entry, identity};
  });
}

/**
 * Keeps the planned party (membership, order and held items) in a freshly exported save collection,
 * so long as every member is still owned and available as a calculator set. Otherwise the save's own party is left in place.
 */
export function rebasePlannedParty(
  members: ResolvedPlannedMember[], snapshot: GameStateSnapshot, exported: SnapshotBoxExport,
): {kept: true} | {kept: false; reason: string} {
  const collection = Object.values(exported.collection)[0];
  const owned = [...snapshot.player.party, ...snapshot.player.boxes.flatMap(box => box.pokemon)];
  const missing = members.filter(member =>
    !owned.some(mon => !mon.isEgg && !mon.isBadEgg && sameIdentity(mon.identity, member.identity)));
  if (missing.length) {
    return {kept: false, reason: `No longer in your possession: ${missing.map(member => member.id).join(', ')}.`};
  }
  const unavailable = members.filter(member =>
    !Object.values(exported.identities).some(identity => sameIdentity(identity, member.identity)));
  if (unavailable.length) {
    return {kept: false, reason: `Excluded from calculator sets: ${unavailable.map(member => member.id).join(', ')}.`};
  }
  const party = members.map(member => {
    const candidates = Object.entries(exported.identities).filter(([, identity]) => sameIdentity(identity, member.identity));
    const id = (candidates.find(([candidate]) => speciesOf(candidate) === speciesOf(member.id))
      ?? candidates.find(([candidate]) => !/-Mega/.test(speciesOf(candidate)))
      ?? candidates[0])[0];
    const setName = /^.+? \((.+)\)$/.exec(id)![1];
    collection.customSets[speciesOf(id)][setName].item = member.item;
    return id;
  });
  collection.party = party;
  return {kept: true};
}
