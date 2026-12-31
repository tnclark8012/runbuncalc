import type { Field, Move, Pokemon, Result } from '@smogon/calc';

declare global {
  var cntrlIsPressed: boolean;
  var nextTrainerId: number;
  var CURRENT_TRAINER: string | undefined;
  /** The current trainer's party, formatted like `[45]Mienfoo (Tuber Hailey)`. */
  var CURRENT_TRAINER_POKS: string[] | undefined;
  /**
   * dist\js\shared_controls.js
   */
  function createPokemon(pokeInfo: JQuery<HTMLElement> | string | null): Pokemon;
  function createField(): Field;
  function checkStatBoost(p1: Pokemon, p2: Pokemon): void;
  
  interface DamageRange {
			move: Move,
			lowestRoll: number,
			highestRoll: number,
  }

  function getDamageRanges(results: Result[]): DamageRange[];

  function updateDex(customSets: any): void;
  function selectFirstMon(): void;
  function selectTrainer(index: number): false | void;
}