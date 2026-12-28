import { Pokemon } from "@smogon/calc";
import { BattleFieldState, PokemonPosition, Trainer } from "../../moveScoring.contracts";
import { SwitchAction } from "../battle/move-selection.contracts";
import { revertFormeOnSwitchOut } from "../../utils";

export function executeSwitch(state: BattleFieldState, trainer: Trainer, action: SwitchAction): { outcome: BattleFieldState, description: string } {
    const newState = state.clone();
    const position = action.target.slot;
    const actingTrainer = newState.cpu.name === trainer.name ? newState.cpu : newState.player;
    // Get the active Pokemon to move to party
    let initialActive = actingTrainer.active[position]?.pokemon;

    if (initialActive) {
        initialActive = revertFormeOnSwitchOut(initialActive);
        for (const stat of Object.keys(initialActive.boosts) as (keyof typeof initialActive.boosts)[])
            initialActive.boosts[stat] = 0;

        if (initialActive.status === 'tox')
            initialActive.toxicCounter = 1;

        if (initialActive.curHP() > 0) {
            if (initialActive.hasAbility('Regenerator')) {
                const maxHP = initialActive.maxHP(true);
                initialActive.originalCurHP = Math.min(maxHP, initialActive.curHP(true) + Math.max(1, Math.floor(maxHP / 3)));
            } else if (initialActive.hasAbility('Natural Cure')) {
                initialActive.status = '';
                initialActive.toxicCounter = 0;
            }
        }

        // Add active Pokemon to end of party
        if (initialActive.hasAbility('Flash Fire')) initialActive.abilityOn = false;
        actingTrainer.party.push(initialActive);
    }

    let incoming = action.switchIn && popFromParty(actingTrainer.party, action.switchIn);
    // Replace active Pokemon
    actingTrainer.active[position] = new PokemonPosition(incoming!, true);
    const description = `${trainer.name} switched in ${incoming!.name} to position ${position + 1} for ${initialActive ? initialActive.name : 'an empty slot'}`;
    return { outcome: newState, description };
}

export function popFromParty(party: Pokemon[], pokemon: Pokemon): Pokemon {
    const index = party.findIndex(p => p.equals(pokemon));
    if (index === -1)
        throw new Error("Pokemon not found in party");

    return party.splice(index, 1)[0];
}