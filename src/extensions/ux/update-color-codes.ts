import { gen } from '../configuration';
import { CalculationColor, getBestResult, gradeMatchup } from './matchup-grading';

export * from './matchup-grading';

const MAX_CACHED_OPPONENTS = 20;
const TIME_SLICE_MS = 12;

/** Results keyed by opponent/field, then by player Pokemon. */
const matchupCache = new Map<string, Map<string, CalculationColor>>();
let latestRun = 0;

function yieldToBrowser(): Promise<void> {
	return new Promise(resolve => setTimeout(resolve));
}

function getOpponentCache(key: string): Map<string, CalculationColor> {
	let cache = matchupCache.get(key);
	if (cache) {
		// Refresh recency for LRU eviction.
		matchupCache.delete(key);
	} else {
		cache = new Map();
		if (matchupCache.size >= MAX_CACHED_OPPONENTS)
			matchupCache.delete(matchupCache.keys().next().value!);
	}
	matchupCache.set(key, cache);
	return cache;
}

// createPokemon assigns a random id on every call, so it can't be part of a cache key.
function toCacheKey(value: unknown): string {
	return JSON.stringify(value, (key, val) => key === 'id' ? undefined : val);
}

function applyColorCode(element: Element, result: CalculationColor, speCheck: boolean, ohkoCheck: boolean): void {
	if (speCheck && ohkoCheck) {
		element.className = `trainer-pok left-side mon-speed-${result.speed} mon-dmg-${result.code}`;
	}
	else if (speCheck) {
		element.className = `trainer-pok left-side mon-speed-${result.speed}`;
	}
	else if (ohkoCheck) {
		element.className = `trainer-pok left-side mon-dmg-${result.code}`;
	}
	element.classList.toggle('mon-burned', result.playerStartedBurned);
}

function getPlayerMonElements(): Element[] {
	return Array.from(document.getElementsByClassName("trainer-pok left-side"));
}

// Clear stale colors immediately so the previous matchup's results are never mistaken for the new one.
function markColorCodesLoading(): void {
	for (const element of getPlayerMonElements())
		element.className = 'trainer-pok left-side color-loading';
}

function colorCodesEnabled(): { speCheck: boolean, ohkoCheck: boolean } {
	return {
		speCheck: (document.getElementById("cc-spe-border") as HTMLInputElement).checked,
		ohkoCheck: (document.getElementById("cc-ohko-color") as HTMLInputElement).checked,
	};
}

// The player doesn't need to switch in against the CPU's first Pokemon.
function isCpuLead(): boolean {
	const lead = [...(window.CURRENT_TRAINER_POKS ?? [])].sort(byPartyIndex)[0];
	return !!lead && lead.substring(lead.indexOf(']') + 1) === $('input.opposing').val();
}

function byPartyIndex(a: string, b: string): number {
	return parseInt(a.substring(1)) - parseInt(b.substring(1));
}

export async function updateColorCodes(): Promise<void> {
	// Superseded runs bail out, so rapid selection changes only pay for the latest one.
	const run = ++latestRun;
	const initial = colorCodesEnabled();
	if (initial.speCheck || initial.ohkoCheck)
		markColorCodesLoading();

	await yieldToBrowser();
	if (run !== latestRun)
		return;

	const { speCheck, ohkoCheck } = colorCodesEnabled();
	if (!speCheck && !ohkoCheck) {
		for (const element of getPlayerMonElements())
			element.classList.remove('color-loading');
		return
	}
	// Elements may have been re-rendered during the yield.
	markColorCodesLoading();
	const pMons = getPlayerMonElements();
	const cpuPokemon = createPokemon($("#p2"));
	const field = createField();
	const cpuIsLead = isCpuLead();
	const cache = getOpponentCache(toCacheKey([
		cpuPokemon,
		field,
		cpuIsLead,
		$('#StatBoostL').prop("checked"),
		$('#StatBoostR').prop("checked"),
	]));

	const results: CalculationColor[] = [];
	let sliceStart = performance.now();
	for (const element of pMons) {
		if (performance.now() - sliceStart > TIME_SLICE_MS) {
			await yieldToBrowser();
			if (run !== latestRun)
				return;
			sliceStart = performance.now();
		}

		const playerMon = createPokemon(element.getAttribute("data-id"));
		const key = toCacheKey(playerMon);
		let result = cache.get(key);
		if (!result) {
			const cpuMon = cpuPokemon.clone();
			checkStatBoost(playerMon, cpuMon);
			result = gradeMatchup(gen, playerMon, cpuMon, field, { cpuIsLead });
			cache.set(key, result);
		}
		results.push(result);
		applyColorCode(element, result, speCheck, ohkoCheck);
	}

	const best = getBestResult(results);
	if (best)
		pMons[results.indexOf(best)].classList.add('best');
}
