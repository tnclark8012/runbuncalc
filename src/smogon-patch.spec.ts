import { calculate, Field, Move, Pokemon, Side } from "@smogon/calc";

describe('@smogon/calc patch', () => {
  describe('Pokemon', () => {
    it('Pokemon.id', () => {
      const pokemon = new Pokemon(8, 'Pikachu');
      expect(pokemon.id).toBeDefined();

      const copy = pokemon.clone();
      expect(copy.id).toBe(pokemon.id);
    });

    it('Pokemon.curHP', () => {
      const pokemon = new Pokemon(8, 'Pikachu', { curHP: 2 });
      expect(pokemon.curHP()).toBe(2);

      let copy = pokemon.clone();
      expect(copy.curHP()).toBe(2);
      copy = pokemon.clone({ curHP: 1 });
      expect(copy.curHP()).toBe(1);
    });
  });

  describe('Field', () => {
    it('trickRoom and stickyWeb', () => {
      const field = new Field({ gameType: 'Singles', isTrickRoom: true });
      expect(field.isTrickRoom).toBe(true);

      const copy = field.clone();
      expect(copy.isTrickRoom).toBe(true);
    });
  });

  describe('Side', () => {
    it('isStickyWebs', () => {
      const side = new Side({ isStickyWebs: true });
      expect(side.isStickyWebs).toBe(true);

      const copy = side.clone();
      expect(copy.isStickyWebs).toBe(true);
    });
  });

  describe('Gem damage', () => {
    it('uses a 50% gem boost for Run & Bun in generation 8', () => {
      const pidgeot = new Pokemon(8, 'Pidgeot-Mega', {
        level: 79,
        nature: 'Naive',
        ability: 'No Guard',
        item: 'Pidgeotite',
        ivs: { hp: 10, atk: 2, def: 20, spa: 31, spd: 11, spe: 16 },
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      });
      const ninetales = new Pokemon(8, 'Ninetales', {
        level: 78,
        nature: 'Timid',
        ability: 'Drought',
        item: 'Fire Gem',
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      });
      const result = calculate(
        8,
        ninetales,
        pidgeot,
        new Move(8, 'Flamethrower', { ability: ninetales.ability, item: ninetales.item }),
        new Field({ weather: 'Sun' }),
      );

      expect(result.range()).toEqual([211, 249]);
      expect(result.kochance().chance).toBeGreaterThan(0);
    });
  });

  describe('self-KO move damage', () => {
    const attacker = () => new Pokemon(8, 'Qwilfish', {
      level: 74,
      nature: 'Mild',
      ability: 'Intimidate',
      ivs: { hp: 6, atk: 26, def: 10, spa: 24, spd: 29, spe: 21 },
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    });
    const defender = (ability = 'Unseen Fist') => new Pokemon(8, 'Urshifu-Rapid-Strike', {
      level: 76,
      nature: 'Adamant',
      ability,
      evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    });

    it.each([
      ['Explosion', [181, 213]],
      ['Self-Destruct', [144, 170]],
      ['Misty Explosion', [154, 182]],
      ['Liquidation', [31, 37]],
    ] as const)('%s uses the appropriate defense in doubles', (name, range) => {
      const result = calculate(8, attacker(), defender(), new Move(8, name), new Field({ gameType: 'Doubles' }));
      expect(result.range()).toEqual(range);
    });

    it('combines the modifier with defense-boosting abilities', () => {
      const target = defender('Fur Coat');
      const result = calculate(8, attacker(), target, new Move(8, 'Explosion'), new Field({ gameType: 'Doubles' }));
      expect(result.range()).toEqual([90, 107]);
    });

    it('does not change Explosion in other generations', () => {
      const result = calculate(7, new Pokemon(7, 'Mew'), new Pokemon(7, 'Mew'), new Move(7, 'Explosion'));
      const halvedDefense = calculate(7, new Pokemon(7, 'Mew'), new Pokemon(7, 'Mew', { boosts: { def: -2 } }), new Move(7, 'Explosion'));
      expect(result.range()[1]).toBeLessThan(halvedDefense.range()[0]);
    });
  });
});