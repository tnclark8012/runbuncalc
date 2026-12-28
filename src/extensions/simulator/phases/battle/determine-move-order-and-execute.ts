import { Field, Move } from "@smogon/calc";
import { Side } from "@smogon/calc";
import { cpuRng, Heuristics, playerRng } from "../../../configuration";
import { isTwoTurnMove, makesInvulnerable } from "../../move-properties";
import { PokemonReplacer } from "../../battle-field-state-visitor";
import { calculateMoveResult, canBePutToSleep } from "../../moveScoring";
import { BattleFieldState, PokemonPosition, Trainer } from "../../moveScoring.contracts";
import { TrainerActionPokemonReplacer } from "../../possible-trainer-action-visitor";
import { PossibleBattleFieldState } from "../../turn-state";
import { getFinalSpeed, hasBerry } from "../../utils";
import { executeSwitch } from "../switching/execute-switch";
import { getCpuPossibleActions } from "./cpu-move-selection";
import { applyTerrainFromMove, executeMoveOutcomes, finishSpreadMove, SpreadMoveState } from "./execute-move";
import { executeMegaEvolution } from "./mega-evolve";
import { ActionLogEntry, MoveAction, PossibleAction, PossibleTrainerAction, SwitchAction } from "./move-selection.contracts";
import { getPlayerPossibleActions } from "./player-move-selection";

export function determineMoveOrderAndExecute(state: BattleFieldState): PossibleBattleFieldState[] {
    if (state.player.active.every(ap => ap.pokemon.curHP() <= 0) || state.cpu.active.every(ap => ap.pokemon.curHP() <= 0)) {
        return []; // No valid moves if all Pokémon are fainted
    }

    let results: PossibleBattleFieldState[] = [];
    const allPossibleTurns: PossibleTrainerAction[][] = getAllPlayerAndCpuPossibleTurns(state);
    for (const combination of allPossibleTurns) {
        let newState = state.clone();
        let log: ActionLogEntry[] = [];
        // Separate actions by type
        const switches = combination.filter(a => a.action.type === 'switch').sort((a, b) => {
            let aSpeed = getFinalSpeed(a.pokemon.pokemon, newState.getfield(a.pokemon), newState.getSide(a.pokemon));
            let bSpeed = getFinalSpeed(b.pokemon.pokemon, newState.getfield(b.pokemon), newState.getSide(b.pokemon));
            return aSpeed - bSpeed;
        });

        for (let switchAction of switches) {
            const outcome = executeSwitch(newState, switchAction.trainer, switchAction.action as SwitchAction);
            newState = outcome.outcome;
            log.push({ action: switchAction, description: outcome.description });
        }

        const moves = combination.filter(a => a.action.type === 'move');
        const megasResult = executeMegaEvolution(newState, moves);
        for (let i = 0; i < moves.length; i++) {
            moves[i] = TrainerActionPokemonReplacer.replace(moves[i], moves[i].pokemon.pokemon, (moves[i].action as MoveAction).pokemon);
        }

        newState = megasResult.outcome;
        log.push(...megasResult.log);

        const actionProbability = combination.reduce((acc, action) => acc * action.action.probability, 1);
        let moveBranches: MoveTurnBranch[] = [{ state: newState, log, probability: actionProbability, moves: [...moves] }];
        while (moveBranches.some(branch => branch.moves.length > 0)) {
            moveBranches = moveBranches.flatMap(branch => {
                if (!branch.moves.length) return [branch];
                const pendingMoves = [...branch.moves].sort((a, b) => {
                    const moveA = a.action as MoveAction;
                    const moveB = b.action as MoveAction;
                    if (moveA.move.move.priority !== moveB.move.move.priority) return moveB.move.move.priority - moveA.move.move.priority;
                    const pokemonA = getPokemon(branch.state, a);
                    const pokemonB = getPokemon(branch.state, b);
                    const aSpeed = getFinalSpeed(pokemonA.pokemon, branch.state.getfield(pokemonA), branch.state.getSide(pokemonA));
                    const bSpeed = getFinalSpeed(pokemonB.pokemon, branch.state.getfield(pokemonB), branch.state.getSide(pokemonB));
                    return bSpeed - aSpeed;
                });
                const moveAction = pendingMoves.shift()!;
                const actor = getPokemon(branch.state, moveAction);
                if (actor.pokemon.curHP() <= 0) {
                    return [{ ...branch, moves: pendingMoves }];
                }

                const updatedAction = TrainerActionPokemonReplacer.replace(moveAction, actor.pokemon);
                if (actor.volatileStatus?.flinched) {
                    delete actor.volatileStatus.flinched;
                    return [{
                        ...branch,
                        moves: pendingMoves,
                        log: [...branch.log, { action: updatedAction, description: `${actor} flinched and couldn't move!` }]
                    }];
                }

                const readiness = getMoveReadiness(branch.state, updatedAction);
                return readiness.flatMap(readinessOutcome => {
                    const readinessBranch = {
                        ...branch,
                        state: readinessOutcome.state,
                        moves: pendingMoves,
                        probability: branch.probability * readinessOutcome.probability,
                        log: readinessOutcome.description
                            ? [...branch.log, { action: updatedAction, description: readinessOutcome.description }]
                            : [...branch.log]
                    };
                    if (!readinessOutcome.canMove) return [readinessBranch];

                    const executionResults = executeMoveOnState(
                        readinessOutcome.state,
                        readinessOutcome.state.getTrainer(updatedAction.trainer),
                        updatedAction.action as MoveAction,
                        pendingMoves
                    );
                    return executionResults.map(executionResult => ({
                        ...readinessBranch,
                        state: executionResult.outcome,
                        probability: readinessBranch.probability * executionResult.probability,
                        log: [...readinessBranch.log, ...executionResult.log]
                    }));
                });
            });
        }

        results.push(...moveBranches.map(branch => ({
            type: 'possible' as const,
            probability: branch.probability,
            state: branch.state,
            history: branch.log
        })));
    }

    return results;
}

interface MoveTurnBranch {
    state: BattleFieldState;
    log: ActionLogEntry[];
    probability: number;
    moves: PossibleTrainerAction[];
}

interface MoveReadinessOutcome {
    state: BattleFieldState;
    probability: number;
    canMove: boolean;
    description?: string;
}

function getPokemon(state: BattleFieldState, action: PossibleTrainerAction): PokemonPosition {
    if (action.trainer.equals(state.player))
        return state.player.getActivePokemon(action.pokemon.pokemon)!;
    return state.cpu.getActivePokemon(action.pokemon.pokemon)!;
}

function getMoveReadiness(state: BattleFieldState, action: PossibleTrainerAction): MoveReadinessOutcome[] {
    const actor = getPokemon(state, action);
    if (actor.pokemon.status === 'par') {
        return [
            { state: state.clone(), probability: 0.75, canMove: true },
            { state: state.clone(), probability: 0.25, canMove: false, description: `${actor} was fully paralyzed and couldn't move!` }
        ];
    }

    if (actor.pokemon.status === 'slp') {
        if (actor.volatileStatus?.sleepTurns === undefined) {
            return [2, 3, 4].flatMap(sleepTurns => {
                const branchState = state.clone();
                const sleepingActor = getPokemon(branchState, action);
                sleepingActor.volatileStatus = { ...sleepingActor.volatileStatus, sleepTurns };
                return getMoveReadiness(branchState, action).map(outcome => ({
                    ...outcome,
                    probability: outcome.probability / 3
                }));
            });
        }

        const branchState = state.clone();
        const sleepingActor = getPokemon(branchState, action);
        const sleepTurns = sleepingActor.volatileStatus!.sleepTurns!;
        if (sleepTurns > 1) {
            sleepingActor.volatileStatus!.sleepTurns = sleepTurns - 1;
            return [{
                state: branchState,
                probability: 1,
                canMove: false,
                description: `${sleepingActor} is fast asleep and couldn't move!`
            }];
        }

        sleepingActor.pokemon.status = '';
        delete sleepingActor.volatileStatus!.sleepTurns;
        return [{ state: branchState, probability: 1, canMove: true, description: `${sleepingActor} woke up!` }];
    }

    if (actor.pokemon.status === 'frz') {
        const frozenState = state.clone();
        const thawedState = state.clone();
        getPokemon(thawedState, action).pokemon.status = '';
        return [
            { state: frozenState, probability: 0.8, canMove: false, description: `${actor} is frozen solid and couldn't move!` },
            { state: thawedState, probability: 0.2, canMove: true, description: `${actor} thawed out!` }
        ];
    }

    return [{ state, probability: 1, canMove: true }];
}

export function getAllPlayerAndCpuPossibleTurns(state: BattleFieldState): PossibleTrainerAction[][] {
    // One entry per pokemon on the field
    let possibleActionsByPokemon: PossibleTrainerAction[][] = getPossibleActionsForAllSlots(state);


    // Now, we need to determine move order based on speed and execute the moves accordingly.
    // First, we'll flatten the possible actions into a list of all combinations of possibilities for a turn
    // Then, we'll iterate through and execute the actions in the correct order: switches (speed order), megas (not implemented) (speed order), attacks (priority order, then speed order for ties. if speed tied, we'll execute both possibilities).
    // Flatten all possible actions into combinations for the turn
    let allPossibleTurns: PossibleTrainerAction[][] = generateAllActionCombinations(possibleActionsByPokemon);
    return allPossibleTurns;
}

/**
 * Generates all possible combinations of actions for the turn.
 * 
 * For example (conceptually), if there are 2 pokemon, each with 2 possible actions, this will return 4 combinations:
 * [{ pokemon: p1, actions: [p1a1, p1a2] }, { pokemon: p2, actions: [p2a1, p2a2] }]
 * will return
 * 
 * [
 *  { pokemon: p1, action: p1a1 }, { pokemon: p2, action: p2a1 },
 * { pokemon: p1, action: p1a1 }, { pokemon: p2, action: p2a2 },
 * { pokemon: p1, action: p1a2 }, { pokemon: p2, action: p2a1 },
 * { pokemon: p1, action: p1a2 }, { pokemon: p2, action: p2a2 },
 * ]
 * 
 * @param possibleActionsByPokemon An array of up to 4 elements -- one for each pokemon on the field. Each entry will contain all possible actions
 * that pokemon might take on the turn.
 * @returns An array of all possible combinations of actions for the turn. Each element will be an array the same size of possibleActionsByPokemon
 */
export function generateAllActionCombinations(possibleActionsByPokemon: PossibleTrainerAction[][]): PossibleTrainerAction[][] {
    // Generate all combinations, preserving which Pokémon is performing which action
    // Each PossiblePokemonActions: { pokemon, possibleActions }
    // Cartesian product of these arrays
    return cartesianProduct(possibleActionsByPokemon);
}

// Simple cartesian product implementation
function cartesianProduct(arrays: any[][]): any[][] {
    return arrays.reduce((a, b) => a.flatMap(d => b.map(e => [...d, e])), [[]]);
}

// Executes a list of actions on the state (stub, to be implemented)
function executeActions(state: BattleFieldState, actions: PossibleAction[]): BattleFieldState {
    // Apply each action to the state (actual logic to be implemented)
    let newState = state.clone();
    for (const action of actions) {
        // TODO: Implement action execution logic
    }
    return newState;
}

function getPossibleActionsForAllSlots(state: BattleFieldState): Array<PossibleTrainerAction[]> {
    let possibleActionsByPokemon: Array<PossibleTrainerAction[]> = [];
    for (let i = 0; i < state.cpu.active.length; i++) {
        let possibleActions: PossibleAction[] = getCpuPossibleActions(state, state.cpu.active[i]);
        possibleActionsByPokemon.push(possibleActions.map<PossibleTrainerAction>(action => ({
            pokemon: state.cpu.active[i],
            action,
            slot: { slot: i },
            trainer: state.cpu
        })));
    }

    let cpuPossibleActions = [...possibleActionsByPokemon];
    let plannedPlayerActions = Heuristics.playerActionProvider?.getPossibleActions(state);
    if (plannedPlayerActions) {
        possibleActionsByPokemon.push(...plannedPlayerActions);
    }
    else {
        possibleActionsByPokemon.push(...getPlayerPossibleActions(state));
    }

    return possibleActionsByPokemon;
}

interface MoveExecutionBranch {
    outcome: BattleFieldState;
    log: ActionLogEntry[];
    probability: number;
    spreadMoveState?: SpreadMoveState;
}

export function executeMoveOnState(state: BattleFieldState, trainer: Trainer, action: MoveAction, pendingMoves: PossibleTrainerAction[] = []): MoveExecutionBranch[] {
    let newState = state.clone();
    let target = action.move.target;
    let actingTrainer = newState.getTrainer(trainer);
    let opponent = newState.getOpponent(trainer);
    let targetActive = target.type === 'self' ? actingTrainer.getActivePokemon(action.pokemon)! :
        target.type === 'ally' ? actingTrainer.active[target.slot] : opponent.active[target.slot];
    let actingPosition = actingTrainer.getActivePokemon(action.pokemon);
    let actingPokemon = actingPosition!.pokemon;
    const moveName = action.move.move.name;

    if (moveName === 'Fake Out' && !actingPosition!.firstTurnOut) {
        const description = `${trainer.name}'s ${actingPosition} used ${moveName}, but it failed!`;
        return [{
            outcome: newState,
            probability: 1,
            log: [{ action: { trainer, pokemon: actingPosition!, action: { ...action, probability: -1 }, slot: { slot: target.slot } }, description }]
        }];
    }
    
    // Check if this is a two-turn move
    if (isTwoTurnMove(moveName)) {
        // Check if we're on turn 1 (charging) or turn 2 (executing)
        const isCharging = !actingPosition!.volatileStatus?.chargingMove;
        
        if (isCharging && !actingPokemon.hasItem('Power Herb')) {
            // Turn 1: Set up charging state, no damage
            actingPosition!.volatileStatus = {
                ...actingPosition!.volatileStatus,
                chargingMove: moveName,
                invulnerable: makesInvulnerable(moveName),
                turnsRemaining: 1
            };
            
            const description = `${trainer.name}'s ${actingPosition} began charging ${moveName}!`;
            return [{
                outcome: newState, 
                probability: 1,
                log: [{ 
                    action: { trainer, pokemon: actingPosition!, action: { ...action, probability: -1 }, slot: { slot: target.slot }}, 
                    description 
                }] 
            }];
        } else {
            // Turn 2: Execute the move and clear volatile status
            if (actingPokemon.item === 'Power Herb') actingPokemon.item = undefined;
            if (actingPosition!.volatileStatus) {
                delete actingPosition!.volatileStatus.chargingMove;
                delete actingPosition!.volatileStatus.invulnerable;
                delete actingPosition!.volatileStatus.turnsRemaining;
            }
        }
    }
    
    const isPlayer = trainer.name === "Player";
    const field = isPlayer ? newState.playerField : newState.cpuField;
    const rng = isPlayer ? playerRng : cpuRng;
    const move = action.move.move;
    const spread = newState.isDoubles && (move.target === 'allAdjacent' || move.target === 'allAdjacentFoes');
    let targetPositions: Array<{ trainer: Trainer; slot: number }>;
    if (spread) {
        targetPositions = opponent.active
            .map((_, slot) => ({ trainer: opponent, slot }))
            .concat(move.target === 'allAdjacent'
                ? actingTrainer.active
                    .map((_, slot) => ({ trainer: actingTrainer, slot }))
                    .filter(({ slot }) => slot !== actingTrainer.active.indexOf(actingPosition!))
                : []);
        targetPositions = targetPositions.filter(({ trainer: targetTrainer, slot }) =>
            targetTrainer.active[slot].pokemon.curHP() > 0);
    } else {
        if (newState.isDoubles && target.type !== 'self' && (move.target === 'any' || move.target === 'normal')) {
            const effectiveMove = calculateMoveResult(actingPokemon, targetActive.pokemon, move, field, rng).move;
            const ability = effectiveMove.hasType('Electric') ? 'Lightning Rod' : effectiveMove.hasType('Water') ? 'Storm Drain' : undefined;
            if (ability) {
                const redirectors = [...actingTrainer.active, ...opponent.active]
                    .filter(p => p !== actingPosition && p.pokemon.curHP() > 0 && p.pokemon.hasAbility(ability))
                    .sort((a, b) => getFinalSpeed(b.pokemon, newState.getfield(b), newState.getSide(b)) -
                        getFinalSpeed(a.pokemon, newState.getfield(a), newState.getSide(a)));
                if (redirectors.length) targetActive = redirectors[0];
            }
        }
        const targetTrainer = actingTrainer.active.includes(targetActive) ? actingTrainer : opponent;
        targetPositions = [{ trainer: targetTrainer, slot: targetTrainer.active.indexOf(targetActive) }];
    }

    const initialSpreadState = spread ? { didDamage: false, attackerMoveEffectApplied: false } : undefined;
    let branches: MoveExecutionBranch[] = [{ outcome: newState, log: [], probability: 1, spreadMoveState: initialSpreadState }];
    for (const { trainer: targetTrainer, slot } of targetPositions) {
        branches = branches.flatMap(branch => {
            const outcome = branch.outcome;
            const attackerTrainer = outcome.getTrainer(trainer);
            const defenderTrainer = outcome.getTrainer(targetTrainer);
            const attackerPosition = attackerTrainer.getActivePokemon(action.pokemon)!;
            const defenderPosition = defenderTrainer.active[slot];
            if (defenderPosition.pokemon.curHP() <= 0) return [branch];
            if (defenderPosition.volatileStatus?.invulnerable) {
                return [{
                ...branch,
                log: [...branch.log, {
                    action: { trainer, pokemon: attackerPosition, action: { ...action, probability: -1 }, slot: { slot: target.slot } },
                    description: `${trainer.name}'s ${attackerPosition} used ${moveName}, but ${defenderPosition.pokemon.name} avoided it!`
                }]
                }];
            }

            const attacker = attackerPosition.pokemon;
            const defender = defenderPosition.pokemon;
            if (moveName === 'Yawn' && (defenderPosition.volatileStatus?.drowsyTurnsRemaining ||
                !canBePutToSleep(defender, outcome.field))) {
                return [{
                    ...branch,
                    log: [...branch.log, {
                        action: { trainer, pokemon: attackerPosition, action: { ...action, probability: -1 }, slot: { slot: target.slot } },
                        description: `${trainer.name}'s ${attackerPosition} used Yawn, but it failed!`
                    }]
                }];
            }
            const defenderHadBerry = hasBerry(defender);
            const attackerHadBerry = hasBerry(attacker);
            const targetField = targetTrainer.equals(attackerTrainer)
                ? new Field({ ...outcome.getfield(defenderPosition), defenderSide: outcome.getSide(defenderPosition) })
                : outcome.getfield(attackerPosition);
            const targetHasPendingMove = pendingMoves.some(pending =>
                pending.trainer.equals(targetTrainer) &&
                getPokemon(outcome, pending).pokemon.equals(defender));
            const executionResults = executeMoveOutcomes(
                attacker,
                defender,
                move,
                targetField,
                rng,
                targetHasPendingMove,
                branch.spreadMoveState
            );

            return executionResults.map(executionResult => {
                let resultState = PokemonReplacer.replace(outcome, executionResult.attacker);
                const selfTarget = targetTrainer.equals(attackerTrainer) && defenderPosition.pokemon.equals(attackerPosition.pokemon);
                if (!selfTarget) resultState = PokemonReplacer.replace(resultState, executionResult.defender);
                const updatedAttackerPosition = resultState.getTrainer(trainer).getActivePokemon(executionResult.attacker)!;
                const updatedDefenderPosition = resultState.getTrainer(targetTrainer).getActivePokemon(
                selfTarget ? executionResult.attacker : executionResult.defender
                )!;
                if (moveName === 'Yawn') {
                    updatedDefenderPosition.volatileStatus = { ...updatedDefenderPosition.volatileStatus, drowsyTurnsRemaining: 2 };
                }
                if (executionResult.sleepTurns !== undefined) {
                updatedDefenderPosition.volatileStatus = { ...updatedDefenderPosition.volatileStatus, sleepTurns: executionResult.sleepTurns };
                }
                if (executionResult.attackerSleepTurns !== undefined) {
                updatedAttackerPosition.volatileStatus = { ...updatedAttackerPosition.volatileStatus, sleepTurns: executionResult.attackerSleepTurns };
                }
                if (defenderHadBerry && !hasBerry(executionResult.defender)) {
                updatedDefenderPosition.volatileStatus = { ...updatedDefenderPosition.volatileStatus, berryConsumed: true };
                }
                if (attackerHadBerry && !hasBerry(executionResult.attacker)) {
                updatedAttackerPosition.volatileStatus = { ...updatedAttackerPosition.volatileStatus, berryConsumed: true };
                }
                if (executionResult.flinched && targetHasPendingMove && executionResult.didDamage &&
                !defender.hasAbility('Inner Focus', 'Shield Dust')) {
                updatedDefenderPosition.volatileStatus = { ...updatedDefenderPosition.volatileStatus, flinched: true };
                }
                if (trainer.name === "Player") {
                applyFieldEffects(resultState.field, resultState.playerSide, resultState.cpuSide, move);
                } else {
                applyFieldEffects(resultState.field, resultState.cpuSide, resultState.playerSide, move);
                }
                const targetInitialHp = `${defender.curHP()}/${defender.maxHP()}`;
                const targetEndingHp = `${executionResult.defender.curHP()}/${executionResult.defender.maxHP()}`;
                const moveDescription = move.isCrit ? `a CRIT ${move.name}` : move.name;
                const description = `${trainer.name}'s ${attackerPosition} (${attacker.curHP()}/${attacker.maxHP()}) used ${moveDescription} on ${defenderPosition} (${targetInitialHp} -> ${targetEndingHp})`;
                return {
                outcome: resultState,
                probability: branch.probability * executionResult.probability,
                log: [...branch.log, { action: { trainer, pokemon: attackerPosition, action: { ...action, probability: -1 }, slot: { slot: target.slot } }, description }],
                spreadMoveState: executionResult.spreadMoveState
                };
            });
        });
    }

    return branches.map(branch => {
        let outcome = branch.outcome;
        if (branch.spreadMoveState) {
            const attackerPosition = outcome.getTrainer(trainer).getActivePokemon(action.pokemon)!;
            const attacker = finishSpreadMove(attackerPosition.pokemon, move, branch.spreadMoveState);
            outcome = PokemonReplacer.replace(outcome, attacker);
        }
        return { ...branch, outcome };
    });
}

function applyFieldEffects(field: Field, attackerSide: Side, defenderSide: Side, move: Move): void {
    applyTerrainFromMove(field, move);
    switch(move.name) {
        case 'Stealth Rock':
            defenderSide.isSR = true;
            break;
        case 'Spikes':
            defenderSide.spikes = (defenderSide.spikes || 0) + 1;
            break;
    }
}
