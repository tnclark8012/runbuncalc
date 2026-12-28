import {toID} from '@smogon/calc';
import {ITEMS} from './data';
import {decodeRunAndBunMemory} from './decoder';
import {RunAndBunData} from './game-data';
import {decompressJohnGbaState, SnapshotMemory} from './memory';
import {POKEMON_SUBSTRUCTURE_ORDERS} from './pokemon';
import {applyPokecenterNickname} from './pokecenter-nicknames';
import type {SnapshotPokemon} from './types';

export interface CalculatorPartyRequest {
  snapshot: unknown;
  party: {id: string; item: string}[];
  selected: {id: string; hp: number; status: string} | null;
  pokecenterBlockedReason: string | null;
}

export interface PartyWriteRequest {
  party: {identity: SnapshotPokemon['identity']; item: string}[];
  selected: {identity: SnapshotPokemon['identity']; hp: number; status: string} | null;
}

const PARTY = 0x02023A98;
const STATUS: Record<string, number> = {
  Healthy: 0, Poisoned: 8, 'Badly Poisoned': 128, Burned: 16,
  Paralyzed: 64, Asleep: 1, Frozen: 32,
};

export function isFainted(mon: SnapshotPokemon): boolean {
  return mon.location.kind === 'party' && mon.condition.hp === 0;
}

function identityKey(identity: SnapshotPokemon['identity']): string {
  return `${identity.originalTrainerId}:${identity.personality}`;
}

function setHeldItem(raw: Uint8Array, item: number, moves?: SnapshotPokemon['moves']): void {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const personality = view.getUint32(0, true);
  const key = personality ^ view.getUint32(4, true);
  const secure = new DataView(new ArrayBuffer(48));
  for (let offset = 0; offset < 48; offset += 4) {
    secure.setUint32(offset, view.getUint32(32 + offset, true) ^ key, true);
  }
  const order = POKEMON_SUBSTRUCTURE_ORDERS[personality % 24];
  const growth = order[0] * 12;
  const attacks = order[1] * 12;
  secure.setUint16(growth + 2, item, true);
  for (const move of moves ?? []) {
    if (move.maxPp === null) throw new Error('Cannot restore PP without a known maximum.');
    secure.setUint8(attacks + 8 + move.slot, move.maxPp);
  }
  let checksum = 0;
  for (let offset = 0; offset < 48; offset += 2) checksum = (checksum + secure.getUint16(offset, true)) & 0xFFFF;
  view.setUint16(28, checksum, true);
  for (let offset = 0; offset < 48; offset += 4) {
    view.setUint32(32 + offset, secure.getUint32(offset, true) ^ key, true);
  }
}

export function writePartyToMemory(input: Uint8Array, request: PartyWriteRequest): Uint8Array {
  const snapshot = decodeRunAndBunMemory(input);
  if (snapshot.battleMemory.activity !== 'outside-battle') throw new Error('Cannot update the party during battle.');
  if (request.party.length < 1 || request.party.length > 6) throw new Error('Choose a party of one to six Pokemon.');
  const output = new Uint8Array(input);
  const memory = new SnapshotMemory(output);
  const data = new RunAndBunData();
  const storage = memory.pointer(0x03005DA4, 0x83D0);
  const owned = [...snapshot.player.party, ...snapshot.player.boxes.flatMap(box => box.pokemon)];
  const byIdentity = new Map<string, SnapshotPokemon>();
  for (const mon of owned) {
    const key = identityKey(mon.identity);
    if (byIdentity.has(key)) throw new Error('Duplicate Pokemon identities in the snapshot; cannot safely match the party.');
    byIdentity.set(key, mon);
  }
  const selected = request.selected ? identityKey(request.selected.identity) : null;
  const keys = request.party.map(entry => identityKey(entry.identity));
  if (new Set(keys).size !== keys.length) throw new Error('The same Pokemon cannot occupy two party slots (including mega forms).');
  if (selected !== null && !keys.includes(selected)) throw new Error('The selected Pokemon is not in the party.');
  const desired = request.party.map(entry => {
    const mon = byIdentity.get(identityKey(entry.identity));
    if (!mon || mon.isEgg || mon.isBadEgg) throw new Error('A party Pokemon is missing or is an egg. Sync again.');
    const item = entry.item ? ITEMS.findIndex(name => toID(name) === toID(entry.item)) + 1 : 0;
    if ((entry.item && item === 0) || (item !== 0 && data.itemPocket(item) === 7)) {
      throw new Error(`Unsupported held item: ${entry.item}.`);
    }
    return {mon, item};
  });
  const put = (address: number, raw: Uint8Array) => memory.bytes(address, raw.length).set(raw);
  const u16 = (address: number, value: number) => put(address, Uint8Array.of(value & 255, value >>> 8));
  const boxAddress = (box: number, slot: number) => storage + 4 + (box * 30 + slot) * 80;
  const free = desired.flatMap(({mon}) => mon.location.kind === 'box' ? [boxAddress(mon.location.box, mon.location.slot)] : []);
  for (let box = 0; box < 14; box++) for (let slot = 0; slot < 30; slot++) {
    const mon = snapshot.player.boxes[box].pokemon.find(entry => entry.location.kind === 'box' && entry.location.slot === slot);
    if (!mon) free.push(boxAddress(box, slot));
  }
  const displaced = snapshot.player.party.filter(mon => !keys.includes(identityKey(mon.identity)));
  if (free.length < displaced.length) throw new Error('There is not enough PC space for the displaced party Pokemon.');
  for (const {mon} of desired) if (mon.location.kind === 'box') {
    memory.bytes(boxAddress(mon.location.box, mon.location.slot), 80).fill(0);
  }
  displaced.forEach((mon, index) => put(free[index], Uint8Array.from(mon.rawRecord.slice(0, 80))));
  const donors = [
    ...displaced.map((mon, index) => ({mon, address: free[index]})),
    ...snapshot.player.boxes.flatMap(box => box.pokemon)
      .filter(mon => !keys.includes(identityKey(mon.identity)))
      .map(mon => {
        if (mon.location.kind !== 'box') throw new Error('Invalid boxed Pokemon location.');
        return {mon, address: boxAddress(mon.location.box, mon.location.slot)};
      }),
  ];

  const balances = new Map<number, number>();
  for (const {mon, item} of desired) {
    if (mon.heldItem) balances.set(mon.heldItem.id, (balances.get(mon.heldItem.id) ?? 0) + 1);
    if (item) balances.set(item, (balances.get(item) ?? 0) - 1);
  }
  const quantityKey = memory.u32(memory.pointer(0x03005DA0, 0xA8) + 0xA4) & 0xFFFF;
  for (const [index, pocket] of snapshot.player.bag.entries()) {
    const changes = [...balances].filter(([item, delta]) => delta !== 0 && data.itemPocket(item) === pocket.id);
    if (!changes.length) continue;
    const slots = pocket.items.map(entry => ({id: entry.item.id, quantity: entry.quantity}));
    for (const [id, delta] of changes) {
      const existing = slots.find(entry => entry.id === id);
      let quantity = (existing?.quantity ?? 0) + delta;
      if (quantity < 0) {
        for (const donor of donors) {
          if (donor.mon.heldItem?.id !== id) continue;
          setHeldItem(memory.bytes(donor.address, 80), 0);
          if (++quantity === 0) break;
        }
      }
      if (quantity < 0) throw new Error(`Not enough ${data.item(id)!.name} in the bag or owned Pokemon.`);
      if (quantity > 999) throw new Error(`Returning ${data.item(id)!.name} would exceed the bag stack limit.`);
      if (existing) existing.quantity = quantity;
      else if (quantity) slots.push({id, quantity});
    }
    const retained = slots.filter(entry => entry.quantity !== 0);
    if (retained.length > pocket.capacity) throw new Error(`The ${pocket.name} pocket is full.`);
    const address = memory.pointer(0x020393E0 + index * 8, pocket.capacity * 4);
    for (let slot = 0; slot < pocket.capacity; slot++) {
      u16(address + slot * 4, retained[slot]?.id ?? 0);
      u16(address + slot * 4 + 2, (retained[slot]?.quantity ?? 0) ^ quantityKey);
    }
  }
  memory.bytes(PARTY, 600).fill(0);
  desired.forEach(({mon, item}, slot) => {
    const raw = new Uint8Array(100);
    raw.set(mon.rawRecord);
    applyPokecenterNickname(raw, slot);
    const view = new DataView(raw.buffer);
    setHeldItem(raw, item, mon.moves);
    if (mon.location.kind === 'box') {
      raw[84] = mon.level;
      raw[85] = 255;
      const stats = mon.condition.stats;
      [stats.hp, stats.attack, stats.defense, stats.speed, stats.specialAttack, stats.specialDefense]
        .forEach((value, index) => view.setUint16(88 + index * 2, value, true));
    }
    let hp = mon.condition.stats.hp;
    let status = 0;
    // Never revive: a party Pokemon that has fainted stays fainted. Boxed records carry no HP.
    if (isFainted(mon)) hp = 0;
    else if (request.selected && selected === identityKey(mon.identity)) {
      hp = request.selected.hp;
      if (!Number.isInteger(hp) || hp < 0 || hp > mon.condition.stats.hp) {
        throw new Error(`Selected HP must be between 0 and ${mon.condition.stats.hp}; edited stats/levels are not written.`);
      }
      if (!Object.prototype.hasOwnProperty.call(STATUS, request.selected.status)) throw new Error('Unsupported Pokemon status.');
      status = STATUS[request.selected.status];
    }
    view.setUint32(80, status, true);
    view.setUint16(86, hp, true);
    put(PARTY + slot * 100, raw);
  });
  memory.bytes(0x02023A95, 1)[0] = desired.length;
  decodeRunAndBunMemory(output);
  return output;
}

export async function writePartyToSnapshot(input: Uint8Array, request: PartyWriteRequest): Promise<Uint8Array> {
  const output = writePartyToMemory(await decompressJohnGbaState(input), request);
  if (typeof CompressionStream === 'undefined') throw new Error('This browser does not support gzip compression.');
  const stream = new Blob([new Uint8Array(output)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
