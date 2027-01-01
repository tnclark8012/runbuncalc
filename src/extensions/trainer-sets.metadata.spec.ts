import { getTrainerIndexByTrainerName } from './trainer-sets';
import {
  getSnapshotHealingAvailability,
  getTrainerHealingAvailability,
  getTrainerMetadata,
  resolveNextRequiredCalculatorTrainer,
} from './trainer-sets.metadata';
import type { TrainerNames } from './trainer-sets.data';
import type { RunAndBunProgress } from '../exporter/run-and-bun/progress';
import { OPTIONAL_ROUTE_TRAINERS } from './trainer-progress.data';

describe('trainer healing availability', () => {
  it('marks doubles partners as optional route trainers', () => {
    expect(OPTIONAL_ROUTE_TRAINERS).toEqual(expect.arrayContaining([
      'Trainer Chelle Mt Pyre',
      'Trainer Steven Space Center',
    ]));
  });

  it.each<[TrainerNames, TrainerNames, boolean]>([
    ['Team Aqua Grunt Museum #1', 'Team Aqua Grunt Museum #2', true],
    ['Winstrate Victor', 'Winstrate Vicky', true],
    ['Team Aqua Grunt Mt Pyre #1', 'Team Aqua Grunt Mt Pyre #2', true],
    ['Leader Tate', 'Leader Liza', true],
    ['Team Magma Grunt Space Center #5', 'Team Magma Grunt Space Center #7', true],
    ['Lady Brianna', 'Lass Pearl', true],
    ['Pokémaniac Steve', 'Collector Hector', false],
    ['Triathlete Julio', 'Picnicker Diana', false],
    ['Cool Trainer Gerald', 'Kindler Axle', false],
    ['Psychic Kayla', 'Team Aqua Grunt Mt Pyre #2', false],
    ['Team Aqua Grunt Seafloor Cavern #3', 'Team Aqua Grunt Seafloor Cavern #4', false],
    ['Lass Andrea & Connie', 'Beauty Bridget', false],
  ])('annotates both endpoints of %s through %s', (start, end, consecutive) => {
    for (const trainer of [start, end]) {
      const metadata = getTrainerMetadata(trainer)!;
      expect(metadata.gauntlets).toEqual(expect.arrayContaining([
        expect.objectContaining({ startingTrainerName: start, endingTrainerName: end, consecutive }),
      ]));
      expect(metadata.healing?.pokecenter).toBe('unavailable');
      if (consecutive) expect(metadata.healing?.healing).toBe('unavailable');
      expect(getTrainerHealingAvailability(trainer)).toEqual(metadata.healing);
      expect(getTrainerHealingAvailability(getTrainerIndexByTrainerName(trainer))).toEqual(metadata.healing);
    }
  });

  describe('bounded snapshot trainer resolution', () => {
    const first32Defeated = [
      318, 615, 333, 603, 319, 696, 114, 10, 339, 340, 698, 57, 491, 490, 64, 697,
      334, 20, 21, 426, 572, 573, 574, 179, 425, 266, 616, 621, 136, 337, 483, 604,
    ];

    function progress(defeatedTrainerIds: number[] = [], rivalBranch: RunAndBunProgress['rivalBranch'] = null): RunAndBunProgress {
      return { defeatedTrainerIds, rivalBranch, battleActivity: 'outside-battle', battleTypeFlagsRaw: 0xC, opponentTrainerIdA: null };
    }

    it('does not skip an earlier unbeaten encounter after later gym or same-named rematch victories', () => {
      expect(resolveNextRequiredCalculatorTrainer(progress([265, 266, 320, 321, 571, 328, 329]))).toEqual({
        status: 'resolved',
        trainerName: 'Youngster Calvin',
        trainerIndex: 0,
        gameTrainerId: 318,
        basis: 'documented-main-route-order',
      });
    });

    it('resolves documented order, ignoring unused/rematch flags and later gym wins', () => {
      const facts = progress([...first32Defeated, 265, 320, 321, 571]);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Youngster Joey', trainerIndex: 32, gameTrainerId: 322,
      });
      facts.defeatedTrainerIds.push(322);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Lass Janice', trainerIndex: 33, gameTrainerId: 605,
        basis: 'documented-main-route-order',
      });
      facts.defeatedTrainerIds.push(605);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Rich Boy Dawson', trainerIndex: 34, gameTrainerId: 694,
      });
    });

    it('requires both paired-opponent flags and stops on a partially completed combined encounter', () => {
      const facts = progress([...first32Defeated, 322, 605, 694]);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'School Kid Jerry & Johnson', trainerIndex: 35, gameTrainerId: 273,
      });
      facts.defeatedTrainerIds.push(754);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toEqual({
        status: 'unknown', reason: expect.stringContaining('only partially completed'),
      });
      facts.defeatedTrainerIds.push(273);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Bug Catcher Jose', trainerIndex: 36, gameTrainerId: 617,
      });
    });

    it('returns unknown at Cycling Road without a valid rival branch even when later trainer flags are set', () => {
      expect(resolveNextRequiredCalculatorTrainer(progress(Array.from({ length: 864 }, (_, id) => id)))).toEqual({
        status: 'unknown',
        reason: expect.stringContaining("the save's rival branch is unknown"),
      });
    });

    it.each<[0 | 1 | 2, 0 | 1, TrainerNames, number]>([
      [0, 0, 'Trainer Rival Cycling Road Blaziken', 533],
      [1, 1, 'Trainer Rival Cycling Road Swampert', 527],
      [2, 0, 'Trainer Rival Cycling Road Sceptile', 530],
    ])('selects only the Cycling Road team for starter choice %i and player gender %i', (starterChoice, playerGender, trainerName, gameTrainerId) => {
      const facts = progress(
        Array.from({ length: 864 }, (_, id) => id).filter(id => id !== gameTrainerId && id !== 302 && id !== 699),
        { starterChoice, playerGender },
      );
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName, trainerIndex: getTrainerIndexByTrainerName(trainerName), gameTrainerId,
      });
      facts.defeatedTrainerIds = facts.defeatedTrainerIds.filter(id => ![521, 524, 527, 530, 533, 536].includes(id));
      facts.defeatedTrainerIds.push(gameTrainerId);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Pokéfan Isabel & Kaleb', gameTrainerId: 302,
      });
    });

    it('advances past Expert Nancy and the Lavaridge section up to the next unmapped encounter', () => {
      const facts = progress(Array.from({ length: 864 }, (_, id) => id).filter(id => id !== 679 && id !== 204), { starterChoice: 0, playerGender: 0 });
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Sr. And Jr. Tyra And Ivy', gameTrainerId: 679,
      });
      facts.defeatedTrainerIds.push(679);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Kindler Jace', gameTrainerId: 204,
      });
      facts.defeatedTrainerIds.push(204);
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'unknown', reason: expect.stringContaining('Aqua Leader Archie Mt Pyre'),
      });
    });

    it('can resolve the final supported pre-rival stage after the paired encounters and Mega boss', () => {
      const facts = progress(Array.from({ length: 864 }, (_, id) => id).filter(id => id !== 359));
      expect(resolveNextRequiredCalculatorTrainer(facts)).toMatchObject({
        status: 'resolved', trainerName: 'Triathlete Jasmine', trainerIndex: 71, gameTrainerId: 359,
      });
    });

    it('skips the optional Mega double battles in documented-route progression', () => {
      const optionalBattleTrainerIds = new Set([738, 737, 741, 740, 547, 418]);
      const facts = progress(
        Array.from({ length: 864 }, (_, id) => id).filter(id => !optionalBattleTrainerIds.has(id)),
        { starterChoice: 0, playerGender: 0 },
      );

      expect(resolveNextRequiredCalculatorTrainer(facts)).toEqual({
        status: 'unknown',
        reason: expect.stringContaining('Aqua Leader Archie Mt Pyre'),
      });
    });

    it('blocks preparation conservatively only while a documented consecutive group has an unfinished prefix', () => {
      expect(getSnapshotHealingAvailability(progress([20]))).toMatchObject({
        healing: 'unavailable', pokecenter: 'unavailable', gauntlet: 'unfinished',
        reason: expect.stringContaining('Current location and entry/exit are not proven'),
      });
      for (const flags of [[], [21], [20, 21]]) {
        expect(getSnapshotHealingAvailability(progress(flags))).toMatchObject({
          healing: 'unknown', pokecenter: 'unknown', gauntlet: 'unknown',
        });
      }
    });

    it('combines nested gauntlet evidence without forbidding other healing in a PokéCenter-only segment', () => {
      expect(getSnapshotHealingAvailability(progress([247]))).toMatchObject({
        healing: 'unknown', pokecenter: 'unavailable', gauntlet: 'unfinished',
      });
      const nested = getSnapshotHealingAvailability(progress([247, 31, 857]));
      expect(nested).toMatchObject({
        healing: 'unavailable', pokecenter: 'unavailable', gauntlet: 'unfinished',
      });
      expect(nested.reason).toContain('Psychic Kayla through Team Aqua Grunt Mt Pyre #2');
      expect(nested.reason).toContain('Team Aqua Grunt Mt Pyre #1 through Team Aqua Grunt Mt Pyre #2');
      expect(getSnapshotHealingAvailability(progress([247, 31, 857, 858])).gauntlet).toBe('unknown');
      expect(getSnapshotHealingAvailability(progress([247, 858])).gauntlet).toBe('unknown');
    });

    it('does not infer an unfinished group from a partially defeated pair or extend it after the last victory', () => {
      expect(getSnapshotHealingAvailability(progress([613])).gauntlet).toBe('unknown');
      expect(getSnapshotHealingAvailability(progress([613, 128]))).toMatchObject({
        healing: 'unknown', pokecenter: 'unavailable', gauntlet: 'unfinished',
      });
      expect(getSnapshotHealingAvailability(progress([613, 128, 129])).gauntlet).toBe('unknown');
    });

    it('does not confuse next-trainer planning restrictions with actual overworld gauntlet access', () => {
      const facts = progress();
      expect(getTrainerHealingAvailability('Team Aqua Grunt Museum #2').pokecenter).toBe('unavailable');
      expect(getSnapshotHealingAvailability(facts)).toMatchObject({
        healing: 'unknown', pokecenter: 'unknown', gauntlet: 'unknown',
      });
      facts.battleActivity = 'in-battle';
      facts.opponentTrainerIdA = 21;
      expect(getSnapshotHealingAvailability(facts)).toMatchObject({
        healing: 'unknown', pokecenter: 'unavailable', gauntlet: 'unknown',
      });
    });
  });

  it('does not extend Seafloor restrictions to the preceding or following grunt', () => {
    expect(getTrainerHealingAvailability('Team Aqua Grunt Seafloor Cavern #2').pokecenter).toBe('unknown');
    expect(getTrainerHealingAvailability('Team Aqua Grunt Seafloor Cavern #3')).toMatchObject({
      healing: 'unknown', pokecenter: 'unavailable',
    });
    expect(getTrainerHealingAvailability('Team Aqua Grunt Seafloor Cavern #4')).toMatchObject({
      healing: 'unknown', pokecenter: 'unavailable',
    });
    expect(getTrainerHealingAvailability('Team Aqua Grunt Seafloor Cavern #5').pokecenter).toBe('unknown');
    expect(getTrainerMetadata('Team Aqua Grunt Seafloor Cavern #3')?.fieldState?.cpuSide?.isAuroraVeil).toBe(true);
  });

  it('forces rain for trainers in the Route 120 rain section', () => {
    for (const trainer of ['Bird Keeper Colin', 'Ranger Lorenzo', 'Ruin Maniac Chip', 'Ninja Boy Riley'] as TrainerNames[]) {
      expect(getTrainerMetadata(trainer)?.fieldState?.weather).toBe('Rain');
    }
    expect(getTrainerMetadata('Leader Winona')?.fieldState?.weather).toBeUndefined();
    expect(getTrainerMetadata('Bug Maniac Jeffrey')?.fieldState?.weather).toBeUndefined();
    expect(getTrainerMetadata('Cool Trainer Tammy & Cale')?.fieldState?.weather).toBeUndefined();
  });

  it('limits the Space Center consecutive segment to grunts 5 through 7', () => {
    const start = getTrainerIndexByTrainerName('Team Magma Grunt Space Center #5');
    const end = getTrainerIndexByTrainerName('Team Magma Grunt Space Center #7');
    expect(getTrainerHealingAvailability(start - 1).healing).toBe('unknown');
    expect(getTrainerHealingAvailability('Team Magma Grunt Space Center #6').healing).toBe('unavailable');
    expect(getTrainerHealingAvailability(end + 1).healing).toBe('unknown');
    expect(getTrainerHealingAvailability(' Team Magma Grunt Space Center #6 ').healing).toBe('unavailable');
  });

  it('preserves both nested Mt Pyre groups and their different restrictions', () => {
    expect(getTrainerHealingAvailability('Psychic Kayla')).toMatchObject({
      healing: 'unknown', pokecenter: 'unavailable',
    });
    for (const [offset, trainer] of ['Team Aqua Grunt Mt Pyre #1', 'Team Aqua Grunt Mt Pyre #2'].entries()) {
      const metadata = getTrainerMetadata(trainer as TrainerNames)!;
      expect(metadata.gauntlets).toHaveLength(2);
      expect(metadata.gauntlets).toEqual(expect.arrayContaining([
        expect.objectContaining({ startingTrainerName: 'Team Aqua Grunt Mt Pyre #1', index: offset, size: 2, consecutive: true }),
        expect.objectContaining({ startingTrainerName: 'Psychic Kayla', index: offset + 2, size: 4, consecutive: false }),
      ]));
      expect(metadata.gauntlet?.consecutive).toBe(true);
      expect(metadata.healing).toMatchObject({ healing: 'unavailable', pokecenter: 'unavailable' });
      expect(metadata.healing?.reason).toContain('No healing between consecutive battles');
      expect(metadata.healing?.reason).toContain('No PokéCenter access');
    }
    expect(getTrainerHealingAvailability('Team Aqua Grunt Mt Pyre #3').pokecenter).toBe('unknown');
  });

  it.each(['Unknown Trainer', 'Youngster Calvin', -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER])(
    'does not invent healing access for unannotated or invalid trainer %s', trainer => {
      expect(getTrainerHealingAvailability(trainer)).toEqual({
        healing: 'unknown',
        pokecenter: 'unknown',
        reason: expect.stringContaining('access is unverified'),
      });
    },
  );
});
