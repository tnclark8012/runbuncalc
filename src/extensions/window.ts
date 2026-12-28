import { getTrainerMetadata } from "./trainer-sets.metadata";
import type { TrainerNames } from "./trainer-sets.data";
import type { FieldState } from "./ux/store/fieldSlice";
export * from './ux/update-color-codes';
export { importBoxJson, refreshPlayerItemOptions } from './ux/party';
export { getPartyWriteRequest } from './ux/party-write-request';
export { applySnapshotTrainer } from './ux/snapshot-trainer';
export const PerformCalculationsEventName = 'performCalculations';

export function performCalculations() {
  const event = new Event(PerformCalculationsEventName);
  document.dispatchEvent(event);
}
export function getTrainerFieldState(trainerName: string): Partial<FieldState> | undefined {
  return getTrainerMetadata(trainerName as TrainerNames)?.fieldState;
}
