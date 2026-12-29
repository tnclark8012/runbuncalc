import { Field, Pokemon, Result } from '@smogon/calc';
import { Generation } from '@smogon/calc/dist/data/interface';
import { cpuRng, playerRng, RNGStrategy } from '../configuration';
import { MoveScore } from './moveScore';
import { calculateAllMoves, canUseDamagingMoves, findHighestDamageMove, moveKillsAttacker, moveWillFail, savedFromKO, scoreCPUMoves, toMoveResults } from './moveScoring';
import { ActivePokemon, BattleFieldState, CpuTrainer, MoveResult, PlayerMoveConsideration, PlayerTrainer, PokemonPosition, Trainer, TurnOutcome } from './moveScoring.contracts';
import { applyTerrainFromMove, executeMove } from './phases/battle/execute-move';
import { CpuSwitchStrategy } from './switchStrategy.cpu';
import { PartyOrderSwitchStrategy } from './switchStrategy.partyOrder';
import { applyBoost, applyDownload, combinePerHitDamageRolls } from './utils';

export interface BattleResult {
	winner: Pokemon;
	turnOutcomes: TurnOutcome[];
	/** Player Speed minus CPU Speed before either side acts. */
	openingSpeedDifference: number;
}

export interface SimulationOptions {
	maxTurns?: number;
	playerSwitchingIn?: boolean;
}

interface ResolvedOptions extends SimulationOptions {
	maxTurns: number;
}

export class BattleSimulator {
	private readonly originalState: BattleFieldState;
	private currentTurnState!: BattleFieldState;
	private readonly turns: TurnOutcome[] = [];

	constructor(private readonly gen: Generation,
		playerTrainerOrPokemon: Pokemon | Trainer,
		cpuTrainerOrPokemon: Pokemon | Trainer,
		field: Field,
		private readonly cpuRngStrategy: RNGStrategy = cpuRng,
	) {
		let cpuTrainer = !(cpuTrainerOrPokemon instanceof Trainer) ?
			new CpuTrainer([new PokemonPosition(cpuTrainerOrPokemon.clone(), true)], [], new CpuSwitchStrategy()) :
			cpuTrainerOrPokemon;

		let playerTrainer = !(playerTrainerOrPokemon instanceof Trainer) ?
			new PlayerTrainer([new PokemonPosition(playerTrainerOrPokemon.clone(), true)], [], new PartyOrderSwitchStrategy(s => s.player)) :
			playerTrainerOrPokemon;

		this.originalState = new BattleFieldState(
			playerTrainer,
			cpuTrainer,
			field.clone()
		);
	}

	private get lastTurn(): TurnOutcome {
		return this.turns[this.turns.length - 1];
	}

	public getResult(options?: SimulationOptions): BattleResult {
		const resolvedOptions: ResolvedOptions = {
			maxTurns: 50,
			...options,
		};

		this.currentTurnState = this.originalState.clone();
		let openingSpeedDifference: number | undefined;
		do {
			const { turnOutcome, speedDifference } = this.simulateTurn(resolvedOptions.playerSwitchingIn);
			openingSpeedDifference ??= speedDifference;
			this.turns.push(turnOutcome);
			
			this.currentTurnState = turnOutcome.endOfTurnState.clone();
			this.currentTurnState.turnNumber++;
			this.currentTurnState.player.active[0].firstTurnOut = false;
			this.currentTurnState.cpu.active[0].firstTurnOut = false;

			// Apply post-turn switches, field effect noticing etc.
			resolvedOptions.playerSwitchingIn = false;
		} while(this.turns.length < resolvedOptions.maxTurns && this.currentTurnState.player.active[0].pokemon.curHP() > 0 && this.currentTurnState.cpu.active[0].pokemon.curHP() > 0 &&
			(canUseDamagingMoves(this.currentTurnState.cpu.active[0].pokemon) || canUseDamagingMoves(this.currentTurnState.player.active[0].pokemon)))
		
		
		let outcome = this.lastTurn;
		let battleState = outcome.endOfTurnState;
		// If both faint, the CPU wins when its move was the last one (e.g. Explosion after surviving the player's hit).
		let lastMover = outcome.actions.at(-1)?.attacker;

		return {
			turnOutcomes: this.turns,
			openingSpeedDifference,
			winner: outcome.endOfTurnState.cpu.active[0].pokemon.curHP() > outcome.endOfTurnState.player.active[0].pokemon.curHP() || 
			(lastMover?.equals(battleState.cpu.active[0].pokemon) && battleState.cpu.active[0].pokemon.curHP() == 0 && battleState.player.active[0].pokemon.curHP() == 0) ? battleState.cpu.active[0].pokemon : battleState.player.active[0].pokemon
		}
	}

	private simulateTurn(playerSwitchingIn?: boolean): { turnOutcome: TurnOutcome; speedDifference: number } {
		applyStartOfTurnEffects(this.currentTurnState);
		let playerPokemon = this.currentTurnState.player.active[0];
		let cpuPokemon = this.currentTurnState.cpu.active[0];
		let playerDamageResults = calculateAllMoves(this.gen, playerPokemon.pokemon, cpuPokemon.pokemon, this.currentTurnState.playerField);
		let cpuDamageResults = calculateAllMoves(this.gen, cpuPokemon.pokemon, playerPokemon.pokemon, this.currentTurnState.cpuField);
		// The calc has already applied both sides' Speed modifiers, including weather suppression.
		const { attacker, defender } = playerDamageResults[0];
		const speedDifference = attacker.stats.spe - defender.stats.spe;
		let cpuAssumedPlayerMove = findHighestDamageMove(toMoveResults(playerDamageResults));
		let cpuMove = this.calculateCpuMove(cpuDamageResults, cpuAssumedPlayerMove).move;
		
		// Not currently accounting for the fact that the player can predict the CPU
		let naivePlayerMoveBasedOnStartingTurnState = this.calculatePlayerMove(playerDamageResults);

		const priorityDifference = naivePlayerMoveBasedOnStartingTurnState.move.priority - cpuMove.move.priority;
		const playerMovesFirst = (priorityDifference || speedDifference) > 0;
		let actions: MoveResult[] = [];

		const moveCPU = () => {
			if (cpuPokemon.pokemon.curHP() > 0) {
				actions.push(cpuMove);
				let moveResult = executeMove(cpuPokemon.pokemon, playerPokemon.pokemon, cpuMove.move, this.currentTurnState.cpuField, this.cpuRngStrategy);
				cpuPokemon.pokemon = moveResult.attacker;
				playerPokemon.pokemon = moveResult.defender;
				applyTerrainFromMove(this.currentTurnState.field, cpuMove.move);
			}
		};

		const movePlayer = (move: MoveResult) => {
			if (playerPokemon.pokemon.curHP() > 0) {
				actions.push(move); 
				let moveResult = executeMove(playerPokemon.pokemon, cpuPokemon.pokemon, move.move, this.currentTurnState.playerField, playerRng);
				playerPokemon.pokemon = moveResult.attacker;
				cpuPokemon.pokemon = moveResult.defender;
				applyTerrainFromMove(this.currentTurnState.field, move.move);
			}
		}

		if (playerSwitchingIn) {
			moveCPU();
		}
		else if (playerMovesFirst) {
			movePlayer(naivePlayerMoveBasedOnStartingTurnState);
			moveCPU();
		}
		else {
			moveCPU();
			// If the player moves second, the result of CPU actions could change what would be best for us.
			playerDamageResults = calculateAllMoves(this.gen, playerPokemon.pokemon, cpuPokemon.pokemon, this.currentTurnState.playerField);
			const bestPlayerMove = this.calculatePlayerMove(playerDamageResults);
			let playerMove = bestPlayerMove.move.priority <= naivePlayerMoveBasedOnStartingTurnState.move.priority ? bestPlayerMove : naivePlayerMoveBasedOnStartingTurnState;
			movePlayer(playerMove);
		}

		applyEndOfTurnEffects(playerPokemon.pokemon);
		applyEndOfTurnEffects(cpuPokemon.pokemon);

		return {
			speedDifference,
			turnOutcome: {
				actions,
				turnNumber: this.turns.length,
				endOfTurnState: new BattleFieldState(
					this.currentTurnState.player.clone(),
					this.currentTurnState.cpu.clone(),
					this.currentTurnState.playerField.clone(),
					this.turns.length
				)
			}
		};
	}

	private calculateCpuMove(cpuResults: Result[], playerMove: MoveResult): MoveScore {
		let aiMon = cpuResults[0].attacker;
		let moveScores = scoreCPUMoves(cpuResults, playerMove, this.currentTurnState);
		
		let highestScoringMoves: MoveScore[] = [];
		for (let score of moveScores) {
			let soFar = highestScoringMoves[highestScoringMoves.length - 1];
			if (!soFar) {
				highestScoringMoves.push(score);
				continue;
			}

			if (score.finalScore > soFar.finalScore) {
				highestScoringMoves = [score];
			}
			else if (score.finalScore === soFar.finalScore) {
				highestScoringMoves.push(score);
			}
		}

		// The AI picks randomly between tied moves, so assume the one that hurts the player most.
		return highestScoringMoves.reduce((worst, score) => totalHighestRollDamage(score) > totalHighestRollDamage(worst) ? score : worst);
	}

	private calculatePlayerMove(playerResults: Result[]): MoveResult {
		
		let damageResults = toMoveResults(playerResults);
		let movesToConsider = damageResults
			.map<PlayerMoveConsideration>(r => {
				const kos = (combinePerHitDamageRolls(r.lowestRollPerHitDamage, playerRng.getHits(r))) >= r.defender.curHP() && (!savedFromKO(r.defender) || r.move.hits > 1);
				return {
					aiMon: r.defender,
					playerMon: r.attacker,
					result: r,
					lowestRollTotalHitsHpPercentage: combinePerHitDamageRolls(r.lowestRollPerHitHpPercentage),
					highestRollTotalHitsHpPercentage: combinePerHitDamageRolls(r.highestRollPerHitHpPercentage),
					kos: kos,
					kosThroughRequiredLifesaver: kos && savedFromKO(r.defender),
					attackerDiesToRecoil: moveKillsAttacker(r),
					guaranteedToFail: false
				};
			})
			.filter(m => !moveKillsAttacker(m.result) && !moveWillFail(this.currentTurnState.player.active[0], m))

		let playerChosenMove!: PlayerMoveConsideration;
		for (let potentialMove of movesToConsider) {
			if (!playerChosenMove) {
				playerChosenMove = potentialMove;
				continue;
			}
			const moreDamage = potentialMove.lowestRollTotalHitsHpPercentage > playerChosenMove.lowestRollTotalHitsHpPercentage;
			const kosWithHigherPriority = potentialMove.kos && playerChosenMove.kos && potentialMove.result.move.priority > playerChosenMove.result.move.priority;
			if ((potentialMove.kos && !playerChosenMove.kos) || kosWithHigherPriority) {
				playerChosenMove = potentialMove;
				continue;
			}
			
			if (!playerChosenMove.kos && moreDamage)
				playerChosenMove = potentialMove;

		}

		return playerChosenMove.result;
	}
}

function totalHighestRollDamage(score: MoveScore): number {
	return combinePerHitDamageRolls(score.move.highestRollPerHitDamage);
}

function applyEndOfTurnEffects(pokemon: Pokemon): void {
	if (!pokemon.curHP())
		return;

	switch (pokemon.ability) {
		case 'Speed Boost':
			pokemon.boosts.spe++;
		break;
	}

	activateStatusOrb(pokemon);
}

function activateStatusOrb(pokemon: Pokemon): void {
	if (pokemon.status)
		return;

	if (pokemon.hasItem('Flame Orb') && !pokemon.hasType('Fire'))
		pokemon.status = 'brn';
	else if (pokemon.hasItem('Toxic Orb') && !pokemon.hasType('Poison') && !pokemon.hasType('Steel')) {
		pokemon.status = 'tox';
		pokemon.toxicCounter = 1;
	}
}

function applyStartOfTurnEffects(battleField: BattleFieldState): void {
	let playerMons = [battleField.player];
	let cpuMons = [battleField.cpu];
	
	// TODO: Apply in speed order
	for (let playerMon of playerMons) {
		for (let cpuMon of cpuMons) {
			applyAbilityToOpponent(playerMon.active[0], cpuMon.active[0]);
			applyAbilityToOpponent(cpuMon.active[0], playerMon.active[0]);
		}
	}
}

function applyAbilityToOpponent(attacker: ActivePokemon, opponent: ActivePokemon): void {
	if (attacker.pokemon.hasAbility('Intimidate') && 
		attacker.firstTurnOut &&
		!opponent.pokemon.hasAbility('Clear Body')) {
		attacker.pokemon.abilityOn = false;
		applyBoost(opponent.pokemon.boosts, 'atk', -1);
	}

	if (attacker.firstTurnOut) {
		applyDownload(attacker.pokemon, [opponent.pokemon]);
	}
}