import {encodeGBAString} from '../charmap';

export const POKECENTER_NICKNAME_OVERRIDE = {enabled: false};

const NICKNAMES = ['Baby', '2', 'Coming', 'June', '2027', '!'];

export function applyPokecenterNickname(raw: Uint8Array, partySlot: number): void {
  if (!POKECENTER_NICKNAME_OVERRIDE.enabled) return;
  const nickname = NICKNAMES[partySlot];
  if (nickname === undefined) throw new Error(`No Pokecenter nickname for party slot ${partySlot}.`);
  raw.set(encodeGBAString(nickname, 10), 8);
}
