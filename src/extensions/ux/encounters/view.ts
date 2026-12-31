import {getActiveCollection} from '../../core/storage';
import {getPokemonSpriteUrl} from '../../core/pokemon-sprites';
import {Generations, toID} from '@smogon/calc';
import {tableSection} from './locations';
import {tables} from './tables';
import {dexSpecies, encounterInventory, groupedRates, rates, speciesFilter} from './tracker';

function addSprite(cell: HTMLElement, species: string, label: string) {
  const url = getPokemonSpriteUrl(species);
  if (!url) {
    if (label) cell.append(` (${label})`);
    return;
  }
  const image = document.createElement('img');
  image.src = url;
  image.alt = label;
  image.title = species;
  image.width = image.height = 32;
  cell.append(image);
}

const percent = (rate: number) => `${Number(rate.toFixed(2))}%`;

export function initializeEncounterView(): void {
  const panel = document.getElementById('encounter-view');
  if (!panel) return;
  const calc = document.getElementById('show-calculator')!;
  const encounters = document.getElementById('show-encounters')!;
  const locations = panel.querySelector<HTMLElement>('#encounter-locations')!;
  const filter = panel.querySelector<HTMLInputElement>('#encounter-filter')!;
  const speciesInput = panel.querySelector<HTMLInputElement>('#encounter-species')!;
  const details = panel.querySelector<HTMLElement>('#encounter-details')!;
  const status = panel.querySelector<HTMLElement>('#encounter-status')!;
  let inventory = encounterInventory(undefined);
  let locationNames: string[] = [];
  let location = '';

  const showLocation = () => {
    if (!location) {
      details.textContent = 'No matching locations.';
      return;
    }
    const section = tableSection(location);
    const catches = inventory.catches.get(section);
    const heading = document.createElement('h3');
    heading.textContent = location;
    details.replaceChildren(heading);
    if (catches) {
      const text = document.createElement('p');
      text.textContent = `${section}: ${catches.join(', ')}.`;
      details.append(text);
    }
    const methods = Object.entries(tables[location] ?? {});
    if (!methods.length) details.append('No land, fishing or surfing table for this location.');
    for (const [method, slots] of methods) {
      const title = document.createElement('h4');
      title.textContent = method === 'Surf' ? 'Surfing' : method;
      details.append(title);
      const rows = groupedRates(rates(slots, inventory.families));
      if (rows.every(row => row.dupe)) details.append('All evolution lines already caught.');
      const table = document.createElement('table');
      const header = table.createTHead().insertRow();
      for (const label of ['Pokémon', 'Type', 'Base', 'After dupes']) {
        const th = document.createElement('th');
        th.textContent = label;
        header.append(th);
      }
      const body = table.createTBody();
      for (const row of rows) {
        const tr = body.insertRow();
        tr.classList.toggle('caught-line', row.dupe);
        const cell = tr.insertCell();
        const typings = new Set<string>();
        for (const member of row.members) {
          const species = dexSpecies(member)?.name ?? member;
          const span = document.createElement('span');
          addSprite(span, species, '');
          span.append(member);
          cell.append(span);
          const types = Generations.get(8).species.get(toID(species))?.types;
          if (types) typings.add(types.join(' / '));
        }
        tr.insertCell().textContent = [...typings].join(', ') || '—';
        tr.insertCell().textContent = `${row.base}%`;
        tr.insertCell().textContent = row.dupe ? '0% (caught line)' : percent(row.adjusted);
      }
      details.append(table);
    }
  };
  const filterLocations = () => {
    const query = filter.value.trim().toLowerCase();
    const species = speciesInput.value.trim();
    const matches = species ? speciesFilter(species) : null;
    locations.replaceChildren();
    for (const name of locationNames.filter(name => name.toLowerCase().includes(query))) {
      const odds: number[] = [];
      if (matches) {
        for (const slots of Object.values(tables[name] ?? {})) {
          const matching = rates(slots, inventory.families).filter(row => matches(row.species));
          if (matching.length) odds.push(matching.reduce((sum, row) => sum + row.adjusted, 0));
        }
        if (!odds.length) continue;
      }
      const caught = inventory.catches.get(tableSection(name));
      const button = document.createElement('button');
      button.type = 'button';
      button.value = name;
      button.textContent = (caught ? `${name} (caught)` : name) + (odds.length ? ` · ${percent(Math.max(...odds))}` : '');
      button.classList.toggle('caught', !!caught);
      caught?.forEach(mon => addSprite(button, mon, mon));
      button.addEventListener('click', () => selectLocation(name));
      locations.append(button);
    }
    const buttons = Array.from(locations.querySelectorAll('button'));
    selectLocation(buttons.some(button => button.value === location) ? location : buttons[0]?.value ?? '');
  };
  const selectLocation = (name: string) => {
    location = name;
    locations.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.value === name)));
    showLocation();
  };
  const refresh = () => {
    if (panel.hidden) return;
    try {
      const snapshot = getActiveCollection().gameStateSnapshot;
      inventory = encounterInventory(snapshot);
      status.textContent = snapshot === undefined ? 'No snapshot in this collection. Showing base rates only.' :
        'Caught locations include the party and all PC boxes. Adjusted rates assume you reroll caught evolution lines.';
      const sections = new Set(Object.keys(tables).map(tableSection));
      const extra = [...inventory.catches.keys()].filter(name => !sections.has(name));
      locationNames = [...Object.keys(tables), ...extra];
      filterLocations();
    } catch (error) {
      locationNames = [];
      locations.replaceChildren();
      details.replaceChildren();
      status.textContent = `Could not load encounters: ${error instanceof Error ? error.message : String(error)}`;
    }
  };
  const switchView = (open: boolean) => {
    panel.hidden = !open;
    document.body.classList.toggle('showing-encounters', open);
    calc.setAttribute('aria-pressed', String(!open));
    encounters.setAttribute('aria-pressed', String(open));
    refresh();
  };
  speciesInput.addEventListener('input', filterLocations);
  filter.addEventListener('input', filterLocations);
  calc.addEventListener('click', () => switchView(false));
  encounters.addEventListener('click', () => switchView(true));
  window.addEventListener('runbuncalc:collection-refreshed', refresh);
}
