import { calculate, Field, Move, Pokemon, Result } from '@smogon/calc';
import { Generation, MoveName } from '@smogon/calc/dist/data/interface';
import { gen, RNGStrategy } from '../configuration';
import { MoveScore } from "./moveScore";
import { ActivePokemon, BattleFieldState, CPUMoveConsideration, MoveConsideration, MoveResult, PokemonPosition, Trainer } from './moveScoring.contracts';
import { calculateCpuMove, MoveProbability } from './phases/battle/cpu-move-selection';
import { PossibleTrainerAction } from './phases/battle/move-selection.contracts';
import { canFlinch, combinePerHitDamageRolls, curHPPercentage, getFinalSpeed, getTypeEffectiveness, hasAnyBoosts, hasBerry, isGrounded, isSoundBased, isSuperEffective, isTargetImmuneToMoveKind, processCartesianProduct } from './utils';

export function scoreCPUMoves(cpuResults: Result[], playerMove: MoveResult, state: BattleFieldState): MoveScore[] {
    let moveResults = toMoveResults(cpuResults);
    const moveResultsMap = new Map<string, number>();

    const getMaxScoringMoves: (rollDamage: number[]) => MoveProbability[] =([m1RollDamage, m2RollDamage, m3RollDamage, m4RollDamage]): MoveProbability[] => {
        let map = new Map<MoveResult, number>();
        
        if (m1RollDamage !== undefined) map.set(moveResults[0], m1RollDamage);
        if (m2RollDamage !== undefined) map.set(moveResults[1], m2RollDamage);
        if (m3RollDamage !== undefined) map.set(moveResults[2], m3RollDamage);
        if (m4RollDamage !== undefined) map.set(moveResults[3], m4RollDamage);

        let damageRolls = new DamageRolls(map);
        const considerations = getCpuMoveConsiderations(moveResults, playerMove, damageRolls, state);
        let results = scoreConsiderations(considerations);
        return calculateCpuMove(results);
    };
    // TODO: This isn't quite right. This treats the damage roll as shared across each hit, when really it's combinitoric.
    const flattenMultiHitMoves = (rollsPerHit: number[][]) => {
        let flattened = [...rollsPerHit[0]];
        
        for (let hitIndex = 1; hitIndex < rollsPerHit.length; hitIndex++) {
            for (let i = 0; i < flattened.length; i++) {
                flattened[i] += rollsPerHit[hitIndex][i];
            }
        }

        return flattened;
    }

    const weightedRolls = moveResults.map(move => {
        const counts = new Map<number, number>();
        for (const damage of flattenMultiHitMoves(move.damageRollsPerHit)) {
            counts.set(damage, (counts.get(damage) ?? 0) + 1);
        }
        return [...counts];
    });

    let totalCombinationsScored = 0;
    processCartesianProduct(weightedRolls, rolls => {
        // Each unique tuple stands for the product of its per-move roll counts.
        const multiplicity = rolls.reduce((product, [, count]) => product * count, 1);
        totalCombinationsScored += multiplicity;
        const maxScoringMoves = getMaxScoringMoves(rolls.map(([damage]) => damage));
        for (let maxScoreMove of maxScoringMoves) {
            const name = maxScoreMove.move.move.name;
            moveResultsMap.set(name, (moveResultsMap.get(name) ?? 0) + maxScoreMove.probability * multiplicity);
        }
    });

    let compressedResults: MoveScore[] = [];
    for (let [moveName, count] of moveResultsMap.entries()) {
        let score = new MoveScore(
            moveResults.find(m => m.move.name === moveName)!);
            score.addScore(1, count/totalCombinationsScored);
        compressedResults.push(score);
    }

    return compressedResults;
}

function scoreConsiderations(movesToConsider: CPUMoveConsideration[]): MoveScore[] {
    let moveScores = [];
    for (let potentialMove of movesToConsider) {
        let moveScore = new MoveScore(potentialMove.result);
        moveScores.push(moveScore);
    }

    // Apply other move-specific scoring
    for (let i = 0; i < movesToConsider.length; i++) {
        let potentialMove = movesToConsider[i];
        let moveScore = moveScores[i];
        
        if (potentialMove.isDamagingMove) {
            allDamagingMoves(moveScore, potentialMove);
            damagingPriorityMoves(moveScore, potentialMove);
            damagingTrappingMoves(moveScore);
            damagingSpeedReductionMoves(moveScore, potentialMove);
            damagingAttackSpAttackReductionWithGuarnateedEffect(moveScore, potentialMove);
            damagingMinus2SpDefReductionWithGuaranteedEffect(moveScore);
        }

        specificMoves(moveScore, potentialMove);
        generalSetup(moveScore, potentialMove);
        offensiveSetup(moveScore, potentialMove);
        defensiveSetup(moveScore, potentialMove);
        // specificSetup(moveScore, potentialMove);
        // recovery(moveScore, potentialMove);
    }

    return moveScores;
}

export class DamageRolls {
    private readonly maxDamagingMove: [MoveResult, number] = undefined!;
    private readonly moveNameToDamageRollCappedAtDefenderHP: Map<string, number> = new Map();

    constructor(moveNameToAllHitsCombinedDamageRoll: Map<MoveResult, number>) {
        for (let [result, damageRoll] of moveNameToAllHitsCombinedDamageRoll.entries()) {
            this.moveNameToDamageRollCappedAtDefenderHP.set(
                result.move.name, 
                Math.min(damageRoll, result.defender.curHP()));
            if (!isQualifiedForHighestDamageMove(result.move))
                continue;
            if (!this.maxDamagingMove || 
                (damageRoll > this.maxDamagingMove[1]))
                this.maxDamagingMove = [result, damageRoll];
        }
    }

    public static fromMaxRolls(moveResults: MoveResult[]): DamageRolls {
        let maxRolls = new Map<MoveResult, number>();
        for (let result of moveResults) {
            maxRolls.set(result, combinePerHitDamageRolls(result.highestRollPerHitDamage));
        }
        return new DamageRolls(maxRolls);
    }

    public getAllHitDamageCappedAtDefenderHP(moveResult: MoveResult): number {
        return this.moveNameToDamageRollCappedAtDefenderHP.get(moveResult.move.name)!;
    }

    public isHighestDamage(moveResult: MoveResult): boolean {
        return this.getAllHitDamageCappedAtDefenderHP(moveResult) === this.getAllHitDamageCappedAtDefenderHP(this.maxDamagingMove[0]);
    }
}

export function getCpuMoveConsiderations(cpuResults: MoveResult[], playerMove: MoveResult, damageRolls: DamageRolls,  state: BattleFieldState): CPUMoveConsideration[] {
    const aiMon = cpuResults[0].attacker;
    const playerMon = cpuResults[0].defender;
    const aiMonPosition = state.cpu.getActivePokemon(aiMon) || new PokemonPosition(aiMon, true);
    const aiPartner = state.cpu.active.find(p => !p.pokemon.equals(aiMon))?.pokemon;
    // Both combatants' calculated stats already account for weather suppression.
    const finalAISpeed = aiMon.stats.spe;
    const finalPlayerSpeed = playerMon.stats.spe;
    const finalAIPartnerSpeed = aiPartner && getFinalSpeed(aiPartner, state.cpuField, state.cpuSide);
    const aiIsFaster: boolean = finalAISpeed >= finalPlayerSpeed;
    const aiPartnerIsFaster: boolean | undefined = aiPartner && finalAIPartnerSpeed! >= finalPlayerSpeed;
    const aiIsFasterAfterPlayerParalysis = !playerMon.hasStatus('par') && finalAISpeed > finalPlayerSpeed * 0.5;

    // Not quite
    let movesToConsider = cpuResults.map<CPUMoveConsideration>(r => {
        const allhitDamageCappedAtDefenderHP = damageRolls.getAllHitDamageCappedAtDefenderHP(r);
        const kos = allhitDamageCappedAtDefenderHP === r.defender.curHP();
        const lowestRollTotalHitsHpPercentage = r.lowestRollPerHitHpPercentage.reduce((a, b) => a + b, 0);
        const highestRollTotalHitsHpPercentage = r.highestRollPerHitHpPercentage.reduce((a, b) => a + b, 0);
        return {
            result: r,
            lowestRollTotalHitsHpPercentage,
            highestRollTotalHitsHpPercentage,
            kos: kos,
            isDamagingMove: r.move.category !== 'Status',
            isHighestDamagingMove: damageRolls.isHighestDamage(r),
            aiIsFaster,
            aiPartner,
            aiPartnerIsFaster,
            aiIsSlower: !aiIsFaster,
            aiIsFasterAfterPlayerParalysis,
            aiWillOHKOPlayer: kos,
            playerMon,
            aiMon,
            playerMove,
            playerWillKOAI: playerMove.highestRollPerHitDamage.reduce((a, b) => a + b, 0) >= aiMon.curHP() && !savedFromKO(aiMon),
            playerWill2HKOAI: playerMove.highestRollPerHitDamage.reduce((a, b) => a + b, 0) * 2 >= aiMon.curHP(),
            aiOutdamagesPlayer: allhitDamageCappedAtDefenderHP > playerMove.highestRollPerHitDamage.reduce((a, b) => a + b, 0),
            aiMonFirstTurnOut: !!aiMonPosition.firstTurnOut,
            lastTurnCPUMove: undefined, // TODO: Track last move as volatile status?
            field: state.field,
            aiCanKOPlayer: false,
        };
    });

    const aiCanKOPlayer = movesToConsider.some(m => m.kos && m.isDamagingMove);
    for (const consideration of movesToConsider) {
        consideration.aiCanKOPlayer = aiCanKOPlayer;
    }

    return movesToConsider;
}

export function damagingAttackSpAttackReductionWithGuarnateedEffect(moveScore: MoveScore, considerations: CPUMoveConsideration): void {
    if (considerations.isHighestDamagingMove)
        return;

    const attackDroppingMoves = ['Trop Kick'];
    const specialAttackDroppingMoves = ['Skitter Smack'];
    const defenderIsAffected = !moveScore.move.defender.hasAbility('Contrary', 'Clear Body', 'White Smoke');

    if (attackDroppingMoves.includes(moveScore.move.move.name)) {
        moveScore.addScore(defenderIsAffected && hasPhysicalMoves(considerations.playerMon) ? 6 : 5);
    }
    else if (specialAttackDroppingMoves.includes(moveScore.move.move.name)) {
        moveScore.addScore(defenderIsAffected && hasSpecialMoves(considerations.playerMon) ? 6 : 5);
    }

    // If it is a Double battle and the move is spread:
    // Additional +1
}

export function damagingMinus2SpDefReductionWithGuaranteedEffect(moveScore: MoveScore): void {
    if (moveScore.move.move.named('Acid Spray'))
        moveScore.addScore(6);
}

export function hasSpecialMoves(pokemon: Pokemon): boolean {
    return !!pokemon.moves.find(m => createMove(pokemon, m).category === 'Special');
}

export function hasPhysicalMoves(pokemon: Pokemon): boolean {
    return !!pokemon.moves.find(m => createMove(pokemon, m).category === 'Physical');
}

export function damagingTrappingMoves(moveScore: MoveScore): void {
    if (['Whirlpool', 'Fire Spin', 'Sand Tomb', 'Magma Storm', 'Infestation', 'Jaw Lock'].includes(moveScore.move.move.name)) {
        moveScore.addAlternativeScores(6, 0.8, 8);
    }
}

export function damagingSpeedReductionMoves(moveScore: MoveScore, considerations: CPUMoveConsideration): void {
    if (considerations.isHighestDamagingMove)
        return;

    const defenderIsAffected = !moveScore.move.defender.hasAbility('Contrary', 'Clear Body', 'White Smoke');
    if (['Icy Wind', 'Rock Tomb', 'Mud Shot', 'Low Sweep'].includes(moveScore.move.move.name)) {
        moveScore.addScore(defenderIsAffected && considerations.aiIsSlower ? 6 : 5);
    }
    //     If it is a Double battle and the move is Icy Wind or Electroweb:
    //    Additional +1
    if (considerations.field.gameType === 'Doubles' && ['Icy Wind', 'Electroweb'].includes(moveScore.move.move.name)) {
        moveScore.addScore(1);
    }
}

export function damagingPriorityMoves(moveScore: MoveScore, considerations: CPUMoveConsideration): void {
    if (considerations.result.move.priority > 0 && considerations.aiIsSlower && considerations.playerWillKOAI) {
        moveScore.addScore(11);
    }
}

export function allDamagingMoves(moveScore: MoveScore, considerations: CPUMoveConsideration): void {
    if (considerations.result.move.category === 'Status')
        return;

    /*
            All damaging moves:

            AI will roll a random damage roll for all of its attacking moves*, and the highest 
            damaging move gets the following score:
                +6 (~80%), +8 (~20%)
        	
            If multiple moves kill, then they are all considered the highest damaging move and 
            all get this score.
            */
    if ((considerations.isHighestDamagingMove || considerations.kos) && isQualifiedForHighestDamageMove(considerations.result.move)) {
        moveScore.addAlternativeScores(6, 0.8, 8, 0.2);
    }

    // If a damaging move kills:
    if (considerations.kos) {
        // If AI mon is faster, or the move has priority and AI is slower:
        if (considerations.aiIsFaster || (considerations.aiIsSlower && considerations.result.move.priority > 0)) {
            moveScore.addScore(6);
        }

        if (!considerations.aiIsFaster) {
            moveScore.addScore(3);
        }

        if (considerations.aiMon.hasAbility('Moxie', 'Beast Boost', 'Chilling Neigh', 'Grim Neigh')) {
            moveScore.addScore(1);
        }
    }

    /*
    If a damaging move has a high crit chance and is Super Effective on the target:
        Additional +1 (50%), no score boost other 50%
    */
    if (isSuperEffective(considerations.result.move.type, considerations.playerMon) && hasHighCritChance(considerations.result.move)) {
    	moveScore.addScore(1, 0.5);
    }
}

export function specificMoves(moveScore: MoveScore, consideration: CPUMoveConsideration): void {
    const moveName = moveScore.move.move.name;

    if (isTargetImmuneToMoveKind(moveScore.move.move, consideration.playerMon, consideration.field)) {
        moveScore.never();
        return;
    }

    switch (moveName) {
        case 'Future Sight':
            moveScore.addScore(
                consideration.aiIsFaster && consideration.playerWillKOAI ?
                    8 : 6);
            break;
        case 'Relic Song':
            if (moveScore.move.attacker.named('Meloetta')) {
                moveScore.addScore(10);
            }
            else {
                moveScore.addScore(-20);
            }
            break;
        case 'Sucker Punch':
            if (consideration.lastTurnCPUMove?.named('Sucker Punch')) {
                moveScore.addScore(-2, 0.5);
            }
            break;
        case 'Pursuit':
            if (consideration.kos) {
                moveScore.addScore(10);
            }
            else {
                const playerHPPercentage = consideration.playerMon.curHP() / consideration.playerMon.maxHP();
                if (playerHPPercentage < 0.2)
                    moveScore.addScore(10);
                if (playerHPPercentage < 0.4)
                    moveScore.addScore(8, 0.5);
                if (consideration.aiIsFaster)
                    moveScore.addScore(3);
            }
            break;
        case 'Fell Stinger':
            if (consideration.aiMon.boosts.atk < 6 && consideration.kos) {
                if (consideration.aiIsFaster) {
                    moveScore.setAlternativeScores(21, 0.8, 23);
                }
                else {
                    moveScore.addAlternativeScores(15, 0.8, 17);
                }
            }
            break;
        case 'Rollout':
            moveScore.setScore(7);
            break;
        case 'Stealth Rock':
            if (consideration.field.defenderSide.isSR)
                break;

            if (consideration.aiMonFirstTurnOut) {
                moveScore.addAlternativeScores(8, 0.25, 9);
            }
            else {
                moveScore.addAlternativeScores(6, 0.25, 7);
            }
            break;
        case 'Spikes':
        case 'Toxic Spikes':
            if (consideration.aiMonFirstTurnOut) {
                moveScore.addAlternativeScores(8, 0.25, 9);
            }
            else {
                moveScore.addAlternativeScores(6, 0.25, 7);
            }
            if (consideration.field.defenderSide.spikes) // TODO: Not quite, but there's not field toxic spikes
                moveScore.addScore(-1);
            break;
        case 'Sticky Web':
            if (consideration.field.defenderSide.isStickyWebs) {
                moveScore.never();
                break;
            }

            if (consideration.aiMonFirstTurnOut) {
                moveScore.addAlternativeScores(9, 0.25, 12);
            }
            else {
                moveScore.addAlternativeScores(6, 0.25, 9);
            }
            break;
        case 'Protect':
        case "King's Shield":
            moveScore.addScore(6);
            if (consideration.aiMon.hasStatus('psn', 'brn')) // TOOD: Not quite
                moveScore.addScore(-2);
            if (consideration.playerMon.hasStatus('psn', 'brn')) // TOOD: Not quite
                moveScore.addScore(1);
            if (consideration.aiMonFirstTurnOut) // TOOD: Not quite
                moveScore.addScore(-1);
            if ((consideration.aiMon.hasStatus('psn') && consideration.aiMon.curHP() <= Math.floor(consideration.aiMon.maxHP() / 8)) ||
                (consideration.aiMon.hasStatus('brn') && consideration.aiMon.curHP() <= Math.floor(consideration.aiMon.maxHP() / 16)))
                moveScore.never();
            if (consideration.lastTurnCPUMove?.named('Protect', `King's Shield`))
                moveScore.never(0.5);
            // TODO:    If AI used protect last 2 turns, never uses protect this turn.

            break;
        case 'Fling':
            if (consideration.aiPartner) {
                if (consideration.aiMon.hasItem('Salac Berry')) {
                    if (consideration.aiPartner.hasItem('Weakness Policy') &&
                        isSuperEffective('Dark', consideration.aiPartner)) {
                        moveScore.addScore(12);
                    }
                    else {
                        moveScore.addScore(9);
                    }
                }
            }
            break;
        case 'Role Play':
            if (consideration.aiPartner) {
                if (consideration.aiPartner.hasAbility('Huge Power', 'Pure Power', 'Protean', 'Tough Claws') &&
                    !consideration.aiMon.hasAbility('Huge Power', 'Pure Power', 'Protean', 'Tough Claws')) {
                        moveScore.addScore(9);
                }
                else {
                    moveScore.addScore(-20);
                }
            }
            break;
        case 'Shadow Sneak':
        case 'Aqua Jet':
        case 'Ice Shard':
            if (consideration.field.gameType == 'Doubles' && consideration.aiPartner && consideration.aiPartner.hasItem('Weakness Policy') &&
                isSuperEffective(moveScore.move.move.type, consideration.aiPartner)) {
                moveScore.setScore(12); // "these get a score of +12 total."
            }
            break;
        case 'Magnitude':
            if (consideration.aiPartner) {
                const partnerGrounded = isGrounded(consideration.aiPartner, consideration.field);
                if (!partnerGrounded || consideration.aiPartner.moves.includes('Magnet Rise' as MoveName)) {
                    moveScore.addScore(2);
                }
                else if (partnerGrounded) {
                    if (consideration.aiPartner.hasType('Fire', 'Poison', 'Electric', 'Rock')) {
                        moveScore.addScore(-10);
                    }
                    else {
                        moveScore.addScore(-3);
                    }
                }
            }
            break;
        case 'Imprison':
            if (consideration.playerMon.moves.some(playerMove => consideration.aiMon.moves.includes(playerMove))) {
                moveScore.addScore(9);
            }
            else {
                moveScore.setScore(-20);
            }
            break;
        case 'Baton Pass':
            if (hasAnyBoosts(consideration.aiMon)) {
                moveScore.addScore(15);
            }
            break;
        case 'Tailwind':
            if (consideration.field.attackerSide.isTailwind)
                break;

            if (consideration.aiIsSlower || !consideration.aiPartnerIsFaster) {
                moveScore.addScore(9);
            }
            else {
                moveScore.addScore(5);
            }
            break;
        case 'Trick Room':
            moveScore.addScore(consideration.aiIsSlower ? 10 : 5);
            if (consideration.field.isTrickRoom)
                moveScore.setScore(-20);
            break;
        case 'Fake Out':
            if (!consideration.aiMonFirstTurnOut || consideration.playerMon.hasAbility('Inner Focus'))
                moveScore.never();
            else
                moveScore.addScore(9);
            break;
        case 'Helping Hand':
        case 'Follow Me':
            // TODO:
            // AI will not use either of these moves if their partner is also using this move, or their partner is   
            // using a Status move
            moveScore.addScore(6);
            break;
        case 'Final Gambit':
            if (consideration.aiIsFaster && consideration.aiMon.curHP() > consideration.playerMon.curHP())
                moveScore.addScore(8);
            else if (consideration.aiIsFaster && consideration.playerWillKOAI)
                moveScore.addScore(7);
            else
                moveScore.addScore(6);
            break;
        case 'Electric Terrain':
        case 'Grassy Terrain':
        case 'Misty Terrain':
        case 'Psychic Terrain':
            if (consideration.field.terrain && `${consideration.field.terrain} Terrain` === moveName) {
                moveScore.never();
            }
            else {
                moveScore.addScore(consideration.aiMon.hasItem('Terrain Extender') ? 9 : 8);
            }
            break;
        case 'Light Screen':
        case 'Reflect':
            if (moveName === 'Light Screen' && consideration.field.attackerSide.isLightScreen ||
                moveName === 'Reflect' && consideration.field.attackerSide.isReflect) {
                moveScore.never();
                break;
            }

            moveScore.addScore(6);
            if (moveName === 'Light Screen' && hasSpecialMoves(consideration.playerMon) ||
                moveName === 'Reflect' && hasPhysicalMoves(consideration.playerMon)) {

                if (consideration.aiMon.hasItem('Light Clay'))
                    moveScore.addScore(1);
                moveScore.addScore(1, 0.5);
            }
            break;
        case 'Substitute':
            moveScore.addScore(6);
            if (consideration.playerMon.hasStatus('slp')) {
                moveScore.addScore(2);
            }
            if (consideration.playerMon.hasStatus('slp')) {
                // TODO: Leech seeded
            }
            moveScore.addScore(-1, 0.5);

            if (consideration.playerMon.moves.some(m => isSoundBased(m))) {
                moveScore.addScore(-8);
            }
            if (curHPPercentage(consideration.aiMon) <= 0.5 || consideration.playerMon.hasAbility('Infiltrator')) {
                moveScore.addScore(-20);
            }
            break;
        case 'Explosion':
        case 'Self-Destruct':
        case 'Misty Explosion': {
            const currentHpPercentage = curHPPercentage(consideration.aiMon);
            if (currentHpPercentage < 0.1) {
                moveScore.addScore(10);
            }
            else if (currentHpPercentage < 0.33) {
                moveScore.addAlternativeScores(8, 0.7, 0, 0.3);
            }
            else if (currentHpPercentage < 0.66) {
                moveScore.addAlternativeScores(7, 0.5, 0, 0.5);
            }
            else {
                moveScore.addAlternativeScores(7, 0.05, 0, 0.95);
            }
            
            if (getTypeEffectiveness(consideration.result.move.type, consideration.playerMon) === 0) {
                moveScore.never();
            }
            /*
            TODO: 
            AI will not use a Boom move if the target is immune, or if the AI mon is the last mon   
    and the player has more than one mon alive.   
      
    If both AI and player are on their last mon, then the Boom move will get a -1 applied  
    to its score
            */
            break;
        }
        case 'Memento': {
            const currentHpPercentage = curHPPercentage(consideration.aiMon);
            if (currentHpPercentage < 0.1) {
                moveScore.addScore(16);
            }
            else if (currentHpPercentage < 0.33) {
                moveScore.addAlternativeScores(14, 0.7, 6, 0.3);
            }
            else if (currentHpPercentage < 0.66) {
                moveScore.addAlternativeScores(13, 0.5, 6, 0.5);
            }
            else {
                moveScore.addAlternativeScores(13, 0.05, 6, 0.95);
            }
            // TODO: AI will not use Memento if the AI is on its last mon.  
            break;
        }
        case 'Thunder Wave':
        case 'Stun Spore':
        case 'Glare':
        case 'Nuzzle':
        case 'Zap Cannon':
            if (consideration.playerMon.hasStatus('par'))
                return moveScore.never();

            if (consideration.aiIsSlower && consideration.aiIsFasterAfterPlayerParalysis ||
                consideration.aiMon.moves.includes('Hex' as MoveName) ||
                consideration.aiMon.moves.some(m => canFlinch(m))
                // consideration.playerMon.isInfatuated || confused
            ) {
                moveScore.addScore(8);
            }
            else {
                moveScore.addScore(7);
            }
            moveScore.addAlternativeScores(-1, 0.5, 0)
            break;
        case 'Belch':
            if (hasBerry(consideration.aiMon))
                moveScore.setScore(-20);
            break;
        case 'Yawn':
        case 'Dark Void':
        case 'Hypnosis':
        case 'Sing':
        case 'Grass Whistle':
        case 'Lovely Kiss':
        case 'Sleep Powder':
        case 'Spore':
            sleepMoves(moveScore, consideration);
            break;
    }
}

/**
 * Yawn, Dark Void, and all other non-damaging sleep moves (i.e. Grasswhistle, Sing):
 *   Starts at +6
 *   25% of the time, AI considers the following conditions (assuming it sees no kill):
 *     If player mon can be put to sleep: Additional +1
 *       If above is true, and AI has Dream Eater or Nightmare, and player does not have Snore or Sleep Talk: Additional +1
 *       If AI or AI's partner has Hex: Additional +1
 *   The other 75% of the time: No additional bonuses, so just +6
 */
export function sleepMoves(moveScore: MoveScore, consideration: CPUMoveConsideration): void {
    if (!canBePutToSleep(consideration.playerMon, consideration.field))
        return moveScore.never();

    moveScore.addScore(6);
    if (consideration.aiCanKOPlayer)
        return;

    let bonus = 1;
    if (consideration.aiMon.moves.some(m => ['Dream Eater', 'Nightmare'].includes(m)) &&
        !consideration.playerMon.moves.some(m => ['Snore', 'Sleep Talk'].includes(m))) {
        bonus += 1;
    }
    if (consideration.aiMon.moves.includes('Hex' as MoveName) || consideration.aiPartner?.moves.includes('Hex' as MoveName)) {
        bonus += 1;
    }
    moveScore.addScore(bonus, 0.25);
}

export function canBePutToSleep(pokemon: Pokemon, field: Field): boolean {
    if (pokemon.status)
        return false;

    if (pokemon.hasAbility('Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose', 'Purifying Salt'))
        return false;

    if (pokemon.hasAbility('Leaf Guard') && field.hasWeather('Sun', 'Harsh Sunshine'))
        return false;

    if (field.hasTerrain('Electric', 'Misty') && isGrounded(pokemon, field))
        return false;

    return true;
}

export function generalSetup(moveScore: MoveScore, consideration: CPUMoveConsideration): void {
    if (![
        'Power-Up Punch',
        'Swords Dance',
        'Howl',
        'Stuff Cheeks',
        'Barrier',
        'Acid Armor',
        'Iron Defense',
        'Cotton Guard',
        'Charge Beam',
        'Tail Glow',
        'Nasty Plot',
        'Cosmic Power',
        'Bulk Up',
        'Calm Mind',
        'Dragon Dance',
        'Coil',
        'Hone Claws',
        'Quiver Dance',
        'Shift Gear',
        'Shell Smash',
        'Growth',
        'Work Up',
        'Curse',
        'Coil',
        'No Retreat'
    ].includes(moveScore.move.move.name))
        return;
    if (consideration.playerWillKOAI ||
        consideration.playerMon.hasAbility('Unaware') && !['Power-Up Punch', 'Swords Dance', 'Howl'].includes(moveScore.move.move.name))
        return moveScore.addScore(-20);
}

export function offensiveSetup(moveScore: MoveScore, consideration: CPUMoveConsideration): void {
    if (![
        'Dragon Dance',
        'Shift Gear',
        'Swords Dance',
        'Howl',
        'Sharpen',
        'Meditate',
        'Hone Claws'
    ].includes(moveScore.move.move.name))
        return;

    moveScore.addScore(6);
    if (consideration.playerMon.hasStatus('frz', 'slp')) // Not quite
        moveScore.addScore(3);

    if (consideration.aiIsSlower && consideration.playerWill2HKOAI)
        moveScore.addScore(-5);
}

export function defensiveSetup(moveScore: MoveScore, consideration: CPUMoveConsideration): void {
    if (![
        'Acid Armor',
        'Barrier',
        'Cotton Guard',
        'Harden',
        'Iron Defense',
        'Stockpile',
        'Cosmic Power'
    ].includes(moveScore.move.move.name))
        return;

    moveScore.addScore(6);

    if (consideration.aiIsSlower && consideration.playerWill2HKOAI)
        moveScore.addScore(-5);

    if (consideration.playerMon.hasStatus('frz', 'slp')) // Not quite
        moveScore.addScore(2, 0.95);

    //  If the move boosts Defense and Special Defense:
    if (['Stockpile',
        'Cosmic Power'].includes(moveScore.move.move.name) &&
        consideration.aiMon.boosts.def < 2 || consideration.aiMon.boosts.spd < 2)
        moveScore.addScore(2);

}

export function hasHighCritChance(move: Move): boolean {
    return [
        'Night Slash',
        'Air Cutter',
        'Attack Order',
        'Crabhammer',
        'Cross Chop',
        'Karate Chop',
        'Cross Poison',
        'Leaf Blade',
        'Poison Tail',
        'Psycho Cut',
        'Razor Leaf',
        'Razor Wind',
        'Slash',
        'Stone Edge',
    ].includes(move.name);
}

export function isPlayerSelectableMove(move: Move): boolean {
    return !isSelfFaintingMove(move);
}

function isSelfFaintingMove(move: Move): boolean {
    return ['Explosion', 'Misty Explosion', 'Self-Destruct'].includes(move.name);
}

function isQualifiedForHighestDamageMove(move: Move): boolean {
    return ![
        'Explosion', 
        'Relic Song',
        'Meteor Beam',
        'Whirlpool',
        'Future Sight',
        'Wrap',
        'Bind',
        'Fire Spin',
        'Sand Tomb',
        'Magma Storm',
        'Self-Destruct', 
        'Misty Explosion', 
        'Final Gambit'
    ].includes(move.name);
}

export function findHighestDamageMove(moveResults: MoveResult[]): MoveResult {
    let maxDamageMove: MoveResult = moveResults[0];
    for (let result of moveResults) {
        const resultDamage = result.highestRollPerHitDamage.reduce((a, b) => a + b, 0);
        const maxDamage = maxDamageMove.highestRollPerHitDamage.reduce((a, b) => a + b, 0);
        if (resultDamage > maxDamage)
            maxDamageMove = result;
    }

    return maxDamageMove;
}

export function toMoveResults(results: Result[]): MoveResult[] {
    return results.map(toMoveResult);
}

export function toMoveResult(result: Result): MoveResult {
    const isSingleDamageRoll = (damage: Result['damage']): damage is number => typeof damage === 'number';
    const isMultiDamageRollOfSingleHitMove = (damage: Result['damage']): damage is number[] => !isSingleDamageRoll(damage) && typeof damage[0] === 'number';
    const normalizedDamageRollsByHit: number[][] = isSingleDamageRoll(result.damage) ? [[result.damage]] :
        isMultiDamageRollOfSingleHitMove(result.damage) ? [result.damage] :
        result.damage;
    let lowestHitDamage = normalizedDamageRollsByHit.map(hitRolls => hitRolls[0]);
    let highestHitDamage = normalizedDamageRollsByHit.map(hitRolls => hitRolls[hitRolls.length - 1]);
    
    let getPerHitDamagePct = (hitDamage: number) => hitDamage / result.defender.stats.hp * 100;
    return {
        attacker: result.attacker,
        defender: result.defender,
        move: result.move,
        damageRollsPerHit: normalizedDamageRollsByHit,
        lowestRollPerHitDamage: lowestHitDamage,
        lowestRollPerHitHpPercentage: lowestHitDamage.map(getPerHitDamagePct),
        highestRollPerHitDamage: highestHitDamage,
        highestRollPerHitHpPercentage: highestHitDamage.map(getPerHitDamagePct),
    };
}

export function savedFromKO(pokemon: Pokemon): boolean {
    return hasLifeSavingAbility(pokemon) || hasLifeSavingItem(pokemon);
}

export function moveKillsAttacker(moveResult: MoveResult): boolean {
    return isSelfFaintingMove(moveResult.move) ||
        !!(moveResult.move.recoil && moveResult.attacker.curHP() <= moveResult.move.recoil[0]);
}

export function moveWillFail(pokemonSide: ActivePokemon, consideration: MoveConsideration): boolean {
    if (!pokemonSide.firstTurnOut && ['First Impression', 'Fake Out'].includes(consideration.result.move.name))
        return true;

    return false;
}

export function hasLifeSavingItem(pokemon: Pokemon): boolean {
    return pokemon.hasItem('Focus Sash') && pokemon.curHP() === pokemon.maxHP();
}

export function hasLifeSavingAbility(pokemon: Pokemon): boolean {
    return pokemon.hasAbility('Sturdy') && pokemon.curHP() === pokemon.maxHP();
}

export function canUseDamagingMoves(pokemon: Pokemon): boolean {
    return pokemon.moves.map(m => createMove(pokemon, m)).some(m => m.category !== 'Status');
}

/** Creates a Move as used by a particular pokemon. This will account for things like skill link, item boosts, etc in damage calcs */
export function createMove(pokemon: Pokemon, moveName: string | Move): Move {
    if (moveName && typeof moveName !== "string")
        moveName = moveName.name;

    return new Move(pokemon.gen, moveName as string, { ability: pokemon.ability, item: pokemon.item, species: pokemon.species.name });
}

/**
 * Returns an array of Result objects, one for each move the attacker has (up to 4).
 * @param gen 
 * @param attacker 
 * @param defender 
 * @param attackerField 
 * @returns 
 */
export function calculateAllMoves(gen: Generation, attacker: Pokemon, defender: Pokemon, attackerField: Field): Result[] {
    var results = [];
    for (var i = 0; i < attacker.moves.length; i++) {
        results[i] = calculateDamage(gen, attacker, defender, createMove(attacker, attacker.moves[i]), attackerField);
    }
    return results;
}

/** Wraps the calc to account for moves it doesn't implement. */
export function calculateDamage(gen: Generation, attacker: Pokemon, defender: Pokemon, move: Move, field: Field): Result {
    const result = calculateWithoutDownload(gen, attacker, defender, move, field);
    if (move.named('Super Fang')) {
        // Super Fang halves the target's current HP. In Run & Bun it's a Dark move, so it still has to land (e.g. not blocked by Protect or an ability).
        const probe = new Move(move.gen, move.name, { ability: move.ability, item: move.item, species: move.species, overrides: { basePower: 1, type: 'Dark' } });
        if ([calculateWithoutDownload(gen, attacker, defender, probe, field).damage].flat(2).some(damage => damage > 0))
            result.damage = Math.max(1, Math.floor(defender.curHP() / 2));
    }
    return result;
}

/**
 * The calc applies Download on every calculation against the current target. The simulator applies it once on
 * switch-in instead, so hide the ability from the calc to avoid double (or retargeted) boosts.
 */
function calculateWithoutDownload(gen: Generation, attacker: Pokemon, defender: Pokemon, move: Move, field: Field): Result {
    const hideDownload = (pokemon: Pokemon) => {
        if (!pokemon.hasAbility('Download')) return pokemon;
        const clone = pokemon.clone();
        clone.ability = undefined;
        return clone;
    };
    const result = calculate(gen, hideDownload(attacker), hideDownload(defender), move, field);
    result.attacker.ability = attacker.ability;
    result.defender.ability = defender.ability;
    return result;
}

export function calculateMoveResult(attacker: Pokemon, defender: Pokemon, moveName: string, field: Field, attackerRng: RNGStrategy): MoveResult;
export function calculateMoveResult(attacker: Pokemon, defender: Pokemon, move: Move, field: Field, attackerRng: RNGStrategy): MoveResult;
export function calculateMoveResult(attacker: Pokemon, defender: Pokemon, moveOrMoveName: string | Move, field: Field, attackerRng: RNGStrategy): MoveResult {
    let move = typeof moveOrMoveName === 'string' ? createMove(attacker, moveOrMoveName) : moveOrMoveName;
    if (attackerRng.willMoveCrit(move)) {
        move = move.clone();
        move.isCrit = true;
    }
    let calcResult = calculateDamage(gen, attacker, defender, move, field);
    let moveResult = toMoveResult(calcResult);
    return moveResult;
}

export function hasMegaStone(pokemon: Pokemon): boolean {
    return !!(pokemon.item && pokemon.item.endsWith('ite'));
}

export function isMegaEvolution(pokemon: Pokemon): boolean {
    return pokemon.name.endsWith("-Mega");
}

export function isMegaEvolutionOf(baseForm: Pokemon, megaForm: Pokemon): boolean {
    if (!isMegaEvolution(megaForm))
        return false;

    if (!canMegaEvolve(baseForm))
        return false;

    return baseForm.name === megaForm.name.replace("-Mega", "");
}

export function canMegaEvolve(pokemon: Pokemon): boolean {
    return hasMegaStone(pokemon) && !pokemon.name.endsWith("-Mega");
}

export function megaEvolve(pokemon: Pokemon): Pokemon {
    if (!canMegaEvolve(pokemon))
        throw new Error(`${pokemon.name} cannot mega evolve`);

    let megaForme = Pokemon.getForme(pokemon.gen, pokemon.species.name, pokemon.item);
    return new Pokemon(pokemon.gen, megaForme, {
        item: pokemon.item,
        nature: pokemon.nature,
        moves: pokemon.moves,
        curHP: pokemon.curHP(),
        ivs: pokemon.ivs,
        boosts: pokemon.boosts
    });
}

export function getLockedMoveAction(state: BattleFieldState, trainer: Trainer, activeIndex: number): PossibleTrainerAction | undefined {
    const actingPosition = trainer.active[activeIndex];
    let volatileStatus = actingPosition.volatileStatus;
    if (!volatileStatus)
        return;

    if (!volatileStatus.chargingMove)
        return;

    const chargingMove = new Move(gen, volatileStatus.chargingMove);
    return {
        pokemon: actingPosition,
        action: {
            type: 'move',
            pokemon: actingPosition.pokemon,
            move: {
                move: chargingMove,
                target: { type: 'opponent', slot: 0 } // Default to first opponent
            },
            probability: 1
        },
        slot: { slot: activeIndex },
        trainer: trainer
    };
}