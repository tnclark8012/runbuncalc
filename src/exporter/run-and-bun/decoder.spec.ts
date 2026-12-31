import { gzipSync } from 'zlib';
import { parseSetCollectionJson } from '../../extensions/core/collection-import';
import { getActiveCollection, saveActiveCollectionName, saveSetCollection } from '../../extensions/core/storage';
import { snapshotToBoxExport } from './box-export';
import { decodeRunAndBunMemory, decodeRunAndBunSnapshot } from './decoder';
import { decompressJohnGbaState, JOHN_GBA_STATE_SIZE, SnapshotMemory } from './memory';
import { readPokemon } from './pokemon';
import { RunAndBunData } from './game-data';
import { REFERENCE_ROM_SHA256 } from './tables';
import {writePartyToMemory, writePartyToSnapshot} from './party-writer';
import type {PartyWriteRequest} from './party-writer';
import {POKECENTER_NICKNAME_OVERRIDE} from './pokecenter-nicknames';
import {ITEMS} from './data';
import {snapshotOwnedItems} from './owned-items';
import {getAllAvailableItems, getPlayerAccessibleItems} from '../../extensions/ux/items';

const SB1 = 0x02025000;
const SB2 = 0x02024000;
const STORAGE = 0x02029000;
const PARTY = 0x02023A98;
const BOX = STORAGE + 4 + (2 * 30 + 4) * 80;
const QUANTITY_KEY = 0xA55A;
const POCKETS = [[0x4E8, 130], [0xA08, 33], [0xA8C, 128], [0x810, 60], [0x900, 66], [0x7A4, 27], [0x6F0, 45], [0xC8C, 50]];

function gbaText(text: string): Uint8Array {
  return Uint8Array.from([...text].map(char => {
    if (char === ' ') return 0;
    if (char >= 'A' && char <= 'Z') return char.charCodeAt(0) - 65 + 0xBB;
    if (char >= 'a' && char <= 'z') return char.charCodeAt(0) - 97 + 0xD5;
    throw new Error(`Unsupported fixture character ${char}.`);
  }).concat(0xFF));
}

function permutations(values: number[]): number[][] {
  return values.length === 0 ? [[]] : values.flatMap(value =>
    permutations(values.filter(other => other !== value)).map(tail => [value, ...tail]));
}
const PHYSICAL_ORDERS = permutations([0, 1, 2, 3]);

function fixture() {
  const bytes = new Uint8Array(JOHN_GBA_STATE_SIZE);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 10, true);
  const offset = (address: number) => address >= 0x03000000 ? 0x1DF + address - 0x03000000 : 0x85DF + address - 0x02000000;
  const u8 = (address: number, value: number) => view.setUint8(offset(address), value);
  const u16 = (address: number, value: number) => view.setUint16(offset(address), value, true);
  const u32 = (address: number, value: number) => view.setUint32(offset(address), value, true);
  u32(0x03005D9C, SB1);
  u32(0x03005DA0, SB2);
  u32(0x03005DA4, STORAGE);
  u32(SB2 + 0xA4, 0x12340000 | QUANTITY_KEY);
  for (const [index, [start, capacity]] of POCKETS.entries()) {
    u32(0x020393E0 + index * 8, SB1 + start);
    u8(0x020393E0 + index * 8 + 4, capacity);
    for (let slot = 0; slot < capacity; slot++) u16(SB1 + start + slot * 4 + 2, QUANTITY_KEY);
  }
  u16(SB1 + 0x7A4, 1);
  u16(SB1 + 0x7A4 + 2, 2 ^ QUANTITY_KEY);
  bytes.set(gbaText('Fainted'), offset(STORAGE + 0x8344 + 2 * 9));
  u8(STORAGE + 0x83C2 + 2, 7);

  const writePokemon = (address: number, personality = 0, party = true, pp = 12, ppBonuses = 0, moves = [1], item = 1) => {
    const size = party ? 100 : 80;
    bytes.fill(0, offset(address), offset(address) + size);
    u32(address, personality);
    u32(address + 4, 0x12345678);
    bytes.set(gbaText('Test'), offset(address + 8));
    u8(address + 18, 2);
    u8(address + 19, 2);
    bytes.set(gbaText('Trainer'), offset(address + 20));
    const logical = new Uint8Array(48);
    const data = new DataView(logical.buffer);
    data.setUint16(0, 1, true);
    data.setUint16(2, item, true);
    data.setUint32(4, 117360, true);
    data.setUint8(8, ppBonuses);
    data.setUint8(9, 70);
    data.setUint8(10, 26);
    moves.forEach((move, slot) => {
      data.setUint16(12 + slot * 2, move, true);
      data.setUint8(20 + slot, move ? pp : 0);
    });
    logical.set([4, 8, 12, 16, 20, 24], 24);
    logical[37] = 16;
    data.setUint32(40, ((1 << 1) | (2 << 6) | (3 << 11) | (4 << 16) | (5 << 21) | (6 << 26)) >>> 0, true);
    const shuffled = new Uint8Array(48);
    PHYSICAL_ORDERS[personality % 24].forEach((logicalIndex, physicalIndex) =>
      shuffled.set(logical.subarray(logicalIndex * 12, logicalIndex * 12 + 12), physicalIndex * 12));
    const encrypted = new DataView(shuffled.buffer);
    let checksum = 0;
    for (let i = 0; i < 48; i += 2) checksum = (checksum + encrypted.getUint16(i, true)) & 0xFFFF;
    u16(address + 28, checksum);
    for (let i = 0; i < 48; i += 4) u32(address + 32 + i, encrypted.getUint32(i, true) ^ personality ^ 0x12345678);
    if (party) {
      u8(address + 84, 50);
      u32(address + 80, 8);
      u16(address + 86, 90);
      [120, 80, 70, 60, 50, 40].forEach((stat, index) => u16(address + 88 + index * 2, stat));
    }
  };
  u8(0x02023A95, 1);
  u8(SB1 + 0x234, 6);
  writePokemon(PARTY);
  writePokemon(BOX, 23, false, 1);
  writePokemon(0x02023CF0, 7, true, 56);
  u8(0x020233E4, 2);
  for (let battler = 0; battler < 2; battler++) {
    const address = 0x020233FC + battler * 92;
    u16(address, 1);
    u16(address + 32, 22);
    u16(address + 48, 1);
    u16(0x020235CC + battler * 2, 0xFFFF);
  }
  u16(0x02023668 + 6, 1);
  u8(0x02023668 + 8, 2);
  u8(0x02023668 + 16, 0);
  u8(0x02023668 + 17, 0xA3);
  u8(0x02023668 + 25, 0);
  u32(0x02023A18, 0x02038000);
  u32(0x02038014, 0x02038100);
  u16(0x02038104, 400);
  return { bytes, view, offset, u8, u16, u32, writePokemon };
}

describe('Run & Bun John GBA decoder', () => {
  it('uses the live party, preserves box locations, and counts bag plus owned held items only once', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    const player = snapshot.player;
    expect(player.party).toHaveLength(1);
    expect(player.party[0].metLocation).toBe(16);
    expect(player.boxes[2].pokemon[0].metLocation).toBe(16);
    expect(player.party[0].condition).toMatchObject({ hp: 90, majorStatusRaw: 8, source: 'party-memory' });
    expect(player.party[0].ivs).toEqual({ hp: 1, attack: 2, defense: 3, speed: 4, specialAttack: 5, specialDefense: 6 });
    expect(player.boxes[2]).toMatchObject({ name: 'Fainted', wallpaperId: 7 });
    expect(player.boxes[2].pokemon[0]).toMatchObject({
      location: { kind: 'box', box: 2, slot: 4 }, level: 50, nature: { name: 'Careful' },
      condition: { source: 'box-withdrawal-derivation', hp: 106, majorStatusRaw: 0 },
    });
    expect(player.boxes[2].pokemon[0].moves[0]).toMatchObject({ pp: 1, maxPp: 35 });
    expect(player.boxes[2].pokemon[0].condition.stats).toEqual({
      hp: 106, attack: 56, defense: 57, speed: 54, specialAttack: 67, specialDefense: 83,
    });
    expect(player.bag[5].items[0]).toMatchObject({ slot: 0, quantity: 2 });
    expect(player.itemTotals).toEqual([{ item: { id: 1, name: 'Poke Ball' }, inBag: 2, held: 2, total: 4 }]);
    expect(snapshot.coverage.progress).toBe('trainer-defeat-flags-and-rival-branch');
  });

  it('decodes all 24 record permutations and rejects corrupted Pokemon checksums', () => {
    const f = fixture();
    for (let personality = 0; personality < 24; personality++) {
      f.writePokemon(BOX, personality, false);
      const mon = readPokemon(new SnapshotMemory(f.bytes), new RunAndBunData(), BOX, { kind: 'box', box: 2, slot: 4 })!;
      expect(mon.nature.id).toBe(personality % 25);
      expect(mon.ivs.specialDefense).toBe(6);
      expect(mon.species.name).toBe('Bulbasaur');
    }
    f.u8(BOX + 32, f.bytes[f.offset(BOX + 32)] ^ 1);
    expect(() => decodeRunAndBunMemory(f.bytes)).toThrow('checksum');
  });

  it('preserves confirmed restrictions, move sentinels, 16-bit AI scores and uncertain opponent PP', () => {
    const f = fixture();
    const battle = decodeRunAndBunMemory(f.bytes).battleMemory;
    expect(battle).toMatchObject({ activity: 'outside-battle', phase: 'unknown', ai: { moveScores: [400, 0, 0, 0] } });
    expect(battle.battlers[0]).toMatchObject({
      side: 'player', lastUsedMoveRaw: 0xFFFF, lastUsedMove: null,
      restrictions: { encoreTurns: 3, encoreTimerByteRaw: 0xA3, protectUseCount: 2, firstTurnOutRaw: 0 },
    });
    expect(battle.opponentParty[0].moves[0]).toMatchObject({ pp: 56, maxPp: null });
  });
    describe('snapshot party write-back', () => {
      const nicknameOverrideEnabled = POKECENTER_NICKNAME_OVERRIDE.enabled;
      afterEach(() => {
        POKECENTER_NICKNAME_OVERRIDE.enabled = nicknameOverrideEnabled;
      });

      function request(bytes: Uint8Array): PartyWriteRequest {
        const snapshot = decodeRunAndBunMemory(bytes);
        return {
          party: snapshot.player.party.map(mon => ({identity: mon.identity, item: mon.heldItem?.name ?? ''})),
          selected: null,
        };
      }

      it.each([1, 3, 6])('temporarily renames a party of %i in requested slot order without renaming boxed Pokemon', count => {
        POKECENTER_NICKNAME_OVERRIDE.enabled = true;
        const f = fixture();
        for (let slot = 0; slot < 6; slot++) {
          f.writePokemon(PARTY + slot * 100, slot);
          f.bytes.set(gbaText('ABCDEFGHIJ').subarray(0, 10), f.offset(PARTY + slot * 100 + 8));
        }
        f.u8(0x02023A95, 6);
        const before = decodeRunAndBunMemory(f.bytes);
        const originals = [...before.player.party, before.player.boxes[2].pokemon[0]];
        const order = [originals[5], originals[6], originals[0], originals[4], originals[2], originals[1]].slice(0, count);
        const written = writePartyToMemory(f.bytes, {
          party: order.map(mon => ({identity: mon.identity, item: mon.heldItem!.name})), selected: null,
        });
        const after = decodeRunAndBunMemory(written);
        const names = ['Baby', '2', 'Coming', 'June', '2027', '!'].slice(0, count);
        expect(after.player.party.map(mon => mon.nickname)).toEqual(names);
        expect(after.player.party.map(mon => mon.identity)).toEqual(order.map(mon => mon.identity));
        after.player.party.forEach((mon, slot) => {
          expect(mon.rawRecord.slice(8 + names[slot].length, 18).every(byte => byte === 0xFF)).toBe(true);
          const ppOffset = 40 + PHYSICAL_ORDERS[mon.identity.personality % 24].indexOf(1) * 12;
          mon.rawRecord.forEach((byte, index) => {
            if (index >= 18 && index < 80 && index !== 28 && index !== 29
              && (index < ppOffset || index >= ppOffset + 4)) {
              expect(byte).toBe(order[slot].rawRecord[index]);
            }
          });
        });
        for (const boxed of after.player.boxes.flatMap(box => box.pokemon)) {
          const original = originals.find(mon => mon.identity.personality === boxed.identity.personality)!;
          expect(boxed.rawRecord).toEqual(original.rawRecord.slice(0, 80));
        }
        expect(decodeRunAndBunMemory(f.bytes)).toEqual(before);
      });

      it('reassigns the temporary nicknames by slot after reordering an already renamed party', () => {
        POKECENTER_NICKNAME_OVERRIDE.enabled = true;
        const f = fixture();
        const before = decodeRunAndBunMemory(f.bytes);
        const members = [before.player.party[0], before.player.boxes[2].pokemon[0]];
        const initial = {
          party: members.map(mon => ({identity: mon.identity, item: mon.heldItem!.name})), selected: null,
        };
        const written = writePartyToMemory(f.bytes, initial);
        const after = decodeRunAndBunMemory(writePartyToMemory(written, {...initial, party: [...initial.party].reverse()}));
        expect(after.player.party.map(mon => mon.nickname)).toEqual(['Baby', '2']);
        expect(after.player.party.map(mon => mon.identity)).toEqual(members.map(mon => mon.identity).reverse());
      });

      it('preserves original nickname bytes by default', () => {
        const f = fixture();
        const before = decodeRunAndBunMemory(f.bytes);
        const members = [before.player.boxes[2].pokemon[0], before.player.party[0]];
        const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {
          party: members.map(mon => ({identity: mon.identity, item: mon.heldItem!.name})), selected: null,
        }));
        expect(after.player.party.map(mon => mon.rawRecord.slice(8, 18))).toEqual(members.map(mon => mon.rawRecord.slice(8, 18)));
      });

      it('uses the main activity bit, not stale battlers, battle flags, or other main flags', () => {
        const f = fixture();
        f.u32(0x02023364, 12);
        f.u8(0x030026F9, 1);
        expect(decodeRunAndBunMemory(f.bytes).battleMemory.activity).toBe('outside-battle');
        expect(() => writePartyToMemory(f.bytes, request(f.bytes))).not.toThrow();
        f.u8(0x030026F9, 3);
        expect(decodeRunAndBunMemory(f.bytes).battleMemory.activity).toBe('in-battle');
        expect(() => writePartyToMemory(f.bytes, request(f.bytes))).toThrow('during battle');
      });

      it('swaps party/box records and restores PP without losing Pokemon or touching unrelated memory, stats, or moves', () => {
        const f = fixture();
        const before = new Uint8Array(f.bytes);
        const snapshot = decodeRunAndBunMemory(before);
        const boxed = snapshot.player.boxes[2].pokemon[0];
        const written = writePartyToMemory(before, {
          party: [{identity: boxed.identity, item: boxed.heldItem!.name}],
          selected: {identity: boxed.identity, hp: 42, status: 'Burned'},
        });
        expect(before).toEqual(f.bytes);
        const after = decodeRunAndBunMemory(written);
        expect(after.player.party[0]).toMatchObject({
          identity: boxed.identity, condition: {hp: 42, majorStatusRaw: 16, stats: boxed.condition.stats}, level: boxed.level,
          moves: boxed.moves.map(move => ({...move, pp: move.maxPp})),
          ivs: boxed.ivs, evs: boxed.evs, experience: boxed.experience,
        });
        const deposited = after.player.boxes.flatMap(box => box.pokemon).find(mon =>
          mon.identity.personality === snapshot.player.party[0].identity.personality)!;
        expect(deposited.rawRecord).toEqual(snapshot.player.party[0].rawRecord.slice(0, 80));
        const allowed = (index: number) => index === f.offset(0x02023A95)
          || (index >= f.offset(PARTY) && index < f.offset(PARTY) + 600)
          || (index >= f.offset(STORAGE + 4) && index < f.offset(STORAGE + 4) + 420 * 80);
        expect(written.every((byte, index) => byte === before[index] || allowed(index))).toBe(true);
        expect(deposited.location).toEqual({kind: 'box', box: 2, slot: 4});
        expect(after.player.itemTotals).toEqual(snapshot.player.itemTotals);
      });

      it('keeps requested order and selected HP/status while restoring PP for all party members', () => {
        const f = fixture();
        f.writePokemon(PARTY + 100, 8, true, 1);
        f.u8(0x02023A95, 2);
        const before = decodeRunAndBunMemory(f.bytes);
        const first = before.player.party[0];
        const second = before.player.party[1];
        const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {
          party: [second, first].map(mon => ({identity: mon.identity, item: mon.heldItem!.name})),
          selected: {identity: first.identity, hp: 12, status: 'Badly Poisoned'},
        }));
        expect(after.player.party.map(mon => mon.identity)).toEqual([second.identity, first.identity]);
        expect(after.player.party.map(mon => [mon.condition.hp, mon.condition.majorStatusRaw, mon.moves[0].pp]))
          .toEqual([[120, 0, 35], [12, 128, 35]]);
        expect(after.player.party.map(mon => mon.moves.slice(1).map(move => move.pp))).toEqual([[0, 0, 0], [0, 0, 0]]);
        expect(after.player.boxes).toEqual(before.player.boxes);
      });

      it('restores all four move slots with their stored PP Ups across every record permutation', () => {
        for (let personality = 0; personality < 24; personality++) {
          const f = fixture();
          f.writePokemon(PARTY, personality, true, 0, 0xE4, [1, 2, 3, 4]);
          f.writePokemon(BOX, 99, false);
          const before = decodeRunAndBunMemory(f.bytes);
          const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, request(f.bytes)));
          expect(after.player.party[0].moves).toEqual(before.player.party[0].moves.map(move => ({...move, pp: move.maxPp})));
          expect(after.player.party[0].moves.map(move => move.ppUps)).toEqual([0, 1, 2, 3]);
          expect(after.player.boxes).toEqual(before.player.boxes);
        }
      });

      it('never revives a fainted party member, even when it is selected with HP', () => {
        const f = fixture();
        f.writePokemon(PARTY + 100, 8, true, 1);
        f.u8(0x02023A95, 2);
        f.u16(PARTY + 100 + 86, 0);
        const before = decodeRunAndBunMemory(f.bytes);
        const [first, fainted] = before.player.party;
        expect(fainted.condition.hp).toBe(0);
        const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {
          party: [fainted, first].map(mon => ({identity: mon.identity, item: mon.heldItem!.name})),
          selected: {identity: fainted.identity, hp: 50, status: 'Burned'},
        }));
        expect(after.player.party.map(mon => [mon.condition.hp, mon.condition.majorStatusRaw])).toEqual([[0, 0], [first.condition.stats.hp, 0]]);
      });

      it('balances held items against the encrypted bag and updates checksums for every record permutation', () => {
        for (let personality = 0; personality < 24; personality++) {
          const f = fixture();
          f.writePokemon(PARTY, personality);
          // Avoid duplicate identities with the boxed fixture at personality 23.
          f.writePokemon(BOX, 99, false);
          const desired = request(f.bytes);
          desired.party[0].item = '';
          const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, desired));
          expect(after.player.party[0].heldItem).toBeNull();
          expect(after.player.bag[5].items[0].quantity).toBe(3);
          desired.party[0].item = 'Poke Ball';
          expect(decodeRunAndBunMemory(writePartyToMemory(f.bytes, desired)).player.bag[5].items[0].quantity).toBe(2);
        }
      });

      it('can exchange held items between desired party members without needing a spare bag copy', () => {
        const f = fixture();
        const initial = request(f.bytes);
        initial.party[0].item = '';
        const noItem = writePartyToMemory(f.bytes, initial);
        const snap = decodeRunAndBunMemory(noItem);
        const boxed = snap.player.boxes[2].pokemon[0];
        const selected = snap.player.party[0];
        const after = decodeRunAndBunMemory(writePartyToMemory(noItem, {
          party: [{identity: selected.identity, item: 'Poke Ball'}, {identity: boxed.identity, item: ''}],
          selected: null,
        }));
        expect(after.player.party.map(mon => mon.heldItem?.name ?? '')).toEqual(['Poke Ball', '']);
        expect(after.player.itemTotals).toEqual(snap.player.itemTotals);
      });

      it('takes only needed held items from boxed Pokemon without changing their other attributes', () => {
        for (let personality = 0; personality < 24; personality++) {
          const f = fixture();
          f.writePokemon(PARTY, 100, true, 12, 0, [1], 0);
          f.writePokemon(BOX, personality, false, 1);
          f.u16(SB1 + 0x7A4, 0);
          f.u16(SB1 + 0x7A4 + 2, QUANTITY_KEY);
          const before = decodeRunAndBunMemory(f.bytes);
          const donor = before.player.boxes[2].pokemon[0];
          const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {
            party: [{identity: before.player.party[0].identity, item: 'Poke Ball'}], selected: null,
          }));
          const boxed = after.player.boxes[2].pokemon[0];
          expect(after.player.party[0].heldItem?.name).toBe('Poke Ball');
          expect(boxed.heldItem).toBeNull();
          expect({...boxed, heldItem: donor.heldItem, rawRecord: donor.rawRecord}).toEqual(donor);
          const itemOffset = 34 + PHYSICAL_ORDERS[personality % 24].indexOf(0) * 12;
          boxed.rawRecord.forEach((byte, index) => {
            if (index !== 28 && index !== 29 && index !== itemOffset && index !== itemOffset + 1) {
              expect(byte).toBe(donor.rawRecord[index]);
            }
          });
          expect(after.player.itemTotals).toEqual(before.player.itemTotals);
        }
      });

      it('uses the bag before boxed items and rejects requests exceeding all owned copies', () => {
        const f = fixture();
        f.writePokemon(PARTY, 100, true, 12, 0, [1], 0);
        f.writePokemon(PARTY + 100, 101, true, 12, 0, [1], 0);
        f.u8(0x02023A95, 2);
        f.u16(SB1 + 0x7A4 + 2, 1 ^ QUANTITY_KEY);
        const before = decodeRunAndBunMemory(f.bytes);
        const party = before.player.party.map(mon => ({identity: mon.identity, item: 'Poke Ball'}));
        const afterOne = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {party: [party[0], {...party[1], item: ''}], selected: null}));
        expect(afterOne.player.boxes[2].pokemon[0].rawRecord).toEqual(before.player.boxes[2].pokemon[0].rawRecord);
        const afterTwo = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {party, selected: null}));
        expect(afterTwo.player.party.map(mon => mon.heldItem?.name)).toEqual(['Poke Ball', 'Poke Ball']);
        expect(afterTwo.player.boxes[2].pokemon[0].heldItem).toBeNull();
        expect(afterTwo.player.itemTotals[0].total).toBe(before.player.itemTotals[0].total);
        f.u16(SB1 + 0x7A4, 0);
        f.u16(SB1 + 0x7A4 + 2, QUANTITY_KEY);
        const original = new Uint8Array(f.bytes);
        expect(() => writePartyToMemory(f.bytes, {party, selected: null})).toThrow('Not enough Poke Ball');
        expect(f.bytes).toEqual(original);
      });

      it('can take an item from a displaced party member in a PC swap', () => {
        const f = fixture();
        f.writePokemon(BOX, 23, false, 1, 0, [1], 0);
        f.u16(SB1 + 0x7A4, 0);
        f.u16(SB1 + 0x7A4 + 2, QUANTITY_KEY);
        const before = decodeRunAndBunMemory(f.bytes);
        const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {
          party: [{identity: before.player.boxes[2].pokemon[0].identity, item: 'Poke Ball'}], selected: null,
        }));
        const displaced = after.player.boxes[2].pokemon[0];
        expect(displaced.identity).toEqual(before.player.party[0].identity);
        expect(displaced.heldItem).toBeNull();
        expect(displaced.moves).toEqual(before.player.party[0].moves);
        expect(after.player.itemTotals).toEqual(before.player.itemTotals);
      });

      it('rejects invalid party membership, missing items and out-of-range HP without mutating its input', () => {
        const f = fixture();
        const before = new Uint8Array(f.bytes);
        const desired = request(before);
        expect(() => writePartyToMemory(before, {...desired, party: []})).toThrow('one to six');
        expect(() => writePartyToMemory(before, {...desired, party: [...desired.party, ...desired.party]})).toThrow('two party slots');
        expect(() => writePartyToMemory(before, {...desired, party: [{identity: {personality: 42, originalTrainerId: 0}, item: ''}]}))
          .toThrow('missing');
        expect(() => writePartyToMemory(before, {...desired, party: [{...desired.party[0], item: 'Leftovers'}]})).toThrow('Not enough');
        expect(() => writePartyToMemory(before, {...desired, selected: {identity: desired.party[0].identity, hp: 121, status: 'Healthy'}}))
          .toThrow('HP');
        expect(before).toEqual(f.bytes);
      });

      it('writes a gzip snapshot that can be decoded again', async () => {
        const f = fixture();
        const desired = request(f.bytes);
        const output = await writePartyToSnapshot(new Uint8Array(gzipSync(f.bytes)), desired);
        const after = await decodeRunAndBunSnapshot(output);
        expect(after.player.party[0].identity).toEqual(desired.party[0].identity);
        expect(after.player.party[0].condition).toMatchObject({hp: 120, majorStatusRaw: 0});
      });

      it('refuses to lose a displaced Pokemon when all PC slots are occupied, but allows a full-PC swap', () => {
        const f = fixture();
        f.writePokemon(PARTY, 1001);
        f.writePokemon(PARTY + 100, 1002);
        f.u8(0x02023A95, 2);
        for (let slot = 0; slot < 420; slot++) f.writePokemon(STORAGE + 4 + slot * 80, slot + 1, false);
        const before = decodeRunAndBunMemory(f.bytes);
        const desired = request(f.bytes);
        expect(() => writePartyToMemory(f.bytes, {...desired, party: desired.party.slice(0, 1)})).toThrow('PC space');
        const boxed = before.player.boxes[0].pokemon[0];
        const after = decodeRunAndBunMemory(writePartyToMemory(f.bytes, {
          ...desired, party: [desired.party[0], {identity: boxed.identity, item: boxed.heldItem!.name}],
        }));
        expect(after.player.boxes.flatMap(box => box.pokemon)).toHaveLength(420);
        expect(after.player.party.map(mon => mon.identity)).toEqual([before.player.party[0].identity, boxed.identity]);
      });
    });
  it('round-trips duplicates and snapshot metadata through the actual collection storage path', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    const { collection, warnings } = snapshotToBoxExport(snapshot, 'Test import');
    expect(warnings).toEqual([]);
    const data = collection['Test import'];
    expect(Object.keys(data.customSets.Bulbasaur)).toEqual(['Test', 'Test 2']);
    expect(data.party).toEqual(['Bulbasaur (Test)']);
    expect(data.customSets.Bulbasaur.Test).toMatchObject({ evs: { hp: 4, sp: 16 }, ivs: { at: 2, sa: 5 } });
    expect(data.customSets.Bulbasaur.Test.moves).toEqual(['Pound', '', '', '']);
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    try {
      saveSetCollection(parseSetCollectionJson(JSON.stringify(collection)));
      saveActiveCollectionName('Test import');
      expect(getActiveCollection()).toEqual(data);
    } finally {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('excludes the last PC box, and the previous box when the last one is full, without changing snapshot data', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    const boxed = snapshot.player.boxes[2].pokemon[0];
    const putInBox = (box: number, slot: number, nickname: string, personality: number) => ({
      ...boxed,
      id: `box:${box}:${slot}`,
      identity: {...boxed.identity, personality},
      location: {kind: 'box' as const, box, slot},
      nickname,
    });
    snapshot.player.boxes[12].pokemon = [putInBox(12, 0, 'Previous', 1200)];
    snapshot.player.boxes[13].pokemon = [putInBox(13, 0, 'Fainted', 1300)];

    const notFull = snapshotToBoxExport(snapshot);
    const notFullData = Object.values(notFull.collection)[0];
    expect(notFullData.customSets.Bulbasaur.Previous).toBeDefined();
    expect(notFullData.customSets.Bulbasaur.Fainted).toBeUndefined();
    expect(notFull.warnings).toContain('Skipped 1 Pokemon in PC box 14 because it is designated as fainted.');

    snapshot.player.boxes[13].pokemon = Array.from({length: 30}, (_, slot) =>
      putInBox(13, slot, `Fainted ${slot}`, 1300 + slot));
    const full = snapshotToBoxExport(snapshot);
    const fullData = Object.values(full.collection)[0];
    expect(fullData.customSets.Bulbasaur.Previous).toBeUndefined();
    expect(fullData.customSets.Bulbasaur['Fainted 0']).toBeUndefined();
    expect(fullData.party).toEqual(['Bulbasaur (Test)']);
    expect(fullData.gameStateSnapshot.player.boxes[12].pokemon).toHaveLength(1);
    expect(fullData.gameStateSnapshot.player.boxes[13].pokemon).toHaveLength(30);
    expect(full.warnings).toContain('Skipped 1 Pokemon in PC box 13 because it is designated as fainted.');
    expect(full.warnings).toContain('Skipped 30 Pokemon in PC box 14 because it is designated as fainted.');
  });

  it('numbers duplicate nicknames without taking another Pokemon original nickname or losing party references', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.party[0].nickname = 'Sparky';
    snapshot.player.party.push({
      ...snapshot.player.party[0], id: 'party:1', location: { kind: 'party', slot: 1 },
    });
    snapshot.player.boxes[2].pokemon[0].nickname = 'Sparky 2';
    const { collection } = snapshotToBoxExport(snapshot);
    const data = Object.values(parseSetCollectionJson(JSON.stringify(collection)))[0];
    expect(Object.keys(data.customSets.Bulbasaur)).toEqual(['Sparky', 'Sparky 3', 'Sparky 2']);
    expect(data.party).toEqual(['Bulbasaur (Sparky)', 'Bulbasaur (Sparky 3)']);
    expect(snapshot.player.party.map(pokemon => pokemon.nickname)).toEqual(['Sparky', 'Sparky']);
    expect(snapshot.player.boxes[2].pokemon[0].location).toEqual({ kind: 'box', box: 2, slot: 4 });
  });

  it('allows the same nickname for different species', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.boxes[2].pokemon[0].species = { id: 2, name: 'Ivysaur' };
    const data = Object.values(snapshotToBoxExport(snapshot).collection)[0];
    expect(Object.keys(data.customSets.Bulbasaur)).toEqual(['Test']);
    expect(Object.keys(data.customSets.Ivysaur)).toEqual(['Test']);
  });

  it.each([['', 'Bulbasaur'], ['   ', 'Bulbasaur'], ['prototype', 'prototype 2'], ['__proto__', '__proto__ 2']])(
    'reports a usable fallback for nickname "%s"', (nickname, expected) => {
      const f = fixture();
      const snapshot = decodeRunAndBunMemory(f.bytes);
      snapshot.player.party[0].nickname = nickname;
      const { collection, warnings } = snapshotToBoxExport(snapshot);
      expect(Object.values(collection)[0].party).toEqual([`Bulbasaur (${expected})`]);
      expect(warnings).toHaveLength(1);
      expect(() => parseSetCollectionJson(JSON.stringify(collection))).not.toThrow();
    },
  );

  it('imports only mega forms with stones in the bag or held by owned Pokemon', () => {
    const f = fixture();
    const stoneX = ITEMS.indexOf('Charizardite X') + 1;
    const stoneY = ITEMS.indexOf('Charizardite Y') + 1;
    let snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.party[0].species = { id: 6, name: 'Charizard' };
    let data = Object.values(snapshotToBoxExport(snapshot).collection)[0];
    expect(data.customSets['Charizard-Mega-X']).toBeUndefined();
    expect(data.customSets['Charizard-Mega-Y']).toBeUndefined();

    f.u16(SB1 + 0xC8C, stoneX);
    f.u16(SB1 + 0xC8C + 2, 1 ^ QUANTITY_KEY);
    snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.party[0].species = { id: 6, name: 'Charizard' };
    data = Object.values(snapshotToBoxExport(snapshot).collection)[0];
    expect(data.customSets['Charizard-Mega-X']).toBeDefined();
    expect(data.customSets['Charizard-Mega-Y']).toBeUndefined();

    f.writePokemon(BOX, 23, false, 1, 0, [1], stoneY);
    snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.party[0].species = { id: 6, name: 'Charizard' };
    data = Object.values(snapshotToBoxExport(snapshot).collection)[0];
    const base = data.customSets.Charizard.Test;
    expect(data.customSets['Charizard-Mega-X'].Test).toEqual({ ...base, ability: 'Tough Claws', item: 'Charizardite X' });
    expect(data.customSets['Charizard-Mega-Y'].Test).toEqual({ ...base, ability: 'Drought', item: 'Charizardite Y' });
    expect(data.customSets.Bulbasaur).toBeDefined();
    expect(Object.keys(data.customSets)).toHaveLength(4);
    expect(data.party).toEqual(['Charizard (Test)']);
  });

  it('filters player item options using the synced inventory and restores defaults for unsynced collections', () => {
    const f = fixture();
    const leftovers = ITEMS.indexOf('Leftovers') + 1;
    const stone = ITEMS.indexOf('Charizardite Y') + 1;
    f.u16(SB1 + 0xA8C, leftovers);
    f.u16(SB1 + 0xA8C + 2, 2 ^ QUANTITY_KEY);
    f.writePokemon(BOX, 23, false, 1, 0, [1], stone);
    const snapshot = decodeRunAndBunMemory(f.bytes);
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    try {
      saveSetCollection({Synced: {customSets: {}, party: [], gameStateSnapshot: snapshot}, Manual: {customSets: {}, party: []}});
      saveActiveCollectionName('Synced');
      expect(getPlayerAccessibleItems()).toEqual(snapshotOwnedItems(snapshot, getAllAvailableItems()));
      expect(getPlayerAccessibleItems()).toEqual(expect.arrayContaining(['Leftovers', 'Charizardite Y']));
      expect(getPlayerAccessibleItems()).not.toContain('Charizardite X');
      expect(snapshotOwnedItems(snapshot, ['leftovers', 'LEFTOVERS', 'Choice Scarf'])).toEqual(['leftovers', 'LEFTOVERS']);
      snapshot.player.itemTotals = [];
      expect(snapshotOwnedItems(snapshot, ['Leftovers'])).toEqual([]);
      saveActiveCollectionName('Manual');
      const manualItems = getPlayerAccessibleItems();
      expect(manualItems).toEqual(expect.arrayContaining(['Choice Scarf', 'Never-Melt Ice']));
      expect(manualItems).not.toContain('Nevermelt Ice');
    } finally {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('distinguishes As One variants for the calculator while preserving raw game names', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.party[0].ability = { id: 266, name: 'As One', slot: 0 };
    const { collection } = snapshotToBoxExport(snapshot);
    expect(Object.values(collection)[0].customSets.Bulbasaur.Test.ability).toBe('As One (Glastrier)');
    expect(Object.values(collection)[0].gameStateSnapshot!.player.party[0].ability.name).toBe('As One');
  });

  it('reports invalid pointers and bag quantities instead of returning empty or partial success', () => {
    const f = fixture();
    f.u32(0x03005DA4, 0x08000000);
    expect(() => decodeRunAndBunMemory(f.bytes)).toThrow('Invalid RAM range');
    f.u32(0x03005DA4, STORAGE);
    f.u16(SB1 + 0x7A4 + 2, QUANTITY_KEY);
    expect(() => decodeRunAndBunMemory(f.bytes)).toThrow('Invalid item quantity');
    f.u16(SB1 + 0x7A4, 0);
    f.u16(SB1 + 0x4E8, 1);
    f.u16(SB1 + 0x4E8 + 2, 2 ^ QUANTITY_KEY);
    expect(() => decodeRunAndBunMemory(f.bytes)).toThrow('Invalid item quantity or pocket');
  });

  it('uses bundled ability slots and exact boxed level thresholds without ROM bytes', () => {
    const data = new RunAndBunData();
    expect(data.speciesAbility(1, 0)).toEqual({id: 65, name: 'Overgrow'});
    expect(data.speciesAbility(1, 1)).toEqual(data.speciesAbility(1, 0));
    expect(data.speciesAbility(1, 2)).toEqual({id: 34, name: 'Chlorophyll'});
    expect(data.ability(266)).toEqual({id: 266, name: 'As One'});
    expect(data.level(1, 117359)).toBe(49);
    expect(data.level(1, 117360)).toBe(50);
    expect(data.level(1, 0)).toBe(1);
    expect(data.level(1, 2000000)).toBe(100);
    expect(() => data.ability(268)).toThrow('Unknown Run & Bun ability');
    expect(() => data.speciesAbility(1, 3)).toThrow('Invalid ability slot');
  });

  it('refuses to silently drop a decoded move that the calculator cannot represent', () => {
    const f = fixture();
    const snapshot = decodeRunAndBunMemory(f.bytes);
    snapshot.player.party[0].moves[0].move = { id: 778, name: 'Unsupported move' };
    expect(() => snapshotToBoxExport(snapshot)).toThrow('Calculator does not recognize move');
    expect(snapshot.player.party[0].moves[0].move.name).toBe('Unsupported move');
  });

  it('decompresses valid snapshots and rejects previews, truncation, corrupt gzip and oversized payloads', async () => {
    const f = fixture();
    const snapshot = await decodeRunAndBunSnapshot(gzipSync(f.bytes), {stateFileName: 'test.jg9'});
    expect(snapshot.player.party).toHaveLength(1);
    expect(snapshot.player.party[0].ability).toMatchObject({id: 65, name: 'Overgrow'});
    expect(snapshot.source).toEqual({
      format: 'john-gba-v10', stateFileName: 'test.jg9', gameDataRomSha256: REFERENCE_ROM_SHA256,
    });
    await expect(decompressJohnGbaState(Uint8Array.from([0xFF, 0xD8]))).rejects.toThrow('not a .sav or .js preview');
    await expect(decompressJohnGbaState(gzipSync(f.bytes.subarray(0, 100)))).rejects.toThrow('Truncated');
    const corrupt = gzipSync(f.bytes);
    corrupt[corrupt.length - 8] ^= 0xFF;
    await expect(decompressJohnGbaState(corrupt)).rejects.toThrow('Could not decompress');
    await expect(decompressJohnGbaState(gzipSync(new Uint8Array(JOHN_GBA_STATE_SIZE + 1)))).rejects.toThrow('exceeds');
  });

  it.each(['null', '{}', '{"Box":{"customSets":{},"party":["missing"]}}', '{"Box":{"customSets":{"Bulbasaur":{"Test":{"level":999}}},"party":[]}}'])(
    'rejects malformed box imports before storage: %s', text => {
      expect(() => parseSetCollectionJson(text)).toThrow();
    },
  );
});
