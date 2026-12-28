import { JOHN_GBA_STATE_SIZE, SnapshotMemory } from './memory';
import { readRunAndBunProgress } from './progress';

function fixture() {
  const bytes = new Uint8Array(JOHN_GBA_STATE_SIZE);
  const view = new DataView(bytes.buffer);
  const saveBlock1 = 0x02010000;
  const saveBlock2 = 0x02009000;
  view.setUint32(0, 10, true);
  view.setUint32(0x1DF + 0x5D9C, saveBlock1, true);
  view.setUint32(0x1DF + 0x5DA0, saveBlock2, true);
  return {
    bytes,
    memory: new SnapshotMemory(bytes),
    setRivalBranch(starterChoice: number, playerGender: number) {
      view.setUint16(0x85DF + saveBlock1 - 0x02000000 + 0x1786, starterChoice, true);
      bytes[0x85DF + saveBlock2 - 0x02000000 + 8] = playerGender;
    },
    setFlag(flag: number) {
      bytes[0x85DF + saveBlock1 - 0x02000000 + 0x1614 + (flag >> 3)] |= 1 << (flag & 7);
    },
    setBattle(active: boolean, flags: number, trainerId: number) {
      bytes[0x1DF + 0x26F9] = active ? 2 : 0;
      view.setUint32(0x85DF + 0x23364, flags, true);
      view.setUint16(0x85DF + 0x381AE, trainerId, true);
    },
  };
}

describe('Run & Bun trainer progress', () => {
  it('reads packed trainer flags from the relocated SaveBlock1, excluding neighboring flag namespaces', () => {
    const input = fixture();
    for (const id of [0, 7, 8, 318, 863]) input.setFlag(0x500 + id);
    input.setFlag(0x4FF);
    input.setFlag(0x860);
    expect(readRunAndBunProgress(input.memory).defeatedTrainerIds).toEqual([0, 7, 8, 318, 863]);
  });

  it('ignores stale opponent and trainer-battle flags outside battle', () => {
    const input = fixture();
    input.setBattle(false, 0xC, 265);
    expect(readRunAndBunProgress(input.memory)).toMatchObject({
      battleActivity: 'outside-battle', battleTypeFlagsRaw: 0xC, opponentTrainerIdA: null,
    });
  });

  it('reads a current trainer only during a live trainer battle, not a wild encounter', () => {
    const input = fixture();
    input.setBattle(true, 0xC, 322);
    expect(readRunAndBunProgress(input.memory)).toMatchObject({
      battleActivity: 'in-battle', opponentTrainerIdA: 322,
    });
    input.setBattle(true, 4, 322);
    expect(readRunAndBunProgress(input.memory).opponentTrainerIdA).toBeNull();
  });

  it('reads the saved starter choice and player gender through relocated save blocks', () => {
    const input = fixture();
    input.setRivalBranch(2, 1);
    expect(readRunAndBunProgress(input.memory).rivalBranch).toEqual({ starterChoice: 2, playerGender: 1 });
    input.setRivalBranch(256, 1);
    expect(readRunAndBunProgress(input.memory).rivalBranch).toBeNull();
    input.setRivalBranch(0, 2);
    expect(readRunAndBunProgress(input.memory).rivalBranch).toBeNull();
  });

  it('bounds-checks the starter variable even when the defeated flags fit', () => {
    const input = fixture();
    new DataView(input.bytes.buffer).setUint32(0x1DF + 0x5D9C, 0x0203E880, true);
    expect(() => readRunAndBunProgress(input.memory)).toThrow('Invalid RAM range');
  });
});
