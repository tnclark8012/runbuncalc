import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { toID } from '@smogon/calc';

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
  const dexAnalysis: (pokemonName: string) => string = runInNewContext(
    readFileSync(join(__dirname, 'shared_controls.js'), 'utf8') + '\ndexAnalysis;',
    {
      $: () => bindings,
      calc: { toID },
      SETDEX_SS: {},
      document: {},
      window: {},
      interact: Object.assign(() => ({ draggable: jest.fn() }), {
        modifiers: { restrictRect: jest.fn() },
      }),
    }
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
});
