import type {RunAndBunProgress} from '../../exporter/run-and-bun/progress';
import {resolveNextRequiredCalculatorTrainer} from '../trainer-sets.metadata';
import {PokemonIndexToTrainerMap} from '../trainer-sets';

export interface TrainerSyncResult {
  selectedTrainer: string | null;
  reason: string | null;
}

export function applySnapshotTrainer(progress: RunAndBunProgress): TrainerSyncResult {
  const next = resolveNextRequiredCalculatorTrainer(progress);
  if (next.status === 'unknown') return {selectedTrainer: null, reason: next.reason};
  // The legacy selector clears the opposing party even when the trainer is unchanged.
  if (PokemonIndexToTrainerMap.get(nextTrainerId - 1)?.trim() === next.trainerName) {
    return {selectedTrainer: next.trainerName, reason: null};
  }
  let firstPokemonIndex = Infinity;
  for (const [index, name] of PokemonIndexToTrainerMap) {
    if (name.trim() === next.trainerName) firstPokemonIndex = Math.min(firstPokemonIndex, index);
  }
  if (!Number.isFinite(firstPokemonIndex)) throw new Error(`No calculator party found for ${next.trainerName}.`);
  selectTrainer(firstPokemonIndex);
  if (PokemonIndexToTrainerMap.get(nextTrainerId - 1)?.trim() !== next.trainerName) {
    throw new Error(`Could not select the next trainer, ${next.trainerName}.`);
  }
  return {selectedTrainer: next.trainerName, reason: null};
}
