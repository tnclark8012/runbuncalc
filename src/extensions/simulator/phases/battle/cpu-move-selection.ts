import { gen } from "../../../configuration";
import { MoveScore } from "../../moveScore";
import { calculateAllMoves, findHighestDamageMove, getLockedMoveAction, scoreCPUMoves, toMoveResults } from "../../moveScoring";
import { BattleFieldState, MoveResult, PokemonPosition } from "../../moveScoring.contracts";
import { PossibleAction, ScoredPossibleAction, TargetSlot } from "./move-selection.contracts";

export function getCpuPossibleActions(state: BattleFieldState, cpuPokemon: PokemonPosition): PossibleAction[] {
    let lockedMove = getLockedMoveAction(state, state.cpu, state.cpu.active.indexOf(cpuPokemon));
    if (lockedMove) {
        return [lockedMove.action];
    }
    
    let actions: ScoredPossibleAction[] = [];
    let topScore = -Infinity;
    for (let targetSlot = 0; targetSlot < state.player.active.length; targetSlot++) {
        let target = state.player.active[targetSlot];
        let actionsAgainstTarget = getCpuPossibleActionsAgainstTarget(state, cpuPokemon, target, { type: 'opponent', slot: targetSlot });
        if (!actionsAgainstTarget.length)
            continue;
        
        // Find the maximum score among all actions against this target
        let batchScore = Math.max(...actionsAgainstTarget.map(a => a.score));
        if (batchScore > topScore) {
            topScore = batchScore;
            actions = actionsAgainstTarget;
        }
        else if (batchScore === topScore) {
            actions.push(...actionsAgainstTarget);
        }
    }

    return actions;
}

export function calculateCpuMoveResults(state: BattleFieldState, cpuPokemon: PokemonPosition, target: PokemonPosition): MoveResult[] {
    return toMoveResults(calculateAllMoves(gen, cpuPokemon.pokemon, target.pokemon, state.cpuField, cpuPokemon));
}

export function getPossibleCpuMoveScoresAgainstTarget(state: BattleFieldState, cpuPokemon: PokemonPosition, target: PokemonPosition, targetSlot: TargetSlot): Array<MoveScore> {
    let playerDamageResults = calculateAllMoves(gen, target.pokemon, cpuPokemon.pokemon, state.playerField, target);
    let cpuDamageResults = calculateAllMoves(gen, cpuPokemon.pokemon, target.pokemon, state.cpuField, cpuPokemon);
    let cpuAssumedPlayerMove = findHighestDamageMove(toMoveResults(playerDamageResults));
    let moveScores = scoreCPUMoves(cpuDamageResults, cpuAssumedPlayerMove, state);
    return moveScores;
}

function getCpuPossibleActionsAgainstTarget(state: BattleFieldState, cpuPokemon: PokemonPosition, target: PokemonPosition, targetSlot: TargetSlot): Array<ScoredPossibleAction> {
    const moveScores = getPossibleCpuMoveScoresAgainstTarget(state, cpuPokemon, target, targetSlot);
    const moveProbabilities = calculateCpuMove(moveScores);
    
    return moveProbabilities.map<ScoredPossibleAction>((moveProb) => {
        return ({
            type: 'move',
            pokemon: cpuPokemon.pokemon,
            move: {
                move: moveProb.move.move,
                target: targetSlot
            },
            probability: moveProb.probability,
            score: moveProb.score
        } as ScoredPossibleAction);
    });
}

export interface MoveProbability {
    move: MoveResult;
    probability: number;
    score: number;
}

// Threshold for filtering moves with negligible probability of being highest
// This helps avoid floating point errors and prunes branches unlikely to affect decision-making
const PROBABILITY_THRESHOLD = 0.00001;

/**
 * Calculates which moves have a chance of being the highest scoring move and their probabilities.
 * 
 * For moves with multiple possible score outcomes, this function evaluates all possible combinations
 * to determine which moves could be highest scoring in at least one scenario. Each move is assigned
 * a probability representing its chance of being selected (the highest or tied for highest).
 * 
 * @param moveScores - Array of MoveScore objects, each potentially having multiple score outcomes
 * @returns Array of MoveProbability objects containing:
 *   - moveScore: The original MoveScore object
 *   - probability: The chance this move is highest or tied for highest (0 to 1)
 *   - score: The maximum score this move can achieve
 * 
 * @example
 * Given moves with score distributions:
 * - score1: [{modifier: 6, percentChance: 0.9}, {modifier: 8, percentChance: 0.1}]
 * - score2: [{modifier: 6, percentChance: 1}]
 * - score3: [{modifier: 2, percentChance: 0.9}, {modifier: 3, percentChance: 0.1}]
 * 
 * Returns:
 * - score1: probability=0.55 (10% unique highest + 50% of 90% tied), score=8
 * - score2: probability=0.45 (50% of 90% tied), score=6
 * - score3: not returned (never highest)
 */
export function calculateCpuMove(moveScores: MoveScore[]): MoveProbability[] {
    // For each move, get all possible score outcomes
    const moveOutcomes = moveScores.map(moveScore => ({
        moveScore,
        scores: moveScore.getScores()
    }));
    
    // Check if all moves have single outcomes (common case, fast path)
    const allSingleOutcome = moveOutcomes.every(mo => mo.scores.length === 1);
    if (allSingleOutcome) {
        // Fast path: use simple comparison like the original code
        let highestScoringMoves: MoveProbability[] = [];
        let highestScore = -Infinity;
        
        for (const outcome of moveOutcomes) {
            const score = outcome.scores[0].modifier;
            
            if (score > highestScore) {
                highestScore = score;
                highestScoringMoves = [{
                    move: outcome.moveScore.move,
                    score: score,
                    probability: 1,
                }];
            } else if (score === highestScore) {
                highestScoringMoves.push({
                    move: outcome.moveScore.move,
                    score: score,
                    probability: 1,
                });
            }
        }
        
        // Distribute probability equally among tied moves
        const prob = 1 / highestScoringMoves.length;
        return highestScoringMoves.map(m => ({ ...m, probability: prob }));
    }
    
    // Slow path: handle multiple outcomes per move
    // Map to track the probability each move is the highest
    const moveProbabilities = new Map<MoveScore, number>();
    const moveMaxScores = new Map<MoveScore, number>();
    
    // Initialize probabilities to 0
    for (const move of moveScores) {
        moveProbabilities.set(move, 0);
        moveMaxScores.set(move, -Infinity);
    }
    
    // Generate all possible combinations of score outcomes using backtracking
    // For each combination, determine which move(s) have the highest score
    function evaluateAllCombinations(index: number, currentScores: Map<MoveScore, number>, currentProbability: number) {
        // Early termination: if probability is negligible, skip this branch
        if (currentProbability < PROBABILITY_THRESHOLD) {
            return;
        }
        
        if (index === moveOutcomes.length) {
            // Find the highest score in this combination
            let maxScore = -Infinity;
            for (const score of currentScores.values()) {
                maxScore = Math.max(maxScore, score);
            }
            
            // Find all moves with the max score (ties)
            const movesWithMaxScore: MoveScore[] = [];
            for (const [move, score] of currentScores.entries()) {
                if (score === maxScore) {
                    movesWithMaxScore.push(move);
                    // Track the maximum score this move can achieve
                    moveMaxScores.set(move, Math.max(moveMaxScores.get(move)!, score));
                }
            }
            
            // Distribute probability among tied moves
            const probPerMove = currentProbability / movesWithMaxScore.length;
            for (const move of movesWithMaxScore) {
                moveProbabilities.set(move, moveProbabilities.get(move)! + probPerMove);
            }
            return;
        }
        
        // Recursively try each possible score for the current move
        const outcome = moveOutcomes[index];
        for (const scoreModifier of outcome.scores) {
            const newScores = new Map(currentScores);
            newScores.set(outcome.moveScore, scoreModifier.modifier);
            evaluateAllCombinations(
                index + 1,
                newScores,
                currentProbability * scoreModifier.percentChance
            );
        }
    }
    
    evaluateAllCombinations(0, new Map(), 1);
    
    // Return only moves that have a non-zero probability of being highest
    const result: MoveProbability[] = [];
    for (const [moveScore, probability] of moveProbabilities.entries()) {
        if (probability > PROBABILITY_THRESHOLD) {
            result.push({
                move: moveScore.move,
                probability: probability,
                score: moveMaxScores.get(moveScore)!
            });
        }
    }
    
    return result;
}