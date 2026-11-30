import { Field, Pokemon } from '@smogon/calc';
import { Generation } from '@smogon/calc/dist/data/interface';
import { BattleFieldState } from '../simulator/moveScoring.contracts';
import { BattleSimulator } from '../simulator/simulator';
import { curHPPercentage } from '../simulator/utils';

export type SpeedTier = 'F' | 'S' | 'T';

export enum MatchupResultCode {
	/** Switch OHKO */
	SwitchAndGetOneHitKO = 'switch-ohko',
	/** Can switch in and 1v1 */
	OneVOne = '1v1',
	/** Can 1v1 if switching in on the right move */
	OneVOne_Pivot = '1v1-pivot',
	GetsOneHitKO = 'ohkos',
	GetsOneHitKOd = 'ohkod',
	MaybeGetsOneHitKO = 'maybe-ohkos',
	MaybeGetsOneHitKOd = 'maybe-ohkod',
	MutualOneHitKOs = 'mutual-ohko',
	MutualMaybeOneHitKOs = 'mutual-maybe-ohko',
	GetsOneHitKO_MaybeGetsOneHitKOd = 'ohkos-maybe-ohkod',
	MaybeGetsOneHitKO_GetsOneHitKOd = 'maybe-ohko-ohkod',
	SafeOneVOne = 'safe-1v1',
	SwitchAndFastKO = 'switch-ohko-fast',
	Neutral = 'neutral',
}

export interface CalculationColor {
	speed: SpeedTier;
	code: MatchupResultCode;
	playerWon: boolean;
	finalState: BattleFieldState;
}

export interface GradeMatchupOptions {
	/** The CPU Pokemon leads its party, so the player starts the battle out instead of switching in. */
	cpuIsLead?: boolean;
}

export function gradeMatchup(gen: Generation, player: Pokemon, cpu: Pokemon, field: Field, options: GradeMatchupOptions = {}): CalculationColor {
	const playerSpeed = player.stats.spe;
	const cpuSpeed = cpu.stats.spe;
	const speed: SpeedTier = playerSpeed > cpuSpeed ? 'F' : playerSpeed < cpuSpeed ? 'S' : 'T';

	const playerSwitchingIn = !options.cpuIsLead;
	const simulator = new BattleSimulator(gen, withGutsActivated(player), cpu.clone(), field);
	const result = simulator.getResult({ playerSwitchingIn });
	const playerWon = result.winner.equals(player);
	// Switching in only gives the CPU a free hit, so only later turns are contested.
	const contestedTurns = playerSwitchingIn ? result.turnOutcomes.slice(1) : result.turnOutcomes;

	let code: MatchupResultCode;
	if (contestedTurns.length <= 1) {
		if (!playerWon)
			code = MatchupResultCode.GetsOneHitKOd;
		else
			code = contestedTurns[0]?.actions[0]?.attacker.equals(player) ? MatchupResultCode.SwitchAndFastKO : MatchupResultCode.SwitchAndGetOneHitKO;
	}
	else {
		code = playerWon ? MatchupResultCode.SafeOneVOne : MatchupResultCode.Neutral;
	}

	return { speed, code, playerWon, finalState: result.turnOutcomes.at(-1)!.endOfTurnState };
}

/** Guts users are assumed to be burned (e.g. via Flame Orb) so their boosted Attack is reflected. */
function withGutsActivated(player: Pokemon): Pokemon {
	const clone = player.clone();
	if (clone.hasAbility('Guts') && !clone.status)
		clone.status = 'brn';
	return clone;
}

/**
 * Wins are ranked by the player's remaining HP. If every matchup is a loss,
 * the best is the one that leaves the CPU with the least HP.
 */
export function getBestResult<T extends CalculationColor>(results: T[]): T | undefined {
	const wins = results.filter(r => r.playerWon);
	if (wins.length)
		return maxBy(wins, r => curHPPercentage(r.finalState.player.active[0].pokemon));
	return maxBy(results, r => -curHPPercentage(r.finalState.cpu.active[0].pokemon));
}

function maxBy<T>(items: T[], score: (item: T) => number): T | undefined {
	let best: T | undefined;
	let bestScore = -Infinity;
	for (const item of items) {
		const itemScore = score(item);
		if (itemScore > bestScore) {
			best = item;
			bestScore = itemScore;
		}
	}
	return best;
}
