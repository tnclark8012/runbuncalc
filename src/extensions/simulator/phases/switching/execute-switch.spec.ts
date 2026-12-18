import { Field } from '@smogon/calc';
import { BattleFieldState, CpuTrainer, PlayerTrainer, PokemonPosition } from '../../moveScoring.contracts';
import { inGen } from '../../test-helper';
import { executeSwitch } from './execute-switch';

inGen(8, ({ Pokemon, Move }) => {
  describe('executeSwitch', () => {
    it('resets boosts and position volatiles while healing Regenerator on switch-out and re-entry', () => {
      const mienfoo = Pokemon('Mienfoo', {
        ability: 'Regenerator', curHP: 20, status: 'tox', toxicCounter: 4,
        boosts: { atk: 2, def: -1, spa: 3, spd: -2, spe: 4 }, item: 'Eviolite',
      });
      const reserve = Pokemon('Pikachu');
      const opponent = Pokemon('Bulbasaur');
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(mienfoo, false, {
          flinched: true, chargingMove: Move('Fly').name, invulnerable: true, lockedMove: Move('Outrage').name, turnsRemaining: 2,
        })], [reserve]),
        new CpuTrainer([new PokemonPosition(opponent)], []),
        new Field(),
      );

      const switched = executeSwitch(state, state.player, {
        type: 'switch', switchIn: reserve, target: { slot: 0 },
      }).outcome;
      const outgoing = switched.player.party[0];
      expect(Object.values(outgoing.boosts).every(boost => boost === 0)).toBe(true);
      expect(outgoing.curHP()).toBe(20 + Math.floor(mienfoo.maxHP() / 3));
      expect(outgoing.status).toBe('tox');
      expect(outgoing.toxicCounter).toBe(1);
      expect(outgoing.item).toBe('Eviolite');
      expect(state.player.active[0].pokemon.curHP()).toBe(20);
      expect(state.player.active[0].pokemon.boosts.atk).toBe(2);
      expect(state.player.active[0].volatileStatus?.flinched).toBe(true);

      const returned = executeSwitch(switched, switched.player, {
        type: 'switch', switchIn: outgoing, target: { slot: 0 },
      }).outcome.player.active[0];
      expect(returned.pokemon.equals(mienfoo)).toBe(true);
      expect(returned.pokemon.curHP()).toBe(outgoing.curHP());
      expect(Object.values(returned.pokemon.boosts).every(boost => boost === 0)).toBe(true);
      expect(returned.volatileStatus).toBeUndefined();
      expect(returned.firstTurnOut).toBe(true);
    });

    it('caps Regenerator healing at maximum HP for the CPU', () => {
      const outgoing = Pokemon('Mienfoo', { ability: 'Regenerator' });
      outgoing.originalCurHP = outgoing.maxHP() - 1;
      const reserve = Pokemon('Pikachu');
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(Pokemon('Bulbasaur'))], []),
        new CpuTrainer([new PokemonPosition(outgoing)], [reserve]),
        new Field(),
      );

      const result = executeSwitch(state, state.cpu, {
        type: 'switch', switchIn: reserve, target: { slot: 0 },
      }).outcome;
      expect(result.cpu.party[0].curHP()).toBe(outgoing.maxHP());
      expect(state.cpu.active[0].pokemon.curHP()).toBe(outgoing.maxHP() - 1);
    });

    it('cures Natural Cure status without changing HP', () => {
      const outgoing = Pokemon('Chansey', { ability: 'Natural Cure', curHP: 30, status: 'tox', toxicCounter: 5 });
      const reserve = Pokemon('Pikachu');
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(outgoing)], [reserve]),
        new CpuTrainer([new PokemonPosition(Pokemon('Bulbasaur'))], []),
        new Field(),
      );

      const result = executeSwitch(state, state.player, {
        type: 'switch', switchIn: reserve, target: { slot: 0 },
      }).outcome;
      expect(result.player.party[0].status).toBe('');
      expect(result.player.party[0].toxicCounter).toBe(0);
      expect(result.player.party[0].curHP()).toBe(30);
      expect(outgoing.status).toBe('tox');
    });

    it.each(['Regenerator', 'Natural Cure'])('does not activate %s for a fainted Pokémon', ability => {
      const outgoing = Pokemon('Mienfoo', { ability, curHP: 0, status: 'brn', boosts: { atk: 2 } });
      const reserve = Pokemon('Pikachu');
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(Pokemon('Bulbasaur'))], []),
        new CpuTrainer([new PokemonPosition(outgoing)], [reserve]),
        new Field(),
      );

      const result = executeSwitch(state, state.cpu, {
        type: 'switch', switchIn: reserve, target: { slot: 0 },
      }).outcome;
      expect(result.cpu.party[0].curHP()).toBe(0);
      expect(result.cpu.party[0].status).toBe('brn');
      expect(result.cpu.party[0].boosts.atk).toBe(0);
    });

    it('preserves HP and status without a switch-out ability', () => {
      const outgoing = Pokemon('Pikachu', { ability: 'Static', curHP: 20, status: 'par' });
      const reserve = Pokemon('Mienfoo');
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(outgoing)], [reserve]),
        new CpuTrainer([new PokemonPosition(Pokemon('Bulbasaur'))], []),
        new Field(),
      );

      const result = executeSwitch(state, state.player, {
        type: 'switch', switchIn: reserve, target: { slot: 0 },
      }).outcome;
      expect(result.player.party[0].curHP()).toBe(20);
      expect(result.player.party[0].status).toBe('par');
    });

    it('reverts Meloetta-Pirouette to its base forme on switch-out', () => {
      const outgoing = Pokemon('Meloetta-Pirouette', { curHP: 50 });
      const reserve = Pokemon('Mienfoo');
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(Pokemon('Bulbasaur'))], []),
        new CpuTrainer([new PokemonPosition(outgoing)], [reserve]),
        new Field(),
      );

      const result = executeSwitch(state, state.cpu, {
        type: 'switch', switchIn: reserve, target: { slot: 0 },
      }).outcome;
      expect(result.cpu.party[0].name).toBe('Meloetta');
      expect(result.cpu.party[0].equals(outgoing)).toBe(true);
      expect(result.cpu.party[0].curHP()).toBe(50);
    });
  });
});
