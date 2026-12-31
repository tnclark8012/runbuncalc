// Hoenn region-map section IDs, not map group/number or workbook column indices.
const towns = ['Littleroot Town', 'Oldale Town', 'Dewford Town', 'Lavaridge Town',
  'Fallarbor Town', 'Verdanturf Town', 'Pacifidlog Town', 'Petalburg City', 'Slateport City',
  'Mauville City', 'Rustboro City', 'Fortree City', 'Lilycove City', 'Mossdeep City',
  'Sootopolis City', 'Ever Grande City'];
const sections: Record<number, string> = {
  55: 'Granite Cave', 56: 'Mt. Chimney', 57: 'Safari Zone', 59: 'Petalburg Woods',
  60: 'Rusturf Tunnel', 61: 'Abandoned Ship', 62: 'New Mauville', 63: 'Meteor Falls',
  64: 'Meteor Falls', 65: 'Mt. Pyre', 66: 'Aqua Hideout', 67: 'Shoal Cave',
  68: 'Seafloor Cavern', 70: 'Victory Road', 72: 'Cave of Origin', 74: 'Fiery Path',
  75: 'Fiery Path', 76: 'Jagged Pass', 77: 'Jagged Pass', 80: 'Scorched Slab',
  85: 'Sky Pillar', 197: 'Aqua Hideout', 198: 'Magma Hideout', 199: 'Mirage Tower',
  209: 'Desert Underpass', 210: 'Altering Cave',
  254: 'Obtained in a trade', 255: 'A fateful encounter',
};

export function metSection(id: number): string {
  if (id >= 16 && id <= 49) return `Route ${id + 85}`;
  return towns[id] ?? sections[id] ?? `Met location ID ${id}`;
}

export function tableSection(location: string): string {
  if (location === "Steven's Room") return 'Granite Cave';
  return Object.values(sections).find(name => location.startsWith(name + ' ')) ?? location;
}
