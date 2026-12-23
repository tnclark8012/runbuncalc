import {applySnapshotTrainer} from './snapshot-trainer';
import {resolveNextRequiredCalculatorTrainer} from '../trainer-sets.metadata';
import type {RunAndBunProgress} from '../../exporter/run-and-bun/progress';

jest.mock('../trainer-sets.metadata', () => ({resolveNextRequiredCalculatorTrainer: jest.fn()}));
jest.mock('../trainer-sets', () => ({
  PokemonIndexToTrainerMap: new Map([[29, 'Youngster Joey'], [115, 'Lass Janice '], [113, 'Lass Janice']]),
}));

const progress: RunAndBunProgress = {
  defeatedTrainerIds: [], rivalBranch: null, battleActivity: 'outside-battle', battleTypeFlagsRaw: 0, opponentTrainerIdA: null,
};

describe('snapshot trainer selection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    globalThis.selectTrainer = jest.fn(() => { globalThis.nextTrainerId = 116; });
    globalThis.nextTrainerId = 30;
  });

  it('selects and verifies a resolved trainer without relying on stale opponent RAM', () => {
    jest.mocked(resolveNextRequiredCalculatorTrainer).mockReturnValue({
      status: 'resolved', trainerName: 'Lass Janice', trainerIndex: 33, gameTrainerId: 605, basis: 'documented-main-route-order',
    });
    expect(applySnapshotTrainer(progress)).toEqual({selectedTrainer: 'Lass Janice', reason: null});
    expect(selectTrainer).toHaveBeenCalledWith(113);
  });

  it('leaves the selected trainer unchanged outside the verified mapping', () => {
    jest.mocked(resolveNextRequiredCalculatorTrainer).mockReturnValue({status: 'unknown', reason: 'Unsupported progression.'});
    expect(applySnapshotTrainer(progress)).toEqual({selectedTrainer: null, reason: 'Unsupported progression.'});
    expect(selectTrainer).not.toHaveBeenCalled();
  });

  it('reports a failed page selection rather than claiming the trainer changed', () => {
    jest.mocked(resolveNextRequiredCalculatorTrainer).mockReturnValue({
      status: 'resolved', trainerName: 'Lass Janice', trainerIndex: 33, gameTrainerId: 605, basis: 'documented-main-route-order',
    });
    globalThis.selectTrainer = jest.fn();
    expect(() => applySnapshotTrainer(progress)).toThrow('Could not select');
  });

  it('does not clear the opposing party when the resolved trainer is already selected', () => {
    globalThis.nextTrainerId = 116;
    jest.mocked(resolveNextRequiredCalculatorTrainer).mockReturnValue({
      status: 'resolved', trainerName: 'Lass Janice', trainerIndex: 33, gameTrainerId: 605, basis: 'documented-main-route-order',
    });
    expect(applySnapshotTrainer(progress)).toEqual({selectedTrainer: 'Lass Janice', reason: null});
    expect(selectTrainer).not.toHaveBeenCalled();
  });
});
