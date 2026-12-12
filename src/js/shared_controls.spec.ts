import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { Move, MOVES, toID } from '@smogon/calc';

describe('Dex entry links', () => {
  const bindings = {
    keyup: jest.fn(),
    keydown: jest.fn(),
    change: jest.fn(),
    bind: jest.fn(),
    on: jest.fn(),
    ready: jest.fn(),
    click: jest.fn(),
  };
  const abilityBindings = { bind: jest.fn() };
  const context = {
    $: (selector: unknown): unknown => selector === '.ability' ? abilityBindings : bindings,
    calc: { toID },
    SETDEX_SS: {},
    document: {},
    window: {},
    interact: Object.assign(() => ({ draggable: jest.fn() }), {
      modifiers: { restrictRect: jest.fn() },
    }),
  };
  const dexAnalysis: (pokemonName: string) => string = runInNewContext(
    readFileSync(join(__dirname, 'shared_controls.js'), 'utf8') + '\ndexAnalysis;',
    context
  );

  it.each([
    ['Piplup', 'piplup'],
    ['Mr. Mime', 'mrmime'],
    ["Farfetch'd", 'farfetchd'],
    ['Rotom-Wash', 'rotomwash'],
    ['Charizard-Mega-X', 'charizardmegax'],
    ['Nidoran-F', 'nidoranf'],
  ])('links %s directly to its RBDex entry', (name, id) => {
    expect(dexAnalysis(name)).toBe(
      `https://tnclark8012.github.io/RBDex/?route=pokemon/${id}`
    );
  });

  it('updates the ability info link on change and clears it for no ability', () => {
    let ability = 'Intimidate';
    const link = { attr: jest.fn().mockReturnThis(), prop: jest.fn().mockReturnThis() };
    const controls = { val: jest.fn(), show: jest.fn(), hide: jest.fn() };
    const pokeInfo = {
      find: (selector: string) => selector === '.ability' ? { val: () => ability } : controls,
    };
    const selection = {
      val: () => ability,
      closest: () => pokeInfo,
      siblings: () => link,
    };
    context.$ = () => selection;
    const [events, onAbilityChange] = abilityBindings.bind.mock.calls[0];
    expect(events).toBe('keyup change');

    onAbilityChange.call({});
    expect(link.attr).toHaveBeenLastCalledWith(
      'href', 'https://tnclark8012.github.io/RBDex/?route=abilities/intimidate'
    );
    expect(link.prop).toHaveBeenLastCalledWith('hidden', false);

    ability = "As One (Glastrier)";
    onAbilityChange.call({});
    expect(link.attr).toHaveBeenLastCalledWith(
      'href', 'https://tnclark8012.github.io/RBDex/?route=abilities/asoneglastrier'
    );

    ability = '';
    onAbilityChange.call({});
    expect(link.attr).toHaveBeenLastCalledWith('href', null);
    expect(link.prop).toHaveBeenLastCalledWith('hidden', true);
  });
});

describe('getMoveDetails', () => {
  const context: Record<string, unknown> = {
    $: () => ({ keyup: jest.fn(), keydown: jest.fn(), change: jest.fn(), bind: jest.fn(), on: jest.fn(), ready: jest.fn(), click: jest.fn() }),
    calc: { toID, Move },
    SETDEX_SS: {},
    document: {},
    window: {},
    interact: Object.assign(() => ({ draggable: jest.fn() }), {
      modifiers: { restrictRect: jest.fn() },
    }),
  };
  const getMoveDetails: (moveInfo: unknown, species: string, ability: string, item: string, useMax: boolean) => Move =
    runInNewContext(
      readFileSync(join(__dirname, 'shared_controls.js'), 'utf8') + '\ngetMoveDetails;',
      context
    );
  context.gen = 8;
  context.moves = MOVES[8];

  const moveInfo = (name: string, basePower: number, type: string, hits: number) => ({
    find: (selector: string) => ({
      'select.move-selector': { val: () => name },
      'input.move-z': { prop: () => false },
      '.move-crit': { prop: () => false },
      '.move-hits': { val: () => String(hits) },
      '.stat-drops': { val: () => '1' },
      '.metronome': { is: () => false },
      '.move-bp': { val: () => String(basePower) },
      '.move-type': { val: () => type },
      '.move-cat': { val: () => 'Physical' },
    } as Record<string, unknown>)[selector],
  });

  it('keeps Triple Axel at 3 hits with Skill Link (#187)', () => {
    // Skill Link sets every hits selector to 5, including the hidden one for Triple Axel.
    const move = getMoveDetails(moveInfo('Triple Axel', 20, 'Ice', 5), 'Cinccino', 'Skill Link', '', false);
    expect(move.hits).toBe(3);
  });

  it('uses the selected hits for variable multi-hit moves', () => {
    const move = getMoveDetails(moveInfo('Rock Blast', 25, 'Rock', 5), 'Cinccino', 'Skill Link', '', false);
    expect(move.hits).toBe(5);
  });
});
