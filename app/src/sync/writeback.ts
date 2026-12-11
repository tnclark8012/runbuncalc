import {isFainted, writePartyToSnapshot, type CalculatorPartyRequest} from '../../../src/exporter/run-and-bun/party-writer';
import type {RunAndBunProgress} from '../../../src/exporter/run-and-bun/progress';
import type {GameStateSnapshot} from '../../../src/exporter/run-and-bun/types';
import type {SaveAccessPlugin, SaveAccessState, SaveRead} from '../storage/save-access.contracts';
import {resolvePlannedParty} from './party-rebase';
import {bytesFromRead, decodeRead, importSnapshot, recordPartyWrite} from './sync';

export interface PokeCenterCalculator {
  importBox(json: string): void;
  /** Captures the planned party; with progress, also evaluates Poké Center restrictions for the selected trainer. */
  getRequest(progress?: RunAndBunProgress): CalculatorPartyRequest;
  applyTrainer(progress: RunAndBunProgress): void;
}

export function writebackDisabledReason(state: SaveAccessState): string | null {
  if (state.access !== 'ready' || !state.selectedFile) return 'Reconnect the snapshot in App settings.';
  if (!state.canWrite) return 'Reconnect the snapshot folder with write access in App settings (requires an updated APK).';
  return null;
}

/** True when the file still matches the last read, so restrictions shown from the calculator's snapshot are current. */
export function isSameRevision(state: SaveAccessState, last: SaveRead | null): boolean {
  const file = state.selectedFile;
  return !!last && !!file && file.uri === last.document.uri && file.modifiedAt !== null
    && file.modifiedAt === last.document.modifiedAt && file.size === last.document.size;
}

/**
 * Syncs a newer save first (keeping the planned party), then writes the planned party and fully heals it.
 * The selected Pokemon keeps the calculator's HP and status. Fainted party Pokemon are never revived.
 */
export async function writebackParty(
  access: Pick<SaveAccessPlugin, 'getState' | 'readSelected' | 'writeSelected'>,
  calculator: PokeCenterCalculator,
  storage: Storage = localStorage,
): Promise<{read: SaveRead & {backupName: string}; snapshot: GameStateSnapshot; backupName: string; rebased: boolean; warnings: string[]}> {
  const reason = writebackDisabledReason(await access.getState({target: 'snapshot'}));
  if (reason) throw new Error(reason);
  const planned = calculator.getRequest();
  const members = resolvePlannedParty(planned);
  const current = await access.readSelected({target: 'snapshot', includeData: true});
  const modifiedAt = current.document.modifiedAt;
  if (modifiedAt === null || modifiedAt <= 0) throw new Error('The snapshot timestamp is unavailable.');
  const snapshot = await decodeRead(current);
  const warnings: string[] = [];
  const rebased = JSON.stringify(snapshot) !== JSON.stringify(planned.snapshot);
  if (rebased) {
    const synced = importSnapshot(current, snapshot, calculator.importBox, members, storage);
    warnings.push(...synced.warnings);
    calculator.applyTrainer(snapshot.progress);
    if (!synced.partyKept) {
      throw new Error(`Synced the newer save, but kept its party instead of your plan. Review the party and try again. ${warnings.join(' ')}`);
    }
  }
  const blocked = calculator.getRequest(snapshot.progress).pokecenterBlockedReason;
  if (blocked) throw new Error(blocked);
  const owned = [...snapshot.player.party, ...snapshot.player.boxes.flatMap(box => box.pokemon)];
  const selected = planned.selected ? members.find(member => member.id === planned.selected!.id) : undefined;
  const fainted = members.filter(member => owned.some(mon => isFainted(mon)
    && mon.identity.personality === member.identity.personality
    && mon.identity.originalTrainerId === member.identity.originalTrainerId));
  if (fainted.length) warnings.push(`Fainted Pokemon stay fainted: ${fainted.map(member => member.id).join(', ')}.`);
  const replacement = await writePartyToSnapshot(bytesFromRead(current), {
    party: members.map(member => ({identity: member.identity, item: member.item})),
    selected: planned.selected && selected ? {...planned.selected, identity: selected.identity} : null,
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
  recordPartyWrite(read.sha256, members.map(member => member.identity), storage);
  return {read, snapshot, backupName: read.backupName, rebased, warnings};
}
