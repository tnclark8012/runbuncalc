import { Field, MEGA_STONES, Move, Pokemon, StatsTable } from '@smogon/calc';
import { Terrain } from '@smogon/calc/dist/data/interface';
import { getRecoil, getRecovery } from '@smogon/calc/dist/desc';
import { gen, RNGStrategy } from '../../../configuration';
import { isContactMove } from '../../move-properties';
import { calculateMoveResult, createMove } from '../../moveScoring';
import { MoveResult } from '../../moveScoring.contracts';
import { applyBoost, applyFormeChangeAfterMove, getHPAfterDamage, getPercentageOfMaxHP, isSuperEffective, isTargetImmuneToMoveKind } from '../../utils';

export interface SpreadMoveState {
	didDamage: boolean;
	attackerMoveEffectApplied: boolean;
}

export interface MoveExecutionOutcome {
	attacker: Pokemon;
	defender: Pokemon;
	didDamage: boolean;
	probability: number;
	flinched: boolean;
	sleepTurns?: number;
	attackerSleepTurns?: number;
	spreadMoveState?: SpreadMoveState;
}

interface ProcState {
	probability: number;
	statusProc: boolean;
	statusEffect?: Pokemon['status'];
	attackingAbilityProc: boolean;
	defendingAbilityProc: boolean;
	defendingAbilityStatus?: Pokemon['status'];
	flinchProc: boolean;
}

export function executeMove(attacker: Pokemon, defender: Pokemon, move: Move, field: Field, attackerRng: RNGStrategy): MoveExecutionOutcome;
export function executeMove(attacker: Pokemon, defender: Pokemon, move: string, field: Field, attackerRng: RNGStrategy): MoveExecutionOutcome;
export function executeMove(attacker: Pokemon, defender: Pokemon, move: Move, field: Field, attackerRng: RNGStrategy, spread: SpreadMoveState): MoveExecutionOutcome;
export function executeMove(attacker: Pokemon, defender: Pokemon, moveOrMoveName: Move | string, field: Field, attackerRng: RNGStrategy, spread?: SpreadMoveState): MoveExecutionOutcome {
	const move = typeof moveOrMoveName === 'string' ? createMove(attacker, moveOrMoveName) : moveOrMoveName;

	attacker = attacker.clone();
	defender = defender.clone();
	if (move.name === 'Yawn') {
		if (attacker.hasAbility('Libero', 'Protean')) {
			attacker.types = [move.type];
		}
		return { attacker, defender, didDamage: false, probability: 1, flinched: false };
	}
	
	let moveResult = calculateMoveResult(attacker, defender, move, field, attackerRng);
	if (field.defenderSide.isProtected && !move.breaksProtect && !move.isZ && !attacker.isDynamaxed &&
		!(attacker.hasAbility('Unseen Fist') && move.flags.contact)) return { attacker, defender, didDamage: false, probability: 1, flinched: false };
	if (applyAbsorbAbility(attacker, defender, moveResult.move, field)) {
		return { attacker, defender, didDamage: false, probability: 1, flinched: false };
	}
	let attackerHp = attacker.curHP();
	let defenderHp = defender.curHP();
	let defenderMaxHP = defender.maxHP();
	let attackerMaxHP = attacker.maxHP();
	let didDamage = false;

	for (let i = 0; i < attackerRng.getHits(moveResult); i++) {
		if (attacker.hasAbility('Libero') || attacker.hasAbility('Protean'))
			attacker.types = [moveResult.move.type];

		if (i > 0) {
			moveResult = calculateMoveResult(attacker, defender, move, field, attackerRng);
		}

		const moveRecoveryPerHit = getRecovery(gen, attacker, defender, move, moveResult.highestRollPerHitDamage);
		const recoveryPerHit = Array.isArray(moveRecoveryPerHit.recovery) ? moveRecoveryPerHit.recovery.at(-1) ?? 0 : moveRecoveryPerHit.recovery[0];
		const moveRecoilPerHit = getPerHitMoveRecoil(attacker, defender, moveResult);
		const damagePerHit = attackerRng.getDamageRollPerHit(moveResult);
		if (spread && damagePerHit[i] > 0) spread.didDamage = true;
		didDamage ||= damagePerHit[i] > 0;
		const abilityRecoilPerHit = getPerHitAbilityRecoil(attacker, moveResult.move, defender);
		const statusAfterHit = getStatusAfterHit(attacker, defender, moveResult, attackerRng, field);
		defenderHp = getHPAfterDamage(defender, defenderHp, defenderMaxHP, damagePerHit[i]);
		defender.status = statusAfterHit;
		const attackerStatusAfterHit = getAttackerStatusAfterContact(attacker, defender, moveResult, attackerRng);
		if (attackerStatusAfterHit) attacker.status = attackerStatusAfterHit;
		consumeDefenderItemAfterHit(defender, move);

		consumeAttackerItemBeforeHit(attacker, move);
		attackerHp = getHPAfterDamage(attacker, attackerHp, attackerMaxHP, moveRecoilPerHit);
		attackerHp = getHPAfterDamage(attacker, attackerHp, attackerMaxHP, -recoveryPerHit);
		attackerHp = getHPAfterDamage(attacker, attackerHp, attackerMaxHP, abilityRecoilPerHit);
		attackerHp = consumeBerryAfterHit(attacker, attackerHp);
		applyBoostsFromMoveHit(attacker, defender, move, !spread?.attackerMoveEffectApplied);
		if (spread) spread.attackerMoveEffectApplied = true;

		defenderHp = consumeBerryAfterHit(defender, defenderHp, move);
	}

	if (!spread) attackerHp = getHPAfterDamage(attacker, attackerHp, attackerMaxHP, getItemRecoil(attacker));
	if (!spread && ['Explosion', 'Misty Explosion', 'Self-Destruct'].includes(move.name)) attackerHp = 0;
	attacker = attacker.clone({ curHP: attackerHp });
	if (didDamage) attacker = applyFormeChangeAfterMove(attacker, move.name);


	defender = defender.clone({ curHP: defenderHp});
	
	const flinchChance = getFlinchChance(move.name);
	const flinched = flinchChance > 0 && (attackerRng.doesAttackingFlinchProc?.(moveResult) ?? attackerRng.doesAttackingStatusProc(moveResult));
	return { attacker, defender, didDamage, probability: 1, flinched };
}

export function executeMoveOutcomes(attacker: Pokemon, defender: Pokemon, move: Move, field: Field, attackerRng: RNGStrategy, targetHasPendingMove: boolean, spread?: SpreadMoveState): MoveExecutionOutcome[] {
	const moveResult = calculateMoveResult(attacker, defender, move, field, attackerRng);
	let procStates: ProcState[] = [{
		probability: 1,
		statusProc: false,
		attackingAbilityProc: false,
		defendingAbilityProc: false,
		flinchProc: false
	}];
	const canHit = move.category === 'Status' || moveResult.highestRollPerHitDamage.some(damage => damage > 0);
	const hitCount = Math.max(1, attackerRng.getHits(moveResult));
	const secondaryStatuses = canHit && !defender.hasAbility('Shield Dust') && !defender.status
		? getSecondaryStatuses(move.name).filter(effect => canReceiveStatus(defender, effect.status))
		: [];
	if (secondaryStatuses.length) {
		const statusEffects = repeatChancePerHit(secondaryStatuses.map(effect => ({
			...effect,
			probability: Math.min(1, effect.probability * (attacker.hasAbility('Serene Grace') ? 2 : 1))
		})), hitCount);
		const noStatusProbability = Math.max(0, 1 - statusEffects.reduce((sum, effect) => sum + effect.probability, 0));
		procStates = procStates.flatMap(state => [
			...(noStatusProbability > 0 ? [{ ...state, probability: state.probability * noStatusProbability }] : []),
			...statusEffects.map(effect => ({
				...state,
				probability: state.probability * effect.probability,
				statusProc: true,
				statusEffect: effect.status
			}))
		]);
	}

	if (canHit && isContactMove(move) && attacker.hasAbility('Poison Touch') && canReceiveStatus(defender, 'psn')) {
		procStates = branchProc(procStates, 'attackingAbilityProc', repeatChancePerHit(0.3, hitCount));
	}

	if (canHit && isContactMove(move) && defender.hasAbility('Static', 'Flame Body', 'Effect Spore')) {
		const possibleAbilityStatuses: Array<{ status: Pokemon['status']; probability: number }> = defender.hasAbility('Static')
			? [{ status: 'par', probability: 0.3 }]
			: defender.hasAbility('Flame Body')
				? [{ status: 'brn', probability: 0.3 }]
				: [{ status: 'psn', probability: 0.1 }, { status: 'par', probability: 0.1 }, { status: 'slp', probability: 0.1 }];
		const abilityStatuses = repeatChancePerHit(
			possibleAbilityStatuses.filter(effect => canReceiveStatus(attacker, effect.status)),
			hitCount
		);
		procStates = procStates.flatMap(state => [
			...(abilityStatuses.reduce((sum, effect) => sum + effect.probability, 0) < 1
				? [{ ...state, probability: state.probability * (1 - abilityStatuses.reduce((sum, effect) => sum + effect.probability, 0)) }]
				: []),
			...abilityStatuses.map(effect => ({
				...state,
				probability: state.probability * effect.probability,
				defendingAbilityProc: true,
				defendingAbilityStatus: effect.status
			}))
		]);
	}

	const flinchChance = canHit && targetHasPendingMove && !defender.hasAbility('Inner Focus', 'Shield Dust')
		? repeatChancePerHit(Math.min(1, getFlinchChance(move.name) * (attacker.hasAbility('Serene Grace') ? 2 : 1)), hitCount)
		: 0;
	if (flinchChance) {
		procStates = branchProc(procStates, 'flinchProc', flinchChance);
	}

	const outcomes: MoveExecutionOutcome[] = [];
	for (const procState of procStates) {
		const spreadMoveState = spread ? { ...spread } : undefined;
		const branchRng: RNGStrategy = {
			...attackerRng,
			doesAttackingStatusProc: () => procState.statusProc,
			getAttackingStatusEffect: () => procState.statusEffect ?? '',
			doesAttackingAbilityProc: () => procState.attackingAbilityProc,
			doesAbilityProcAsDefender: () => procState.defendingAbilityProc,
			doesAttackingFlinchProc: () => procState.flinchProc,
			getDefenderStatusEffect: () => procState.defendingAbilityStatus ?? ''
		};
		const result = spreadMoveState ?
			executeMove(attacker, defender, move, field, branchRng, spreadMoveState) :
			executeMove(attacker, defender, move, field, branchRng);
		const sleepTurns = result.defender.status === 'slp' && defender.status !== 'slp'
			? [2, 3, 4]
			: [undefined];
		const attackerSleepTurns = result.attacker.status === 'slp' && attacker.status !== 'slp'
			? [2, 3, 4]
			: [undefined];
		const sleepCombinations = sleepTurns.flatMap(defenderTurns => attackerSleepTurns.map(attackerTurns => ({
			defenderTurns,
			attackerTurns
		})));
		for (const sleepCombination of sleepCombinations) {
			outcomes.push({
				...result,
				spreadMoveState,
				probability: procState.probability / sleepCombinations.length,
				sleepTurns: sleepCombination.defenderTurns,
				attackerSleepTurns: sleepCombination.attackerTurns
			});
		}
	}

	return outcomes;
}

function repeatChancePerHit(probability: number, hitCount: number): number;
function repeatChancePerHit(effects: Array<{ status: Pokemon['status']; probability: number }>, hitCount: number): Array<{ status: Pokemon['status']; probability: number }>;
function repeatChancePerHit(
	probabilityOrEffects: number | Array<{ status: Pokemon['status']; probability: number }>,
	hitCount: number
): number | Array<{ status: Pokemon['status']; probability: number }> {
	if (typeof probabilityOrEffects === 'number') {
		return 1 - Math.pow(1 - probabilityOrEffects, hitCount);
	}

	const totalChancePerHit = probabilityOrEffects.reduce((sum, effect) => sum + effect.probability, 0);
	if (!totalChancePerHit) return [];
	const totalChance = 1 - Math.pow(1 - totalChancePerHit, hitCount);
	return probabilityOrEffects.map(effect => ({
		...effect,
		probability: totalChance * effect.probability / totalChancePerHit
	}));
}

function branchProc(states: ProcState[], key: 'statusProc' | 'attackingAbilityProc' | 'flinchProc', probability: number): ProcState[] {
	if (probability <= 0) return states;
	return states.flatMap(state => [
		...(probability < 1 ? [{ ...state, probability: state.probability * (1 - probability) }] : []),
		...(probability > 0 ? [{ ...state, probability: state.probability * probability, [key]: true }] : [])
	]);
}

export function getSecondaryStatuses(moveName: string): Array<{ status: Pokemon['status']; probability: number }> {
	const oneStatus = (status: Pokemon['status'], probability: number) => [{ status, probability }];
	const effects: Record<string, Array<{ status: Pokemon['status']; probability: number }>> = {
		'Body Slam': oneStatus('par', 0.3),
		'Blaze Kick': oneStatus('brn', 0.1),
		'Blizzard': oneStatus('frz', 0.1),
		'Blue Flare': oneStatus('brn', 0.2),
		'Bolt Strike': oneStatus('par', 0.2),
		'Cross Poison': oneStatus('psn', 0.1),
		'Discharge': oneStatus('par', 0.3),
		'Dragon Breath': oneStatus('par', 0.3),
		'Ember': oneStatus('brn', 0.1),
		'Fire Blast': oneStatus('brn', 0.1),
		'Fire Fang': oneStatus('brn', 0.1),
		'Fire Punch': oneStatus('brn', 0.1),
		'Flame Wheel': oneStatus('brn', 0.1),
		'Flamethrower': oneStatus('brn', 0.1),
		'Freeze-Dry': oneStatus('frz', 0.1),
		'Force Palm': oneStatus('par', 0.3),
		'Fusion Flare': oneStatus('brn', 0.2),
		'Gunk Shot': oneStatus('psn', 0.3),
		'Heat Wave': oneStatus('brn', 0.1),
		'Ice Beam': oneStatus('frz', 0.1),
		'Ice Fang': oneStatus('frz', 0.1),
		'Ice Punch': oneStatus('frz', 0.1),
		'Lava Plume': oneStatus('brn', 0.3),
		'Lick': oneStatus('par', 0.3),
		'Nuzzle': oneStatus('par', 1),
		'Poison Fang': oneStatus('tox', 0.5),
		'Poison Jab': oneStatus('psn', 0.3),
		'Poison Sting': oneStatus('psn', 0.3),
		'Poison Tail': oneStatus('psn', 0.1),
		'Pyro Ball': oneStatus('brn', 0.1),
		'Relic Song': oneStatus('slp', 0.1),
		'Sacred Fire': oneStatus('brn', 0.5),
		'Scald': oneStatus('brn', 0.3),
		'Searing Shot': oneStatus('brn', 0.3),
		'Sludge Bomb': oneStatus('psn', 0.3),
		'Sludge Wave': oneStatus('psn', 0.1),
		'Smog': oneStatus('psn', 0.4),
		'Spark': oneStatus('par', 0.3),
		'Steam Eruption': oneStatus('brn', 0.3),
		'Thunder': oneStatus('par', 0.3),
		'Thunder Fang': oneStatus('par', 0.1),
		'Thunder Punch': oneStatus('par', 0.1),
		'Thunder Shock': oneStatus('par', 0.1),
		'Thunderbolt': oneStatus('par', 0.1),
		'Tri Attack': [
			{ status: 'brn', probability: 0.2 / 3 },
			{ status: 'frz', probability: 0.2 / 3 },
			{ status: 'par', probability: 0.2 / 3 }
		],
		'Twineedle': oneStatus('psn', 0.2),
		'Volt Tackle': oneStatus('par', 0.1),
		'Zing Zap': oneStatus('par', 0.3)
	};
	return effects[moveName] ?? [];
}

function getFlinchChance(moveName: string): number {
	if (moveName === 'Waterfall') return 0.2;
	if (['Dark Pulse', 'Dragon Rush', 'Zen Headbutt'].includes(moveName)) return 0.2;
	if (['Bone Club', 'Extrasensory'].includes(moveName)) return 0.1;
	if (['Bite', 'Rock Slide', 'Air Slash', 'Astonish', 'Fire Fang', 'Headbutt', 'Ice Fang', 'Iron Head', 'Stomp', 'Sky Attack', 'Icicle Crash', 'Zing Zap'].includes(moveName)) return 0.3;
	if (moveName === 'Fake Out') return 1;
	return 0;
}

const TERRAIN_MOVES: Record<string, Terrain> = {
	'Electric Terrain': 'Electric',
	'Grassy Terrain': 'Grassy',
	'Misty Terrain': 'Misty',
	'Psychic Terrain': 'Psychic',
};

export function applyTerrainFromMove(field: Field, move: Move): void {
	const terrain = TERRAIN_MOVES[move.name];
	if (terrain)
		field.terrain = terrain;
}

export function finishSpreadMove(attacker: Pokemon, move: Move, spread: SpreadMoveState): Pokemon {
	let hp = attacker.curHP();
	if (spread.didDamage) hp = getHPAfterDamage(attacker, hp, attacker.maxHP(), getItemRecoil(attacker));
	if (move.named('Explosion', 'Misty Explosion', 'Self-Destruct')) hp = 0;
	return attacker.clone({ curHP: hp });
}

function applyAbsorbAbility(attacker: Pokemon, defender: Pokemon, move: Move, field: Field): boolean {
	if (defender.curHP() <= 0 ||
		((attacker.hasAbility('Mold Breaker', 'Teravolt', 'Turboblaze', 'Neutralizing Gas') ||
			move.named('Sunsteel Strike', 'Moongeist Beam', 'Photon Geyser', 'Searing Sunraze Smash',
				'Menacing Moonraze Maelstrom', 'Light That Burns the Sky', 'G-Max Drum Solo', 'G-Max Fire Ball', 'G-Max Hydrosnipe')) &&
			!defender.hasItem('Ability Shield')) ||
		(field.hasWeather('Harsh Sunshine') && move.hasType('Water')) ||
		(field.hasWeather('Heavy Rain') && move.hasType('Fire'))) return false;

	let stat: keyof StatsTable | undefined;
	if (move.hasType('Electric') && defender.hasAbility('Lightning Rod') ||
		move.hasType('Water') && defender.hasAbility('Storm Drain')) stat = 'spa';
	else if (move.hasType('Electric') && defender.hasAbility('Motor Drive')) stat = 'spe';
	else if (move.hasType('Grass') && defender.hasAbility('Sap Sipper')) stat = 'atk';
	else if ((move.hasType('Electric') && defender.hasAbility('Volt Absorb')) ||
		(move.hasType('Water') && defender.hasAbility('Water Absorb', 'Dry Skin'))) {
		defender.originalCurHP = Math.min(defender.maxHP(), defender.curHP() + Math.max(1, getPercentageOfMaxHP(defender, 25)));
		return true;
	} else if (move.hasType('Fire') && defender.hasAbility('Flash Fire')) {
		defender.abilityOn = true;
		return true;
	} else return false;

	const amount = defender.hasAbility('Contrary') ? -1 : defender.hasAbility('Simple') ? 2 : 1;
	applyBoost(defender.boosts, stat, amount);
	return true;
}

function getPerHitMoveRecoil(attacker: Pokemon, defender: Pokemon, moveResult: MoveResult): number {
	const moveRecoil = getRecoil(gen, attacker, defender, moveResult.move, moveResult.highestRollPerHitDamage);
	let moveRecoilPerHit = 0;
	if (moveRecoil.recoil) {
		moveRecoilPerHit = Array.isArray(moveRecoil.recoil) ? moveRecoil.recoil.at(-1) ?? 0 : moveRecoil.recoil;
	}
	return moveRecoilPerHit;
}

/**
 * Returns an amount of recovery from berries
 * @param defender 
 * @param currentHP 
 * @param move The move that caused the damage
 * @returns 
 */
export function consumeBerryAfterHit(defender: Pokemon, currentHP: number, move?: Move): number {
	if (!defender.item || !defender.item.endsWith(' Berry') || currentHP <= 0) return currentHP;

	let recovery = 0;
	switch (defender.item) {
		case 'Cheri Berry':
			if (defender.status === 'par') {
				defender.status = '';
				consumeItem(defender);
			}
			break;
		case 'Chesto Berry':
			if (defender.status === 'slp') {
				defender.status = '';
				consumeItem(defender);
			}
			break;
		case 'Lum Berry':
			if (defender.status) {
				defender.status = '';
				consumeItem(defender);
			}
			break;
		case 'Pecha Berry':
			if (defender.status === 'psn' || defender.status === 'tox') {
				defender.status = '';
				consumeItem(defender);
			}
			break;
		case 'Rawst Berry':
			if (defender.status === 'brn') {
				defender.status = '';
				consumeItem(defender);
			}
			break;
		case 'Aspear Berry':
			if (defender.status === 'frz') {
				defender.status = '';
				consumeItem(defender);
			}
			break;
		case 'Salac Berry':
			if (currentHP <= getPercentageOfMaxHP(defender, 25)) {
				consumeItem(defender);
				applyBoost(defender.boosts, 'spe', 1);
			}
			break;
		case 'Sitrus Berry':
			if (currentHP <= getPercentageOfMaxHP(defender, 50)) {
				consumeItem(defender);
				recovery = getPercentageOfMaxHP(defender, 25);;
			}
		break;
		case 'Oran Berry':
			if (currentHP <= getPercentageOfMaxHP(defender, 50)) {
				consumeItem(defender);
				recovery = 10;
			}
			break;
		case 'Figy Berry':
		case 'Iapapa Berry':
		case 'Mago Berry':
		case 'Wiki Berry':
			if (currentHP <= getPercentageOfMaxHP(defender, 25)) {
				consumeItem(defender);
				recovery = getPercentageOfMaxHP(defender, 50);
			}
		break;
	}

	if (move && isSuperEffective(move.type, defender)) {
		if (defender.item === 'Occa Berry' && move.type === 'Fire' ||
			defender.item === 'Passho Berry' && move.type === 'Water' ||
			defender.item === 'Wacan Berry' && move.type === 'Electric' ||
			defender.item === 'Rindo Berry' && move.type === 'Grass' ||
			defender.item === 'Yache Berry' && move.type === 'Ice' ||
			defender.item === 'Chople Berry' && move.type === 'Fighting' ||
			defender.item === 'Kebia Berry' && move.type === 'Poison' ||
			defender.item === 'Shuca Berry' && move.type === 'Ground' ||
			defender.item === 'Coba Berry' && move.type === 'Flying' ||
			defender.item === 'Payapa Berry' && move.type === 'Psychic' ||
			defender.item === 'Tanga Berry' && move.type === 'Bug' ||
			defender.item === 'Charti Berry' && move.type === 'Rock' ||
			defender.item === 'Kasib Berry' && move.type === 'Ghost' ||
			defender.item === 'Haban Berry' && move.type === 'Dragon' ||
			defender.item === 'Colbur Berry' && move.type === 'Dark' ||
			defender.item === 'Babiri Berry' && move.type === 'Steel' ||
			defender.item === 'Roseli Berry' && move.type === 'Fairy'
		) {
			consumeItem(defender);
		}
	}

	if (defender.item && defender.hasAbility('Cheek Pouch')) {
		recovery += getPercentageOfMaxHP(defender, 33);
	}

	return Math.min(defender.maxHP(), currentHP + recovery);
}

function getItemRecoil(attacker: Pokemon): number {
	if (attacker.hasItem('Life Orb') && !attacker.hasAbility('Magic Guard')) {
		return getPercentageOfMaxHP(attacker, 10);
	}

	return 0;
}

function getPerHitAbilityRecoil(attacker: Pokemon, move: Move, defender: Pokemon): number {
	if (defender.hasAbility('Rough Skin', 'Iron Barbs') && isContactMove(move)) {
		return Math.floor(attacker.maxHP() * 1/8);
	}

	return 0;
}

function getStatusAfterHit(attacker: Pokemon, defender: Pokemon, moveResult: MoveResult, attackerRng: RNGStrategy, field: Field): Pokemon['status'] {
	if (defender.status === 'frz' && moveResult.move.type === 'Fire')
		return '';
	if (defender.status)
		return defender.status;

	const primaryStatus = getPrimaryStatus(moveResult.move.name);
	if (primaryStatus) {
		if (isTargetImmuneToMoveKind(moveResult.move.name, defender, field)) return '';
		return canReceiveStatus(defender, primaryStatus) ? primaryStatus : '';
	}

	const secondaryStatus = attackerRng.getAttackingStatusEffect?.(moveResult) ||
		getSecondaryStatuses(moveResult.move.name)[0]?.status;
	if (secondaryStatus && !defender.hasAbility('Shield Dust') &&
		attackerRng.doesAttackingStatusProc(moveResult) && canReceiveStatus(defender, secondaryStatus)) {
		return secondaryStatus;
	}

	if (moveResult.move.flags.contact && attacker.hasAbility('Poison Touch') &&
		attackerRng.doesAttackingAbilityProc(moveResult) && canReceiveStatus(defender, 'psn')) {
		return 'psn';
	}

	return defender.status;
}

function getAttackerStatusAfterContact(attacker: Pokemon, defender: Pokemon, moveResult: MoveResult, attackerRng: RNGStrategy): Pokemon['status'] {
	if (attacker.status || !moveResult.move.flags.contact || !defender.hasAbility('Static', 'Flame Body', 'Effect Spore') ||
		!attackerRng.doesAbilityProcAsDefender(defender, moveResult)) return attacker.status;

	const status = attackerRng.getDefenderStatusEffect?.(defender, moveResult) ??
		(defender.hasAbility('Static') ? 'par' : defender.hasAbility('Flame Body') ? 'brn' : 'psn');
	return canReceiveStatus(attacker, status) ? status : attacker.status;
}

function getPrimaryStatus(moveName: string): Pokemon['status'] | undefined {
	if (['Sleep Powder', 'Spore', 'Dark Void', 'Hypnosis', 'Lovely Kiss', 'Sing', 'Grass Whistle'].includes(moveName)) return 'slp';
	if (moveName === 'Will-O-Wisp') return 'brn';
	if (['Poison Powder', 'Poison Gas', 'Toxic Thread'].includes(moveName)) return 'psn';
	if (moveName === 'Toxic') return 'tox';
	if (['Glare', 'Stun Spore', 'Thunder Wave'].includes(moveName)) return 'par';
	return undefined;
}

function canReceiveStatus(pokemon: Pokemon, status: Pokemon['status']): boolean {
	if (pokemon.status) return false;
	switch (status) {
		case 'par':
			return !pokemon.hasType('Electric') && !pokemon.hasAbility('Limber');
		case 'brn':
			return !pokemon.hasType('Fire') && !pokemon.hasAbility('Water Veil', 'Water Bubble');
		case 'frz':
			return !pokemon.hasType('Ice') && !pokemon.hasAbility('Magma Armor');
		case 'psn':
		case 'tox':
			return !pokemon.hasType('Poison', 'Steel') && !pokemon.hasAbility('Immunity', 'Pastel Veil');
		case 'slp':
			return !pokemon.hasAbility('Insomnia', 'Vital Spirit', 'Sweet Veil', 'Comatose');
		default:
			return false;
	}
}

function consumeItem(pokemon: Pokemon): void {
	pokemon.item = undefined;
	if (pokemon.hasAbility('Unburden') && !pokemon.abilityOn) {
		applyBoost(pokemon.boosts, 'spe', 1);
		pokemon.abilityOn = true;
	}
}

function applyBoostsFromMoveHit(attacker: Pokemon, defender: Pokemon, move: Move, applyAttackerBoosts = true): void {
	let attackerBoosts: StatsTable = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
	let defenderBoosts: StatsTable = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

	const modifyAttackerStat = (kind: keyof StatsTable, modifier: number) => {
		const amount = attacker.hasAbility('Contrary') ? -modifier :
			attacker.hasAbility('Simple') ? modifier * 2 : modifier;
		applyBoost(attackerBoosts, kind, amount);
	};

	const modifyDefenderStat = (kind: keyof StatsTable, modifier: number) => {
		if (modifier < 0 && defender.hasAbility('Clear Body'))
			return;
		applyBoost(defenderBoosts, kind, modifier);
	};

	switch(move.name) {
		case 'Acid Armor':
		case 'Barrier':
		case 'Iron Defense':
			modifyAttackerStat('def', 2);
			break;
		case 'Harden':
		case 'Withdraw':
			modifyAttackerStat('def', 1);
			break;
		case 'Cotton Guard':
			modifyAttackerStat('def', 3);
			break;
		case 'Bulldoze':
		case 'Icy Wind':
		case 'Mud Shot':
		case 'Rock Tomb':
			modifyDefenderStat('spe', -1);
			break;
		case 'Close Combat': 
			modifyAttackerStat('def', -1);
			modifyAttackerStat('spd', -1);
			break;
		// +1 speed
		case 'Flame Charge':
		case 'Rapid Spin':
			modifyAttackerStat('spd', 1);
			break;
		case 'Superpower':
			modifyAttackerStat('atk', -1);
			modifyAttackerStat('def', -1);
			break;
		case 'Dragon Dance':
			modifyAttackerStat('atk', 1);
			modifyAttackerStat('spe', 1);
			break;
		case 'Swords Dance':
			modifyAttackerStat('atk', 2);
			break;
		case 'Rock Smash':
			modifyDefenderStat('def', -1);
			break;
	}

	switch(defender.ability) {
		case 'Rattled':
			if (['Bug', 'Ghost', 'Dark'].includes(move.type)) {
				modifyDefenderStat('spe', 1);
			}
			break;
	}

	/** White herb restores all drops */
	const checkWhiteHerb = (pokemon: Pokemon, boosts: StatsTable) => { 
		if (!pokemon.hasItem('White Herb'))
			return;

		for (let [name, value] of Object.entries(boosts)) {
			if (value < 0) {
				(boosts as any)[name] = 0;
				consumeItem(pokemon);
			}
		}
	};

	checkWhiteHerb(attacker, attackerBoosts);
	checkWhiteHerb(defender, defenderBoosts);

	if (applyAttackerBoosts)
		for (let [stat, boost] of Object.entries(attackerBoosts))
			applyBoost(attacker.boosts, stat as keyof StatsTable, boost);
	if (defender.hasAbility('Cotton Down'))
		applyBoost(attacker.boosts, 'spe', -1);

	for (let [stat, boost] of Object.entries(defenderBoosts))
		applyBoost(defender.boosts, stat as keyof StatsTable, boost);
}

function consumeAttackerItemBeforeHit(attacker: Pokemon, move: Move): void {
	if (!attacker.item) return;

	if (attacker.item.endsWith(' Gem')) {
		let gemType = attacker.item.substring(0, attacker.item.length - ' Gem'.length);
		if (move.type === gemType) {
			return consumeItem(attacker);
		}
	}

	if (move.name === 'Fling')
		return consumeItem(attacker);
}

function consumeDefenderItemAfterHit(defender: Pokemon, move: Move): void {
	if (!defender.item) return;

	switch (defender.item) {
		case 'Focus Sash':
		case 'Red Card':
			if (move.category !== 'Status') {
				consumeItem(defender)
				return;
			}
	}
	
	if (move.name === 'Knock Off' && !defender.hasAbility('Sticky Hold') && !(defender.item in MEGA_STONES)) {
		consumeItem(defender)
		return;
	}
}
