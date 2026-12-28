import { Generations, MEGA_STONES, toID } from '@smogon/calc';
import type { IVRecord, SetCollectionData } from '../../extensions/core/storage.contracts';
import type { GameStateSnapshot, SnapshotPokemon, Stats } from './types';
import { snapshotOwnedItemIds } from './owned-items';

const POKEMON_BOX_CAPACITY = 30;

function legacyStats(stats: Stats): IVRecord {
  return { hp: stats.hp, at: stats.attack, df: stats.defense, sp: stats.speed, sa: stats.specialAttack, sd: stats.specialDefense };
}

function megaFormsOf(species: string): Array<{ megaSpecies: string; megaStone: string }> {
  return Object.entries(MEGA_STONES).flatMap(([megaStone, forms]) =>
    Object.prototype.hasOwnProperty.call(forms, species) && forms[species].includes('-Mega')
      ? [{ megaSpecies: forms[species], megaStone }] : []);
}

function baseSetName(pokemon: SnapshotPokemon): string {
  return pokemon.nickname.trim() ? pokemon.nickname : pokemon.species.name;
}

export interface SnapshotBoxExport {
  collection: Record<string, SetCollectionData & { gameStateSnapshot: GameStateSnapshot }>;
  identities: Record<string, SnapshotPokemon['identity']>;
  warnings: string[];
}

export function snapshotToBoxExport(snapshot: GameStateSnapshot, collectionName = 'Run & Bun snapshot'): SnapshotBoxExport {
  if (!collectionName.trim() || ['__proto__', 'constructor', 'prototype'].includes(collectionName)) {
    throw new Error('Please use a nonempty collection name other than a reserved object key.');
  }
  const result: SetCollectionData & { gameStateSnapshot: GameStateSnapshot } = {
    customSets: {}, party: [], gameStateSnapshot: snapshot,
  };
  const warnings: string[] = [];
  const ownedItems = snapshotOwnedItemIds(snapshot)!;
  const identities: SnapshotBoxExport['identities'] = {};
  const boxes = snapshot.player.boxes;
  const finalBox = boxes[boxes.length - 1];
  const excludedBoxIndexes = new Set<number>();
  if (finalBox) {
    excludedBoxIndexes.add(finalBox.index);
    if (finalBox.pokemon.length === POKEMON_BOX_CAPACITY && boxes.length > 1) {
      excludedBoxIndexes.add(boxes[boxes.length - 2].index);
    }
  }
  for (const box of boxes) {
    if (!excludedBoxIndexes.has(box.index) || box.pokemon.length === 0) continue;
    warnings.push(`Skipped ${box.pokemon.length} Pokemon in PC box ${box.index + 1} because it is designated as fainted.`);
  }
  const ownedPokemon = [
    ...snapshot.player.party,
    ...boxes.flatMap(box => excludedBoxIndexes.has(box.index) ? [] : box.pokemon),
  ];
  const originalNames = new Map<string, Set<string>>();
  for (const pokemon of ownedPokemon) {
    if (pokemon.isEgg || pokemon.isBadEgg) continue;
    const species = pokemon.species.name;
    const names = originalNames.get(species) ?? new Set<string>();
    names.add(baseSetName(pokemon));
    originalNames.set(species, names);
  }
  const addPokemon = (pokemon: SnapshotPokemon) => {
    if (pokemon.isEgg || pokemon.isBadEgg) {
      warnings.push(`Skipped ${pokemon.id} in calculator sets because it is an egg or bad egg; retained in snapshot.`);
      return;
    }
    const species = pokemon.species.name;
    const generation = Generations.get(8);
    if (!generation.species.get(toID(species))) throw new Error(`Calculator does not recognize species ${species}.`);
    const abilityName = pokemon.ability.id === 266 ? 'As One (Glastrier)'
      : pokemon.ability.id === 267 ? 'As One (Spectrier)' : pokemon.ability.name;
    const ability = generation.abilities.get(toID(abilityName));
    if (!ability) throw new Error(`Calculator does not recognize ability ${abilityName}.`);
    const item = pokemon.heldItem ? generation.items.get(toID(pokemon.heldItem.name)) : undefined;
    if (pokemon.heldItem && !item) throw new Error(`Calculator does not recognize item ${pokemon.heldItem.name}.`);
    const moves = pokemon.moves.map(slot => {
      if (!slot.move) return '';
      const move = generation.moves.get(toID(slot.move.name));
      if (!move) throw new Error(`Calculator does not recognize move ${slot.move.name}.`);
      return move.name;
    });
    const sets = result.customSets[species] ?? (result.customSets[species] = {});
    const baseName = baseSetName(pokemon);
    let setName = baseName;
    let suffix = 2;
    while (
      Object.prototype.hasOwnProperty.call(sets, setName) ||
      ['__proto__', 'constructor', 'prototype'].includes(setName) ||
      (setName !== baseName && originalNames.get(species)!.has(setName))
    ) {
      setName = `${baseName} ${suffix++}`;
    }
    if (!pokemon.nickname.trim()) {
      warnings.push(`Used species name for ${pokemon.id} because its nickname is blank.`);
    }
    if (['__proto__', 'constructor', 'prototype'].includes(baseName)) {
      warnings.push(`Used "${setName}" for ${pokemon.id} because its nickname is a reserved set name.`);
    }
    const set = {
      isCustomSet: true, ability: ability.name, item: item?.name ?? '',
      level: pokemon.level, nature: pokemon.nature.name, ivs: legacyStats(pokemon.ivs), evs: legacyStats(pokemon.evs),
      moves,
    };
    sets[setName] = set;
    identities[`${species} (${setName})`] = pokemon.identity;
    for (const { megaSpecies, megaStone } of megaFormsOf(species)) {
      if (!ownedItems.has(toID(megaStone))) continue;
      const mega = generation.species.get(toID(megaSpecies));
      const stone = generation.items.get(toID(megaStone));
      if (!mega || !stone) continue;
      const megaSets = result.customSets[mega.name] ?? (result.customSets[mega.name] = {});
      megaSets[setName] = { ...set, ability: mega.abilities?.[0] ?? set.ability, item: stone.name, moves: [...moves] };
      identities[`${mega.name} (${setName})`] = pokemon.identity;
    }
    if (pokemon.location.kind === 'party') result.party.push(`${species} (${setName})`);
  };
  ownedPokemon.forEach(addPokemon);
  return { collection: { [collectionName]: result }, identities, warnings };
}
