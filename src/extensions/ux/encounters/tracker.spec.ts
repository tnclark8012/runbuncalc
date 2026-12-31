import {encounterInventory, family, groupedRates, rates, speciesFilter} from './tracker';
import {tableSection} from './locations';
import {tables} from './tables';

describe('encounter tracker', () => {
  it('uses all player boxes but ignores eggs and opponent data', () => {
    const mon = (name: string, metLocation: number) => ({species: {name}, metLocation});
    const inventory = encounterInventory({
      player: {party: [mon('Diggersby', 16)], boxes: [{pokemon: [
        mon('Crobat', 55), mon('Torterra', 255), {...mon('Abra', 0), isEgg: true},
      ]}]}, battleMemory: {opponentParty: [mon('Pikachu', 1)]},
    });
    expect([...inventory.catches.keys()]).toEqual(['Route 101', tableSection('Granite Cave B2F'), 'A fateful encounter']);
    expect(inventory.families).toEqual(new Set(['bunnelby', 'zubat', 'turtwig']));
  });

  it('groups direct evolutions but never assigns a shared slot to two branches', () => {
    const slots = {Dreepy: 10, Drakloak: 15, Slowpoke: 20, Slowbro: 25, Slowking: 30};
    const rows = rates(slots, new Set([family('Slowbro')]));
    const groups = groupedRates(rows);
    expect(groups).toHaveLength(4);
    expect(groups.find(g => g.members.includes('Drakloak'))).toMatchObject({base: 25, adjusted: 100});
    expect(groups.find(g => g.members.includes('Slowking'))).toMatchObject({members: ['Slowking'], base: 30, adjusted: 0});
    expect(Object.keys(slots).filter(speciesFilter('slowbro'))).toEqual(['Slowpoke', 'Slowbro']);
    expect(Object.keys(slots).filter(speciesFilter('dragapult'))).toEqual(['Dreepy', 'Drakloak']);
  });

  it('flattens duplicate slots and conditions each method on uncaught lines', () => {
    const result = rates(tables['Route 101'].Land!, new Set([family('Diggersby')]));
    expect(result.filter(r => r.species === 'Bunnelby')).toEqual([
      {species: 'Bunnelby', base: 20, dupe: true, adjusted: 0},
    ]);
    expect(result.find(r => r.species === 'Lillipup')?.adjusted).toBe(25);
    expect(result.reduce((sum, row) => sum + row.adjusted, 0)).toBeCloseTo(100);
  });

  it('recognizes forms and split evolutions, even when every slot is excluded', () => {
    const owned = new Set([family('Obstagoon'), family('Vaporeon'), family('Sawsbuck')]);
    expect(rates({'Zigzagoon-G': 40, Jolteon: 40, 'Deerling-W': 20}, owned)
      .map(row => row.adjusted)).toEqual([0, 0, 0]);
  });
});
