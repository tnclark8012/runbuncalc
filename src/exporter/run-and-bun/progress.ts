import { SnapshotMemory } from './memory';

export interface RunAndBunProgress {
  defeatedTrainerIds: number[];
  rivalBranch: { starterChoice: 0 | 1 | 2; playerGender: 0 | 1 } | null;
  battleActivity: 'in-battle' | 'outside-battle';
  battleTypeFlagsRaw: number;
  opponentTrainerIdA: number | null;
}

/** Reference-ROM traces and supported-layout boundaries: docs/research/trainer-progress.md. */
export function readRunAndBunProgress(memory: SnapshotMemory): RunAndBunProgress {
  const flagOffset = 0x1614;
  const trainerFlagStart = 0x500;
  const trainerCount = 864;
  const starterChoiceOffset = 0x1740 + 2 * (0x4023 - 0x4000);
  const saveBlock1 = memory.pointer(0x03005D9C, starterChoiceOffset + 2);
  const starterChoice = memory.u16(saveBlock1 + starterChoiceOffset);
  const playerGender = memory.u8(memory.pointer(0x03005DA0, 9) + 8);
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
    rivalBranch: (starterChoice === 0 || starterChoice === 1 || starterChoice === 2) &&
      (playerGender === 0 || playerGender === 1) ? { starterChoice, playerGender } : null,
    battleActivity: inBattle ? 'in-battle' : 'outside-battle',
    battleTypeFlagsRaw,
    opponentTrainerIdA: inBattle && (battleTypeFlagsRaw & 8) !== 0 ? memory.u16(0x020381AE) : null,
  };
}
