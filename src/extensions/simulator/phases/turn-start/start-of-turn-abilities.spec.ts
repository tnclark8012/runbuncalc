/* eslint-disable max-len */

import {
  Field
} from '@smogon/calc';
import { importTeam } from '../../helper';
import { BattleFieldState, CpuTrainer, PlayerTrainer, PokemonPosition } from '../../moveScoring.contracts';
import { expectCpuTeam, expectPlayerTeam, inGen } from '../../test-helper';
import { applyStartOfTurnAbilities } from './start-of-turn-abilities';

const RunAndBun = 8;
inGen(RunAndBun, ({gen, calculate, Pokemon, Move}) => {
  describe('Start of turn abilities', () => {
    it('Intimidate - first turn out', () => {
      let [Golurk, Flapple] = importTeam(`
Golurk @ Lum Berry
Level: 45
Jolly Nature
Ability: Iron Fist
- Earthquake
- Shadow Punch
- Hammer Arm
- Stealth Rock

Flapple @ Starf Berry
Level: 45
Hasty Nature
Ability: Gluttony
- Dragon Pulse
- Grav Apple
- Acrobatics
- Dragon Dance
`);
      let [Gyarados, Armaldo] = importTeam(`
Gyarados
Level: 91
Serious Nature
Ability: Intimidate
IVs: 24 HP / 24 Atk / 24 Def / 16 SpA / 29 SpD / 23 Spe
- Waterfall
- Ice Fang
- Crunch
- Scale Shot

Armaldo
Level: 91
Hardy Nature
Ability: Battle Armor
IVs: 24 HP / 10 Atk / 21 Def / 16 SpA / 28 SpD / 18 Spe
- Rapid Spin
- Leech Life
- Rock Blast
- Stone Edge
`);

      Gyarados = Gyarados.clone({ abilityOn: true });
      let state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(Gyarados, true), new PokemonPosition(Armaldo, true)], []),
        new CpuTrainer([new PokemonPosition(Golurk, true), new PokemonPosition(Flapple, true)], []),
        new Field({ gameType: 'Doubles' }),
      );
      const newState = applyStartOfTurnAbilities(state);

      let GyaradosAfter = Gyarados.clone({ abilityOn: false });
      let GolurkAfter = Golurk.clone({ boosts: { atk: -1 } });
      let FlappleAfter = Flapple.clone({ boosts: { atk: -1 } });
      expectPlayerTeam([{ pokemon: GyaradosAfter, firstTurnOut: true }, { pokemon: Armaldo, firstTurnOut: true }], [], newState);
      expectCpuTeam([{ pokemon: GolurkAfter, firstTurnOut: true }, { pokemon: FlappleAfter, firstTurnOut: true }], [], newState);
    });
    it('Download boosts the new state, not the original', () => {
      const [Porygon2, Mudsdale] = importTeam(`
Porygon2 @ Eviolite
Level: 42
Ability: Download
- Ice Beam

Mudsdale
Level: 42
Ability: Stamina
- High Horsepower
`);
      const state = new BattleFieldState(
        new PlayerTrainer([new PokemonPosition(Mudsdale, true)], []),
        new CpuTrainer([new PokemonPosition(Porygon2, true)], []),
        new Field(),
      );

      const newState = applyStartOfTurnAbilities(state);

      expect(newState.cpu.active[0].pokemon.boosts.spa).toBe(1);
      expect(state.cpu.active[0].pokemon.boosts.spa).toBe(0);
    });
  });
});