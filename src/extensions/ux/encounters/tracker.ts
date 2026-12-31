import {pokedex} from '@runbuncalc/rbdex-data';
import {metLocationFromRecord} from '../../../exporter/run-and-bun/pokemon';
import {metSection} from './locations';

const idOf = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');

export function dexSpecies(name: string) {
  const regional = name.replace(/-A$/, '-Alola').replace(/-G$/, '-Galar').replace(/-H$/, '-Hisui');
  return pokedex[idOf(name)] ?? pokedex[idOf(regional)] ?? pokedex[idOf(name.split('-')[0])];
}

function ancestry(name: string): string[] {
  const entry = dexSpecies(name);
  if (!entry) return [idOf(name)];
  const species = pokedex[idOf(entry.name.split('-')[0])] ?? entry;
  const parent = species.prevo ?? entry.prevo;
  return [species.id, ...(parent ? ancestry(parent) : [])];
}

export function family(name: string): string {
  const path = ancestry(name);
  return path[path.length - 1];
}

function sameBranch(a: string[], b: string[]): boolean {
  return a.includes(b[0]) || b.includes(a[0]);
}

export function speciesFilter(query: string) {
  const id = idOf(query);
  const exact = pokedex[id];
  const names = exact ? [exact.id] : Object.keys(pokedex).filter(name => id && name.startsWith(id));
  const paths = names.map(ancestry);
  return (species: string) => {
    const path = ancestry(species);
    return paths.some(match => sameBranch(match, path));
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function encounterInventory(snapshot: unknown) {
  const catches = new Map<string, string[]>();
  const families = new Set<string>();
  if (snapshot === undefined) return {catches, families};
  if (!record(snapshot) || !record(snapshot.player) || !Array.isArray(snapshot.player.party)
      || !Array.isArray(snapshot.player.boxes)) throw new Error('Invalid snapshot party or boxes.');
  const add = (mon: unknown) => {
    if (!record(mon) || !record(mon.species) || typeof mon.species.name !== 'string') {
      throw new Error('Invalid snapshot Pokemon.');
    }
    if (mon.isEgg || mon.isBadEgg) return;
    let id = mon.metLocation;
    if (id === undefined && Array.isArray(mon.rawRecord) && [80, 100].includes(mon.rawRecord.length)
        && mon.rawRecord.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
      id = metLocationFromRecord(Uint8Array.from(mon.rawRecord));
    }
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 255) {
      throw new Error(`Missing or invalid met location for ${mon.species.name}.`);
    }
    const section = metSection(id);
    const names = catches.get(section) ?? [];
    names.push(mon.species.name);
    catches.set(section, names);
    families.add(family(mon.species.name));
  };
  snapshot.player.party.forEach(add);
  for (const box of snapshot.player.boxes) {
    if (!record(box) || !Array.isArray(box.pokemon)) throw new Error('Invalid snapshot box.');
    box.pokemon.forEach(add);
  }
  return {catches, families};
}

export function rates(slots: Record<string, number>, owned: Set<string>) {
  const rows = Object.entries(slots).map(([species, base]) => ({species, base, dupe: owned.has(family(species))}));
  const total = rows.reduce((sum, row) => sum + (row.dupe ? 0 : row.base), 0);
  return rows.map(row => ({...row, adjusted: row.dupe ? 0 : 100 * row.base / total}))
    .sort((a, b) => b.adjusted - a.adjusted || b.base - a.base || a.species.localeCompare(b.species));
}

type Rate = ReturnType<typeof rates>[number];

export function groupedRates(rows: Rate[]) {
  const paths = rows.map(row => ancestry(row.species));
  const deepest = paths.filter(path => !paths.some(other => other.slice(1).includes(path[0])));
  const groups = new Map<string, {members: string[]; base: number; adjusted: number; dupe: boolean}>();
  rows.forEach((row, index) => {
    const path = paths[index];
    const leaves = new Set(deepest.filter(other => other.includes(path[0])).map(other => other[0]));
    // A common ancestor of multiple present branches gets its own row, never counted twice.
    const key = leaves.size === 1 ? [...leaves][0] : path[0];
    const group = groups.get(key) ?? {members: [], base: 0, adjusted: 0, dupe: row.dupe};
    group.members.push(row.species);
    group.base += row.base;
    group.adjusted += row.adjusted;
    groups.set(key, group);
  });
  return [...groups.values()].sort((a, b) => b.adjusted - a.adjusted || b.base - a.base);
}
