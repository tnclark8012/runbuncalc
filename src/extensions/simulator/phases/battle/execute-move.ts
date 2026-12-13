import { Field, MEGA_STONES, Move, Pokemon, StatsTable } from '@smogon/calc';
import { getRecoil, getRecovery } from '@smogon/calc/dist/desc';
import { gen, RNGStrategy } from '../../../configuration';
import { isContactMove } from '../../move-properties';
import { calculateMoveResult, createMove } from '../../moveScoring';
import { MoveResult } from '../../moveScoring.contracts';
import { applyBoost, getHPAfterDamage, getPercentageOfMaxHP, isSuperEffective } from '../../utils';

export interface MoveExecutionOutcome {
	attacker: Pokemon;
	defender: Pokemon;
	didDamage: boolean;
	probability: number;
	flinched: boolean;
	sleepTurns?: number;
	attackerSleepTurns?: number;
}

interface ProcState {
	probability: number;
	statusProc: boolean;
	attackingAbilityProc: boolean;
	defendingAbilityProc: boolean;
	defendingAbilityStatus?: Pokemon['status'];
	flinchProc: boolean;
}

export function executeMove(attacker: Pokemon, defender: Pokemon, move: Move, field: Field, attackerRng: RNGStrategy): MoveExecutionOutcome;
export function executeMove(attacker: Pokemon, defender: Pokemon, move: string, field: Field, attackerRng: RNGStrategy): MoveExecutionOutcome;
export function executeMove(attacker: Pokemon, defender: Pokemon, moveOrMoveName: Move | string, field: Field, attackerRng: RNGStrategy): MoveExecutionOutcome {
	const move = typeof moveOrMoveName === 'string' ? createMove(attacker, moveOrMoveName) : moveOrMoveName;

	attacker = attacker.clone();
	defender = defender.clone();
	
	let moveResult = calculateMoveResult(attacker, defender, move, field, attackerRng);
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
		didDamage ||= damagePerHit[i] > 0;
		const abilityRecoilPerHit = getPerHitAbilityRecoil(attacker, moveResult.move, defender);
		const statusAfterHit = getStatusAfterHit(attacker, defender, moveResult, attackerRng);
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
		applyBoostsFromMoveHit(attacker, defender, move);

		defenderHp = consumeBerryAfterHit(defender, defenderHp, move);
	}

	attackerHp = getHPAfterDamage(attacker, attackerHp, attackerMaxHP, getItemRecoil(attacker));
	attackerHp = ['Explosion', 'Misty Explosion', 'Self-Destruct'].includes(move.name) ? 0 : attackerHp;
	attacker = attacker.clone({ curHP: attackerHp });


	defender = defender.clone({ curHP: defenderHp});
	
	const flinchChance = getFlinchChance(move.name);
	const flinched = flinchChance > 0 && (attackerRng.doesAttackingFlinchProc?.(moveResult) ?? attackerRng.doesAttackingStatusProc(moveResult));
	return { attacker, defender, didDamage, probability: 1, flinched };
}

export function executeMoveOutcomes(attacker: Pokemon, defender: Pokemon, move: Move, field: Field, attackerRng: RNGStrategy, targetHasPendingMove: boolean): MoveExecutionOutcome[] {
	const moveResult = calculateMoveResult(attacker, defender, move, field, attackerRng);
	let procStates: ProcState[] = [{
		probability: 1,
		statusProc: false,
		attackingAbilityProc: false,
		defendingAbilityProc: false,
		flinchProc: false
	}];
	const canHit = move.category === 'Status' || moveResult.highestRollPerHitDamage.some(damage => damage > 0);
	const statusChance = canHit ? getSecondaryStatusChance(move.name) : 0;
	const secondaryStatus = getSecondaryStatus(move.name);
	const canApplySecondaryStatus = statusChance > 0 && !!secondaryStatus &&
		!defender.hasAbility('Shield Dust') && !defender.status;
	if (canApplySecondaryStatus && canReceiveStatus(defender, secondaryStatus!)) {
		procStates = branchProc(procStates, 'statusProc', Math.min(1, statusChance * (attacker.hasAbility('Serene Grace') ? 2 : 1)));
	}

	if (canHit && isContactMove(move) && attacker.hasAbility('Poison Touch') && canReceiveStatus(defender, 'psn')) {
		procStates = branchProc(procStates, 'attackingAbilityProc', 0.3);
	}

	if (canHit && isContactMove(move) && defender.hasAbility('Static', 'Flame Body', 'Effect Spore')) {
		const possibleAbilityStatuses: Array<{ status: Pokemon['status']; probability: number }> = defender.hasAbility('Static')
			? [{ status: 'par', probability: 0.3 }]
			: defender.hasAbility('Flame Body')
				? [{ status: 'brn', probability: 0.3 }]
				: [{ status: 'psn', probability: 0.1 }, { status: 'par', probability: 0.1 }, { status: 'slp', probability: 0.1 }];
		const abilityStatuses = possibleAbilityStatuses.filter(effect => canReceiveStatus(attacker, effect.status));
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
		? Math.min(1, getFlinchChance(move.name) * (attacker.hasAbility('Serene Grace') ? 2 : 1))
		: 0;
	if (flinchChance) {
		procStates = branchProc(procStates, 'flinchProc', flinchChance);
	}

	const outcomes: MoveExecutionOutcome[] = [];
	for (const procState of procStates) {
		const branchRng: RNGStrategy = {
			...attackerRng,
			doesAttackingStatusProc: () => procState.statusProc,
			doesAttackingAbilityProc: () => procState.attackingAbilityProc,
			doesAbilityProcAsDefender: () => procState.defendingAbilityProc,
			doesAttackingFlinchProc: () => procState.flinchProc,
			getDefenderStatusEffect: () => procState.defendingAbilityStatus ?? ''
		};
		const result = executeMove(attacker, defender, move, field, branchRng);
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
				probability: procState.probability / sleepCombinations.length,
				sleepTurns: sleepCombination.defenderTurns,
				attackerSleepTurns: sleepCombination.attackerTurns
			});
		}
	}

	return outcomes;
}

function branchProc(states: ProcState[], key: 'statusProc' | 'attackingAbilityProc' | 'flinchProc', probability: number): ProcState[] {
	if (probability <= 0) return states;
	return states.flatMap(state => [
		...(probability < 1 ? [{ ...state, probability: state.probability * (1 - probability) }] : []),
		...(probability > 0 ? [{ ...state, probability: state.probability * probability, [key]: true }] : [])
	]);
}

function getSecondaryStatusChance(moveName: string): number {
	return ({
		'Body Slam': 0.3, 'Discharge': 0.3, 'Dragon Breath': 0.3, 'Fire Fang': 0.1,
		'Fire Blast': 0.1, 'Fire Punch': 0.1, 'Flame Wheel': 0.1, 'Flamethrower': 0.1,
		'Force Palm': 0.3, 'Ice Beam': 0.1, 'Ice Fang': 0.1, 'Ice Punch': 0.1,
		'Blizzard': 0.1, 'Lick': 0.3, 'Nuzzle': 1, 'Scald': 0.3, 'Spark': 0.3,
		'Thunder': 0.3, 'Thunder Fang': 0.1, 'Thunder Punch': 0.1, 'Thunder Shock': 0.1,
		'Thunderbolt': 0.1
	} as Record<string, number>)[moveName] ?? 0;
}

function getSecondaryStatus(moveName: string): Pokemon['status'] | undefined {
	if (['Body Slam', 'Discharge', 'Dragon Breath', 'Force Palm', 'Nuzzle', 'Spark', 'Thunder', 'Thunder Fang', 'Thunder Punch', 'Thunder Shock', 'Thunderbolt'].includes(moveName)) return 'par';
	if (['Fire Fang', 'Fire Blast', 'Fire Punch', 'Flame Wheel', 'Flamethrower', 'Scald'].includes(moveName)) return 'brn';
	if (['Ice Beam', 'Ice Fang', 'Ice Punch', 'Blizzard'].includes(moveName)) return 'frz';
	return undefined;
}

function getFlinchChance(moveName: string): number {
	if (moveName === 'Waterfall') return 0.2;
	if (['Bite', 'Rock Slide', 'Air Slash', 'Astonish', 'Bone Club', 'Dark Pulse', 'Dragon Rush', 'Extrasensory', 'Fire Fang', 'Headbutt', 'Ice Fang', 'Iron Head', 'Stomp', 'Zen Headbutt'].includes(moveName)) return 0.3;
	if (moveName === 'Fake Out') return 1;
	return 0;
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
function consumeBerryAfterHit(defender: Pokemon, currentHP: number, move?: Move): number {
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

function getStatusAfterHit(attacker: Pokemon, defender: Pokemon, moveResult: MoveResult, attackerRng: RNGStrategy): Pokemon['status'] {
	if (defender.status)
		return defender.status;

	const primaryStatus = getPrimaryStatus(moveResult.move.name);
	if (primaryStatus) {
		if (moveResult.move.name === 'Thunder Wave' && defender.hasType('Ground')) return '';
		return canReceiveStatus(defender, primaryStatus) ? primaryStatus : '';
	}

	const secondaryStatus = getSecondaryStatus(moveResult.move.name);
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
	if (moveName === 'Poison Powder') return 'psn';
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

function applyBoostsFromMoveHit(attacker: Pokemon, defender: Pokemon, move: Move): void {
	let attackerBoosts: StatsTable = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
	let defenderBoosts: StatsTable = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

	const modifyStat = (stats: StatsTable, kind: keyof StatsTable, modifier: number) => {
		if (defender.hasAbility('Clear Body'))
			return;

		applyBoost(stats, kind, modifier);
	};

	switch(move.name) {
		case 'Bulldoze':
		case 'Icy Wind':
		case 'Mud Shot':
		case 'Rock Tomb':
			modifyStat(defenderBoosts, 'spe', -1);
			break;
		case 'Close Combat': 
			modifyStat(attackerBoosts, 'def', -1);
			modifyStat(attackerBoosts, 'spd', -1);
			break;
		// +1 speed
		case 'Flame Charge':
		case 'Rapid Spin':
			modifyStat(attackerBoosts, 'spd', 1);
			break;
		case 'Superpower':
			modifyStat(attackerBoosts, 'atk', -1);
			modifyStat(attackerBoosts, 'def', -1);
			break;
		case 'Dragon Dance':
			modifyStat(attackerBoosts, 'atk', 1);
			modifyStat(attackerBoosts, 'spe', 1);
			break;
		case 'Swords Dance':
			modifyStat(attackerBoosts, 'atk', 2);
			break;
		case 'Rock Smash':
			modifyStat(defenderBoosts, 'def', -1);
			break;
	}

	switch(defender.ability) {
		case 'Cotton Down':
			modifyStat(attackerBoosts, 'spe', -1);
			break;
		case 'Rattled':
			if (['Bug', 'Ghost', 'Dark'].includes(move.type)) {
				modifyStat(defenderBoosts, 'spe', 1);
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

	for (let [stat, boost] of Object.entries(attackerBoosts))
		applyBoost(attacker.boosts, stat as keyof StatsTable, boost);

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
