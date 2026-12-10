import { SnapshotMemory } from './memory';

export interface RunAndBunProgress {
  defeatedTrainerIds: number[];
  battleActivity: 'in-battle' | 'outside-battle';
  battleTypeFlagsRaw: number;
  opponentTrainerIdA: number | null;
}

/** Reference-ROM traces and supported-layout boundaries: docs/research/trainer-progress.md. */
export function readRunAndBunProgress(memory: SnapshotMemory): RunAndBunProgress {
  const flagOffset = 0x1614;
  const trainerFlagStart = 0x500;
  const trainerCount = 864;
  const saveBlock1 = memory.pointer(0x03005D9C, flagOffset + (trainerFlagStart + trainerCount) / 8);
  const defeatedTrainerIds: number[] = [];
  for (let trainerId = 0; trainerId < trainerCount; trainerId++) {
    const flag = trainerFlagStart + trainerId;
    if (memory.u8(saveBlock1 + flagOffset + (flag >> 3)) & (1 << (flag & 7))) {
      defeatedTrainerIds.push(trainerId);
    }
  }
  const inBattle = (memory.u8(0x030026F9) & 2) !== 0;
  const battleTypeFlagsRaw = memory.u32(0x02023364);
  return {
    defeatedTrainerIds,
    battleActivity: inBattle ? 'in-battle' : 'outside-battle',
    battleTypeFlagsRaw,
    opponentTrainerIdA: inBattle && (battleTypeFlagsRaw & 8) !== 0 ? memory.u16(0x020381AE) : null,
  };
}
