import { Field, Move } from "@smogon/calc";
import { Side } from "@smogon/calc";
import { cpuRng, Heuristics, playerRng } from "../../../configuration";
import { PokemonPositionReplacer, PokemonReplacer } from "../../battle-field-state-visitor";
import { isTwoTurnMove, makesInvulnerable } from "../../move-properties";
import { canBePutToSleep } from "../../moveScoring";
import { BattleFieldState, PokemonPosition, Trainer } from "../../moveScoring.contracts";
import { TrainerActionPokemonReplacer } from "../../possible-trainer-action-visitor";
import { PossibleBattleFieldState } from "../../turn-state";
import { getFinalSpeed, hasBerry } from "../../utils";
import { executeSwitch } from "../switching/execute-switch";
import { getCpuPossibleActions } from "./cpu-move-selection";
import { executeMoveOutcomes } from "./execute-move";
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

                const targetSlot = (updatedAction.action as MoveAction).move.target.slot;
                const targetHasPendingMove = pendingMoves.some(move =>
                    !move.trainer.equals(updatedAction.trainer) && move.slot.slot === targetSlot &&
                    getPokemon(branch.state, move).pokemon.curHP() > 0);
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
                        targetHasPendingMove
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
}

function executeMoveOnState(state: BattleFieldState, trainer: Trainer, action: MoveAction, targetHasPendingMove: boolean): MoveExecutionBranch[] {
    let newState = state.clone();

    let target = action.move.target;
    let targetActive = trainer.name === "Player" ? newState.cpu.active[target.slot] : newState.player.active[target.slot];
    let actingPosition = trainer.getActivePokemon(action.pokemon);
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
            const updatedPosition = new PokemonPosition(
                actingPokemon.clone(),
                actingPosition!.firstTurnOut,
                {
                    ...actingPosition!.volatileStatus,
                    chargingMove: moveName,
                    invulnerable: makesInvulnerable(moveName),
                    turnsRemaining: 1
                }
            );

            newState = PokemonPositionReplacer.replace(newState, actingPosition!, updatedPosition);
            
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
            const volatileStatus = { ...actingPosition!.volatileStatus };
            delete volatileStatus.chargingMove;
            delete volatileStatus.invulnerable;
            delete volatileStatus.turnsRemaining;
            const updatedPosition = new PokemonPosition(
                actingPokemon.clone({ item: actingPokemon.item === 'Power Herb' ? undefined : actingPokemon.item }),
                actingPosition!.firstTurnOut,
                volatileStatus
            );
            
            // Replace the Pokemon position in state before calculating
            newState = PokemonPositionReplacer.replace(newState, updatedPosition);
        }
    }
    
    // Check if target is invulnerable
    if (targetActive.volatileStatus?.invulnerable) {
        const description = `${trainer.name}'s ${actingPosition} used ${moveName}, but ${targetActive.pokemon.name} avoided it!`;
        return [{
            outcome: newState, 
            probability: 1,
            log: [{ 
                action: { trainer, pokemon: actingPosition!, action: { ...action, probability: -1 }, slot: { slot: target.slot }}, 
                description 
            }] 
        }];
    }

    // Normal move execution
    // TODO: Refactor to support dynamic speed similarly, or unburden
    if (moveName === 'Yawn' && (targetActive.pokemon.curHP() <= 0 ||
        targetActive.volatileStatus?.drowsyTurnsRemaining ||
        !canBePutToSleep(targetActive.pokemon, newState.field))) {
        return [{
            outcome: newState,
            probability: 1,
            log: [{
                action: { trainer, pokemon: actingPosition!, action: { ...action, probability: -1 }, slot: { slot: target.slot }},
                description: `${trainer.name}'s ${actingPosition} used Yawn, but it failed!`
            }]
        }];
    }
    const defenderHadBerry = hasBerry(targetActive.pokemon);
    const attackerHadBerry = hasBerry(actingPokemon);
    const isPlayer = trainer.name === "Player";
    const executionResults = executeMoveOutcomes(
        actingPokemon,
        targetActive.pokemon,
        action.move.move,
        isPlayer ? state.playerField : state.cpuField,
        isPlayer ? playerRng : cpuRng,
        targetHasPendingMove
    );

    return executionResults.map(executionResult => {
        let outcome = PokemonReplacer.replace(newState, executionResult.attacker);
        outcome = PokemonReplacer.replace(outcome, executionResult.defender);
        const defenderPosition = outcome.getOpponent(trainer).getActivePokemon(executionResult.defender)!;
        const attackerPosition = outcome.getTrainer(trainer).getActivePokemon(executionResult.attacker)!;
        if (moveName === 'Yawn') {
            defenderPosition.volatileStatus = { ...defenderPosition.volatileStatus, drowsyTurnsRemaining: 2 };
        }
        if (executionResult.sleepTurns !== undefined) {
            defenderPosition.volatileStatus = { ...defenderPosition.volatileStatus, sleepTurns: executionResult.sleepTurns };
        }
        if (executionResult.attackerSleepTurns !== undefined) {
            attackerPosition.volatileStatus = { ...attackerPosition.volatileStatus, sleepTurns: executionResult.attackerSleepTurns };
        }
        if (defenderHadBerry && !hasBerry(executionResult.defender)) {
            defenderPosition.volatileStatus = { ...defenderPosition.volatileStatus, berryConsumed: true };
        }
        if (attackerHadBerry && !hasBerry(executionResult.attacker)) {
            attackerPosition.volatileStatus = { ...attackerPosition.volatileStatus, berryConsumed: true };
        }
        if (executionResult.flinched && targetHasPendingMove && executionResult.didDamage &&
            !targetActive.pokemon.hasAbility('Inner Focus', 'Shield Dust')) {
            defenderPosition.volatileStatus = { ...defenderPosition.volatileStatus, flinched: true };
        }

        const targetInitialHp = `${targetActive.pokemon.curHP()}/${targetActive.pokemon.maxHP()}`;
        const targetEndingHp = `${executionResult.defender.curHP()}/${executionResult.defender.maxHP()}`;
        const moveDescription = action.move.move.isCrit ? `a CRIT ${action.move.move.name}` : action.move.move.name;
        const description = `${trainer.name}'s ${actingPosition} (${actingPokemon.curHP()}/${actingPokemon.maxHP()}) used ${moveDescription} on ${targetActive} (${targetInitialHp} -> ${targetEndingHp})`;
        if (trainer.name === "Player") {
            applyFieldEffects(outcome.field, outcome.playerSide, outcome.cpuSide, action.move.move);
        }
        else {
            applyFieldEffects(outcome.field, outcome.cpuSide, outcome.playerSide, action.move.move);
        }
        return {
            outcome,
            probability: executionResult.probability,
            log: [{ action: { trainer, pokemon: actingPosition!, action: { ...action, probability: -1 }, slot: { slot: target.slot }}, description }]
        };
    });
}

function applyFieldEffects(field: Field, attackerSide: Side, defenderSide: Side, move: Move): void {
    switch(move.name) {
        case 'Stealth Rock':
            defenderSide.isSR = true;
            break;
        case 'Spikes':
            defenderSide.spikes = (defenderSide.spikes || 0) + 1;
            break;
    }
}
