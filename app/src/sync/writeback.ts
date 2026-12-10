import {writePartyToSnapshot, type CalculatorPartyRequest} from '../../../src/exporter/run-and-bun/party-writer';
import type {SaveAccessPlugin, SaveAccessState} from '../storage/save-access.contracts';
import {bytesFromRead, type syncSelectedSnapshot} from './sync';

export type SyncBaseline = Awaited<ReturnType<typeof syncSelectedSnapshot>>['baseline'];

export function writebackDisabledReason(state: SaveAccessState, baseline: SyncBaseline | null): string | null {
  if (!baseline) return 'Sync the snapshot into the calculator first.';
  if (state.access !== 'ready' || !state.selectedFile) return 'Reconnect the snapshot in App settings.';
  if (state.selectedFile.uri !== baseline.read.document.uri) return 'The snapshot connection changed. Sync again.';
  if (state.selectedFile.modifiedAt === null || state.selectedFile.modifiedAt <= 0
      || baseline.read.document.modifiedAt !== state.selectedFile.modifiedAt
      || baseline.read.document.size !== state.selectedFile.size) return 'The snapshot changed or its timestamp is unavailable. Sync again.';
  if (baseline.snapshot.battleMemory.activity !== 'outside-battle') return 'Cannot update the party during battle.';
  if (!state.canWrite) return 'Reconnect the snapshot folder with write access in App settings (requires an updated APK).';
  return null;
}

export async function writebackParty(
  access: Pick<SaveAccessPlugin, 'getState' | 'readSelected' | 'writeSelected'>,
  baseline: SyncBaseline,
  request: CalculatorPartyRequest,
): Promise<{baseline: SyncBaseline; backupName: string}> {
  const reason = writebackDisabledReason(await access.getState({target: 'snapshot'}), baseline);
  if (reason) throw new Error(reason);
  if (request.pokecenterBlockedReason) throw new Error(request.pokecenterBlockedReason);
  if (JSON.stringify(request.snapshot) !== baseline.collectionSnapshot) throw new Error('The calculator collection changed. Sync again.');
  const current = await access.readSelected({target: 'snapshot', includeData: true});
  const modifiedAt = current.document.modifiedAt;
  if (modifiedAt === null || modifiedAt <= 0
      || current.document.uri !== baseline.read.document.uri || modifiedAt !== baseline.read.document.modifiedAt
      || current.sha256 !== baseline.read.sha256) throw new Error('The snapshot changed since the last sync. Sync again.');
  const resolve = (id: string) => {
    const identity = baseline.identities[id];
    if (!identity) throw new Error(`Cannot match ${id} to the synced snapshot. Sync again.`);
    return identity;
  };
  const replacement = await writePartyToSnapshot(bytesFromRead(current), {
    party: request.party.map(entry => ({identity: resolve(entry.id), item: entry.item})),
    selected: request.selected ? {...request.selected, identity: resolve(request.selected.id)} : null,
  });
  let binary = '';
  for (const byte of replacement) binary += String.fromCharCode(byte);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(replacement))),
    byte => byte.toString(16).padStart(2, '0')).join('');
  const read = await access.writeSelected({
    expectedUri: current.document.uri,
    expectedModifiedAt: modifiedAt,
    expectedSha256: current.sha256,
    dataBase64: btoa(binary),
  });
  if (read.sha256 !== hash || read.bytes !== replacement.length || read.document.uri !== current.document.uri) {
    throw new Error('The written snapshot could not be verified. Check its .bak backup before retrying.');
  }
  return {baseline: {...baseline, read}, backupName: read.backupName};
}
