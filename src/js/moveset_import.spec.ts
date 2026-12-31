import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

describe('clipboard Pokémon import and export', () => {
  it('imports clipboard text and exports without writing into notes', async () => {
    const handlers: Record<string, () => void> = {};
    const readText = jest.fn().mockResolvedValue('Pikachu\n- Thunderbolt');
    const writeText = jest.fn().mockResolvedValue(undefined);
    const addSets = jest.fn();
    const context = {
      navigator: { clipboard: { readText, writeText } },
      document: {},
      alert: jest.fn(),
      allPokemon: (selector: string) => selector,
      $: (selector: string) => ({
        click: (handler: () => void) => { handlers[selector] = handler; },
        ready: () => {},
      }),
    };
    runInNewContext(
      readFileSync(join(__dirname, 'moveset_import.js'), 'utf8') +
      '\nplaceBsBtn(); addSets = mockAddSets; ExportPokemon = function () { return "exported set"; };',
      { ...context, mockAddSets: addSets },
    );
    handlers['#import.bs-btn']();
    await Promise.resolve();
    expect(addSets).toHaveBeenCalledWith('Pikachu\n- Thunderbolt', 'Custom Set');
    handlers['#exportL']();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('exported set');
  });

  it('reports denied clipboard access', async () => {
    const handlers: Record<string, () => void> = {};
    const alert = jest.fn();
    const context = {
      navigator: { clipboard: { readText: jest.fn().mockRejectedValue(new Error('denied')) } },
      document: {},
      alert,
      allPokemon: (selector: string) => selector,
      $: (selector: string) => ({
        click: (handler: () => void) => { handlers[selector] = handler; },
        ready: () => {},
      }),
    };
    runInNewContext(readFileSync(join(__dirname, 'moveset_import.js'), 'utf8') + '\nplaceBsBtn();', context);
    handlers['#import.bs-btn']();
    await Promise.resolve();
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('denied'));
  });
});
