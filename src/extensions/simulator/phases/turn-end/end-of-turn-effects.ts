import { ActivePokemon, BattleFieldState, PokemonPosition } from "../../moveScoring.contracts";
import { applyBoost, damagePokemonWithPercentageOfMaxHp } from "../../utils";
import { visitActivePokemonInSpeedOrder } from "../../battle-field-state-visitor";
import { canBePutToSleep } from "../../moveScoring";
import { PossibleBattleFieldState } from "../../turn-state";
import { consumeBerryAfterHit } from "../battle/execute-move";

export function applyEndOfTurnYawnEffects(state: BattleFieldState): PossibleBattleFieldState[] {
  let outcomes: PossibleBattleFieldState[] = [
    { type: 'possible', probability: 1, state: state.clone(), history: [] }
  ];

  for (const trainer of [state.player, state.cpu]) {
    for (let slot = 0; slot < trainer.active.length; slot++) {
      outcomes = outcomes.flatMap(outcome => {
        const position = outcome.state.getTrainer(trainer).active[slot];
        const turns = position.volatileStatus?.drowsyTurnsRemaining;
        if (!turns) return [outcome];
        if (turns > 1) {
          position.volatileStatus!.drowsyTurnsRemaining = turns - 1;
          return [outcome];
        }

        delete position.volatileStatus!.drowsyTurnsRemaining;
        if (position.pokemon.curHP() <= 0 || !canBePutToSleep(position.pokemon, outcome.state.field)) {
          return [outcome];
        }
        position.pokemon.status = 'slp';
        if (position.pokemon.hasItem('Lum Berry', 'Chesto Berry')) {
          const hp = consumeBerryAfterHit(position.pokemon, position.pokemon.curHP());
          position.pokemon = position.pokemon.clone({ curHP: hp });
        }
        if (!position.pokemon.status) {
          position.volatileStatus!.berryConsumed = true;
          return [outcome];
        }

        return [1, 2, 3].map(sleepTurnsRemaining => {
          const nextState = outcome.state.clone();
          nextState.getTrainer(trainer).active[slot].volatileStatus!.sleepTurnsRemaining = sleepTurnsRemaining;
          return { ...outcome, state: nextState, probability: outcome.probability / 3 };
        });
      });
    }
  }
  return outcomes;
}

export function applyEndOfTurnEffects(state: BattleFieldState): BattleFieldState {
  state = state.clone();

  visitActivePokemonInSpeedOrder(state, {
    visitActivePokemon(state, pokemon, field) {
      state = applyEndOfTurnEffect(state, pokemon);
    },
  });

  return state;
}

type Participant  = { self: PokemonPosition, ally?: PokemonPosition, opponents?: PokemonPosition[] };
export function applyEndOfTurnEffect(state: BattleFieldState, pokemon: PokemonPosition): BattleFieldState {
  state = state.clone();
  let participant: Participant;
  if (state.player.getActivePokemon(pokemon.pokemon)) {
    participant = { self: pokemon, ally: state.player.active.find(p => !p.pokemon.equals(pokemon.pokemon)), opponents: state.cpu.active };
  }
  else {
    participant = { self: pokemon, ally: state.cpu.active.find(p => !p.pokemon.equals(pokemon.pokemon)), opponents: state.player.active };
  }
    
  applyEffectToField(participant.self, state);
  applyEffectToSelf(participant.self, participant.opponents!);
  participant.opponents?.forEach(opponent => applyEffectToTarget(participant.self, opponent));
  return state;
}

function applyEffectToSelf(source: ActivePokemon, opponents: ActivePokemon[]): void {
  switch(source.pokemon.status) {
    case 'brn':
      damagePokemonWithPercentageOfMaxHp(source.pokemon, 1/16);
      break;
    case 'psn':
      damagePokemonWithPercentageOfMaxHp(source.pokemon, 1/8);
      break;
    case 'tox':
      damagePokemonWithPercentageOfMaxHp(source.pokemon, source.pokemon.toxicCounter/16);
      source.pokemon.toxicCounter++;
      break;
  }
}

function applyEffectToTarget(source: ActivePokemon, target: ActivePokemon): void {
  
}

function applyEffectToField(source: ActivePokemon, state: BattleFieldState): void {
  
}