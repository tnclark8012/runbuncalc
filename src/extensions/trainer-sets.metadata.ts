import { getTrainerIndexByTrainerName, getTrainerNameByTrainerIndex } from "./trainer-sets";
import type { TrainerNames } from "./trainer-sets.data";
import type { FieldState } from "./ux/store/fieldSlice";
import type { RunAndBunProgress } from "../exporter/run-and-bun/progress";
import { OPTIONAL_ROUTE_TRAINERS, RIVAL_STAGES, VERIFIED_TRAINER_IDS } from "./trainer-progress.data";

const optionalRouteTrainers = new Set<string>(OPTIONAL_ROUTE_TRAINERS);

export interface TrainerGauntlet {
  startingTrainerName: TrainerNames;
  endingTrainerName: TrainerNames;
  index: number;
  size: number;
  consecutive: boolean;
}

/** Planning restrictions between battles within a gauntlet, not observed overworld access. */
export interface TrainerHealingAvailability {
  healing: 'unavailable' | 'unknown';
  pokecenter: 'unavailable' | 'unknown';
  reason: string;
}

export interface TrainerMetadata {
  fieldState?: Partial<FieldState>;
  /** Primary group for existing consumers; consecutive groups take precedence. */
  gauntlet?: TrainerGauntlet;
  gauntlets?: TrainerGauntlet[];
  healing?: TrainerHealingAvailability;
  progress?: {
    /** Primary ROM record; combined encounters require every gameTrainerIds flag. */
    gameTrainerId: number;
    gameTrainerIds: readonly number[];
    mainRouteOrder: number;
  };
}

export interface CalculatorTrainerCandidate {
  trainerName: TrainerNames;
  /** Ordinal calculator trainer index, NOT the Pokemon-set index used by selectTrainer. */
  trainerIndex: number;
  /** Primary ROM record for this encounter, not its calculator index. */
  gameTrainerId: number;
  basis: 'documented-main-route-order';
}

export type NextRequiredCalculatorTrainer =
  | ({ status: 'resolved' } & CalculatorTrainerCandidate)
  | { status: 'unknown'; reason: string };

/** Resolves the documented planning route, not mechanically unavoidable story gates. */
export function resolveNextRequiredCalculatorTrainer(progress: RunAndBunProgress): NextRequiredCalculatorTrainer {
  const defeated = new Set(progress.defeatedTrainerIds);
  for (let trainerIndex = 0; ; trainerIndex++) {
    const trainerName = getTrainerNameByTrainerIndex(trainerIndex);
    if (!trainerName) {
      return { status: 'unknown', reason: 'No further verified documented-route encounter.' };
    }
    if (optionalRouteTrainers.has(trainerName)) continue;
    const rivalStage = RIVAL_STAGES.find(stage => stage.some(variant => variant.trainerName === trainerName));
    let gameTrainerIds: readonly number[] | undefined;
    if (rivalStage) {
      if (!progress.rivalBranch) {
        return { status: 'unknown', reason: `Documented-route progression stops at ${trainerName}: the save's rival branch is unknown.` };
      }
      const { starterChoice, playerGender } = progress.rivalBranch;
      const variant = rivalStage[starterChoice];
      if (variant.trainerName !== trainerName) continue;
      gameTrainerIds = [variant.gameTrainerIds[playerGender]];
    } else {
      gameTrainerIds = getTrainerMetadata(trainerName)?.progress?.gameTrainerIds;
    }
    if (!gameTrainerIds) {
      return {
        status: 'unknown',
        reason: `Documented-route progression stops at ${trainerName}: its mapping or applicable branch is unverified.`,
      };
    }
    const completed = gameTrainerIds.filter(id => defeated.has(id)).length;
    if (completed > 0 && completed < gameTrainerIds.length) {
      return { status: 'unknown', reason: `The combined encounter ${trainerName} is only partially completed.` };
    }
    if (completed === 0) {
      return {
        status: 'resolved',
        trainerName,
        trainerIndex,
        gameTrainerId: gameTrainerIds[0],
        basis: 'documented-main-route-order',
      };
    }
  }
}

/** Conservative unfinished-group evidence is not proof of the player's current location. */
export function getSnapshotHealingAvailability(progress: RunAndBunProgress): TrainerHealingAvailability & { gauntlet: 'unfinished' | 'unknown' } {
  if (trainerMetadataMap.size === 0) initializeTrainerMetadata();
  const defeated = new Set(progress.defeatedTrainerIds);
  const unfinished: TrainerGauntlet[] = [];
  for (const metadata of trainerMetadataMap.values()) {
    for (const group of metadata.gauntlets ?? []) {
      if (group.index !== 0) continue;
      const start = getTrainerIndexByTrainerName(group.startingTrainerName);
      const members = Array.from({ length: group.size }, (_, offset) =>
        getTrainerMetadata(getTrainerNameByTrainerIndex(start + offset))?.progress?.gameTrainerIds);
      // An unknown member, partially beaten pair, or out-of-order pattern cannot establish this group.
      if (members.some(ids => !ids || (ids.some(id => defeated.has(id)) && !ids.every(id => defeated.has(id))))) continue;
      const completed = members.map(ids => ids!.every(id => defeated.has(id)));
      const firstUnbeaten = completed.indexOf(false);
      if (firstUnbeaten > 0 && completed.slice(firstUnbeaten).every(value => !value)) unfinished.push(group);
    }
  }
  if (unfinished.length > 0) {
    return {
      healing: unfinished.some(group => group.consecutive) ? 'unavailable' : 'unknown',
      pokecenter: 'unavailable',
      gauntlet: 'unfinished',
      reason: `Conservative restriction: defeated flags leave an unfinished documented gauntlet (${unfinished.map(group =>
        `${group.startingTrainerName} through ${group.endingTrainerName}`).join('; ')}). Current location and entry/exit are not proven.`,
    };
  }
  return {
    healing: 'unknown',
    pokecenter: progress.battleActivity === 'in-battle' ? 'unavailable' : 'unknown',
    gauntlet: 'unknown',
    reason: progress.battleActivity === 'in-battle'
      ? 'An active battle prevents PokéCenter preparation; combat healing and actual gauntlet membership are not inferred.'
      : 'Actual gauntlet entry/exit and overworld healing access are not decoded; the next trainer does not establish access.',
  };
}

export function getSnapshotPokecenterBlockedReason(progress: RunAndBunProgress, trainerName: TrainerNames): string | null {
  const snapshotHealing = getSnapshotHealingAvailability(progress);
  if (snapshotHealing.pokecenter === 'unavailable') return snapshotHealing.reason;

  const blockedGroups = getTrainerMetadata(trainerName)?.gauntlets?.filter(group => {
    const firstTrainerIds = getTrainerMetadata(group.startingTrainerName)?.progress?.gameTrainerIds;
    return !firstTrainerIds || firstTrainerIds.some(id => progress.defeatedTrainerIds.includes(id));
  });
  return blockedGroups?.length ? blockedGroups.map(describeGauntletHealingRestriction).join(' ') : null;
}

export function getTrainerMetadata(trainerName: TrainerNames): TrainerMetadata | undefined {
  if (trainerMetadataMap.size === 0) {
    initializeTrainerMetadata();
  }

  return trainerMetadataMap.get(trainerName);
}

export function getTrainerHealingAvailability(trainer: string | number): TrainerHealingAvailability {
  const trainerName = typeof trainer === 'number'
    ? Number.isInteger(trainer) && trainer >= 0 ? getTrainerNameByTrainerIndex(trainer) : undefined
    : trainer.trim();
  const metadata = trainerName ? getTrainerMetadata(trainerName as TrainerNames) : undefined;
  return metadata?.healing ?? {
    healing: 'unknown',
    pokecenter: 'unknown',
    reason: 'No documented gauntlet healing restriction for this trainer; access is unverified.',
  };
}

const trainerMetadataMap: Map<string, TrainerMetadata> = new Map();
function initializeTrainerMetadata() {
  Object.entries(VERIFIED_TRAINER_IDS).forEach(([trainerName, gameTrainerIds]) => {
    trainerMetadataMap.set(trainerName, {
      progress: { gameTrainerId: gameTrainerIds[0], gameTrainerIds, mainRouteOrder: getTrainerIndexByTrainerName(trainerName as TrainerNames) },
    });
  });
  createFieldForTrainers({ weather: 'Sand'}, 'Picnicker Irene', 'Camper Drew');
  createFieldForTrainers({ weather: 'Rain'}, 'Bug Maniac Taylor', 'Parasol Lady Koko');
  createFieldForTrainers({ weather: 'Rain', terrain: 'Electric' }, 'Trainer Rival Bridge Sceptile', 'Ninja Boy Gren');
  // Route 120 (South) rain section; Bug Maniac Jeffrey stands past the rain boundary.
  createFieldForTrainers({ weather: 'Rain' }, 'Bird Keeper Colin', 'Ranger Lorenzo');
  createFieldForTrainers({ weather: 'Rain' }, 'Ruin Maniac Chip', 'Ninja Boy Riley');
  createFieldForTrainers({ cpuSide: { isTailwind: true, isAuroraVeil: false, isLightScreen: false, isReflect: false, isSR: false, spikes: 0 } }, 'Team Aqua Grunt Mt Pyre #3', 'Aqua Leader Archie Mt Pyre');
  createFieldForTrainers({ cpuSide: { isTailwind: false, isAuroraVeil: true, isLightScreen: false, isReflect: false, isSR: false, spikes: 0 } }, 'Team Aqua Grunt Seafloor Cavern #1', 'Aqua Admin ShellySeafloorCavern');

  // Eratic weather
  createFieldForTrainers({ weather: 'Sun' }, 'Swimmer♂ Reed', 'Triathlete Chase & Allison');
  createFieldForTrainers({ weather: 'Rain' }, 'Swimmer♀ Tisha');
  createFieldForTrainers({ weather: 'Rain', terrain: 'Electric' }, 'Swimmer♂ Clarence');
  createFieldForTrainers({ weather: 'Rain' }, 'Swimmer♂ Rodney', 'Swimmer♀ Katie');
  createFieldForTrainers({ weather: 'Sun' }, 'Swimmer♂ Zappator', 'Sis And Bro Reli And Ian');
  createFieldForTrainers({ weather: 'Rain' }, 'Swimmer♂ Herman');

  // Trainer Battles.txt boundaries and evidence: docs/research/trainer-progress.md, section 4.
  markGauntlet('Team Aqua Grunt Museum #1', 'Team Aqua Grunt Museum #2', true);
  markGauntlet('Winstrate Victor', 'Winstrate Vicky', true);
  markGauntlet('Team Aqua Grunt Mt Pyre #1', 'Team Aqua Grunt Mt Pyre #2', true);
  markGauntlet('Leader Tate', 'Leader Liza', true);
  markGauntlet('Team Magma Grunt Space Center #5', 'Team Magma Grunt Space Center #7', true);
  markGauntlet('Lady Brianna', 'Lass Pearl', true);

  markGauntlet('Pokémaniac Steve', 'Collector Hector');
  markGauntlet('Triathlete Julio', 'Picnicker Diana');
  markGauntlet('Cool Trainer Gerald', 'Kindler Axle');
  markGauntlet('Psychic Kayla', 'Team Aqua Grunt Mt Pyre #2');
  markGauntlet('Team Aqua Grunt Seafloor Cavern #3', 'Team Aqua Grunt Seafloor Cavern #4');
  markGauntlet('Lass Andrea & Connie', 'Beauty Bridget');
}

function describeGauntletHealingRestriction(group: TrainerGauntlet): string {
  return group.consecutive
    ? `No healing between consecutive battles from ${group.startingTrainerName} through ${group.endingTrainerName}.`
    : `No PokéCenter access between battles from ${group.startingTrainerName} through ${group.endingTrainerName}.`;
}

function markGauntlet(startingTrainerName: TrainerNames, endingTrainerName: TrainerNames, consecutive = false): void {
  const startingIndex = getTrainerIndexByTrainerName(startingTrainerName);
  const endingIndex = getTrainerIndexByTrainerName(endingTrainerName);
  if (startingIndex < 0 || endingIndex < startingIndex) {
    throw new Error(`Invalid trainer gauntlet: ${startingTrainerName} through ${endingTrainerName}.`);
  }
  const size = endingIndex - startingIndex + 1;

  for (let i = startingIndex; i <= endingIndex; i++) {
    const trainerName = getTrainerNameByTrainerIndex(i);
    const existingMetadata = trainerMetadataMap.get(trainerName) || {};
    const gauntlet: TrainerGauntlet = {
      startingTrainerName, endingTrainerName, index: i - startingIndex, size, consecutive,
    };
    const gauntlets = [...(existingMetadata.gauntlets ?? []), gauntlet];
    trainerMetadataMap.set(trainerName, {
      ...existingMetadata,
      gauntlet: existingMetadata.gauntlet?.consecutive ? existingMetadata.gauntlet : gauntlet,
      gauntlets,
      healing: {
        healing: gauntlets.some(group => group.consecutive) ? 'unavailable' : 'unknown',
        pokecenter: 'unavailable',
        reason: gauntlets.map(describeGauntletHealingRestriction).join(' '),
      },
    });
  }
}
function createFieldForTrainers(field: Partial<FieldState>, startingTrainerName: TrainerNames, endingTrainerName?: TrainerNames): void {
  let startingIndex = getTrainerIndexByTrainerName(startingTrainerName);
  let endingIndex = endingTrainerName ? getTrainerIndexByTrainerName(endingTrainerName) : startingIndex;
  for (let i = startingIndex; i <= endingIndex; i++) {
    const trainerName = getTrainerNameByTrainerIndex(i);
    trainerMetadataMap.set(trainerName, { ...trainerMetadataMap.get(trainerName), fieldState: field });
  }
}