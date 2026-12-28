import {saveActiveCollectionName, saveSetCollection} from '../core/storage';
import {refreshPlayerItemOptions} from './party';

describe('player item controls', () => {
  it('updates the player dropdown and item box on collection changes without changing the opponent', () => {
    const values = new Map<string, string>();
    const player = {
      value: 'Choice Scarf',
      options: [] as {value: string}[],
      replaceChildren(...options: {value: string}[]) { this.options = options; },
    };
    const opponent = {options: ['', 'Leftovers', 'Choice Scarf', 'Heavy-Duty Boots'].map(value => ({value}))};
    const icons = ['Leftovers', 'Choice Scarf', 'Heavy Duty Boots'].map(id => ({dataset: {id}, hidden: false}));
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    }});
    Object.defineProperty(globalThis, 'Option', {configurable: true, value: class {
      constructor(public text: string, public value: string) {}
    }});
    Object.defineProperty(globalThis, 'document', {configurable: true, value: {
      querySelector: (selector: string) => selector === '#p1 select.item' ? player : opponent,
      querySelectorAll: () => icons,
    }});
    try {
      saveSetCollection({
        Synced: {customSets: {}, party: [], gameStateSnapshot: {player: {itemTotals: [
          {item: {name: 'Leftovers'}, total: 1}, {item: {name: 'Heavy-Duty Boots'}, total: 1},
        ]}}},
        Manual: {customSets: {}, party: []},
      });
      saveActiveCollectionName('Synced');
      refreshPlayerItemOptions();
      expect(player.options.map(option => option.value)).toEqual(['', 'Leftovers', 'Heavy-Duty Boots']);
      expect(player.value).toBe('');
      expect(icons.map(icon => icon.hidden)).toEqual([false, true, false]);
      expect(opponent.options.map(option => option.value)).toEqual(['', 'Leftovers', 'Choice Scarf', 'Heavy-Duty Boots']);

      saveActiveCollectionName('Manual');
      refreshPlayerItemOptions();
      expect(player.options.map(option => option.value)).toEqual(['', 'Leftovers', 'Choice Scarf', 'Heavy-Duty Boots']);
      expect(icons.every(icon => !icon.hidden)).toBe(true);
    } finally {
      Reflect.deleteProperty(globalThis, 'document');
      Reflect.deleteProperty(globalThis, 'Option');
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });
});
