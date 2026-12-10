import {getActiveCollection} from '../core/storage';
import type {CalculatorPartyRequest} from '../../exporter/run-and-bun/party-writer';
import {getSnapshotHealingAvailability, getTrainerHealingAvailability} from '../trainer-sets.metadata';
import {getTrainerNameByPokemonIndex} from '../trainer-sets';
import type {RunAndBunProgress} from '../../exporter/run-and-bun/progress';

/** Without progress, only the planned party is captured and no Poké Center restriction is evaluated. */
export function getPartyWriteRequest(progress?: RunAndBunProgress): CalculatorPartyRequest {
  const collection = getActiveCollection();
  let pokecenterBlockedReason: string | null = null;
  if (progress) {
    const healing = getTrainerHealingAvailability(getTrainerNameByPokemonIndex(nextTrainerId - 1));
    const snapshotHealing = getSnapshotHealingAvailability(progress);
    pokecenterBlockedReason = snapshotHealing.pokecenter === 'unavailable' ? snapshotHealing.reason
      : healing.pokecenter === 'unavailable' ? healing.reason : null;
  }
  const party = Array.from(document.querySelectorAll<HTMLElement>('#team-poke-list .left-side'), element => {
    const id = element.dataset.id;
    const match = id && /^(.+?) \((.+)\)$/.exec(id);
    if (!id || !match) throw new Error('Cannot identify a party Pokemon.');
    const set = collection.customSets[match[1]]?.[match[2]];
    if (!set) throw new Error(`Missing calculator set: ${id}.`);
    return {id, item: set.item ?? ''};
  });
  const selectedId = $('.player').val();
  const selected = party.find(entry => entry.id === selectedId);
  if (selected) {
    const item = $('#p1 .item').val();
    const hp = $('#p1 .current-hp').val();
    const status = $('#p1 .status').val();
    if (typeof item !== 'string' || typeof hp !== 'string' || !hp.trim() || typeof status !== 'string') {
      throw new Error('The selected player Pokemon controls are unavailable.');
    }
    selected.item = item;
    return {snapshot: collection.gameStateSnapshot, party, selected: {id: selected.id, hp: Number(hp), status}, pokecenterBlockedReason};
  }
  return {snapshot: collection.gameStateSnapshot, party, selected: null, pokecenterBlockedReason};
}
