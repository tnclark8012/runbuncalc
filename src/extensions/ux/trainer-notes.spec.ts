import { initializeTrainerNotes, TrainerNotesStorage } from './trainer-notes';
import type { SyncStorage } from './trainer-notes';
import { PokemonIndexToTrainerMap } from '../trainer-sets';

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return Array.from(this.items.keys())[index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, value); }
}

async function advanceSync(): Promise<void> {
  jest.advanceTimersByTime(1000);
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('trainer battle notes', () => {
  let local: MemoryStorage;
  let sync: jest.Mocked<SyncStorage>;
  let status: jest.Mock;
  let notes: TrainerNotesStorage;

  beforeEach(() => {
    jest.useFakeTimers();
    local = new MemoryStorage();
    const remote: Record<string, unknown> = {};
    sync = {
      get: jest.fn(async key => key in remote ? { [key]: remote[key] } : {}),
      set: jest.fn(async items => { Object.assign(remote, items); }),
    };
    status = jest.fn();
    notes = new TrainerNotesStorage(local, sync, status);
  });

  describe('trainer notes selection', () => {
    it('switches notes with trainer selection and restores them on return', async () => {
      const trainers = Array.from(new Set(Array.from(PokemonIndexToTrainerMap.values(), name => name.trim()))).slice(0, 2);
      const events: Record<string, () => void> = {};
      const textarea = {
        value: '', disabled: true,
        addEventListener: (_: string, handler: () => void) => { events.input = handler; },
      };
      const label = { textContent: '' };
      const status = { textContent: '' };
      const elements: Record<string, object> = {
        '#trainer-battle-notes': textarea,
        '#trainer-battle-notes-label': label,
        '#trainer-battle-notes-status': status,
      };
      const originalWindow = globalThis.window;
      const originalDocument = globalThis.document;
      const originalJquery = Reflect.get(globalThis, '$');
      try {
        Object.assign(globalThis, {
          window: { CURRENT_TRAINER: trainers[0], localStorage: new MemoryStorage() },
          document: { querySelector: (selector: string) => elements[selector] },
          $: () => ({ on: (_: string, handler: () => void) => { events.change = handler; } }),
        });
        initializeTrainerNotes();
        await Promise.resolve();
        textarea.value = 'Plan A';
        events.input();
        window.CURRENT_TRAINER = trainers[1];
        events.change();
        await Promise.resolve();
        expect(textarea.value).toBe('');
        textarea.value = 'Plan B';
        events.input();
        window.CURRENT_TRAINER = trainers[0];
        events.change();
        await Promise.resolve();
        expect(textarea.value).toBe('Plan A');
        expect(label.textContent).toBe(`Notes for ${trainers[0]}`);
      } finally {
        Object.assign(globalThis, {
          window: originalWindow, document: originalDocument,
          $: originalJquery,
        });
      }
    });
  });

  afterEach(() => jest.useRealTimers());

  it('keeps separate notes for trainer battles and persists clearing a note', async () => {
    notes.save('Hope & Albert', 'First plan');
    notes.save('Jeffrey', 'Another plan');
    await advanceSync();
    notes.save('Hope & Albert', '');
    await advanceSync();

    expect(await notes.load('Hope & Albert')).toEqual({ text: '', message: '' });
    expect(await notes.load('Jeffrey')).toEqual({ text: 'Another plan', message: '' });
    expect(sync.set).toHaveBeenLastCalledWith({
      'trainer-battle-note:Hope & Albert': expect.objectContaining({ text: '' }),
    });
  });

  it('restores a newer synced note on another device', async () => {
    sync.get.mockResolvedValue({
      'trainer-battle-note:Jeffrey': { text: 'Synced plan', updatedAt: 123 },
    });
    expect(await notes.load('Jeffrey')).toEqual({ text: 'Synced plan', message: '' });
    expect(JSON.parse(local.getItem('trainer-battle-note:Jeffrey')!)).toMatchObject({
      text: 'Synced plan', dirty: false,
    });
  });

  it('preserves local edits after a sync failure and retries them on reopening', async () => {
    sync.set.mockRejectedValueOnce(new Error('quota exceeded'));
    notes.save('Jeffrey', 'Local plan');
    await advanceSync();
    expect(status).toHaveBeenCalledWith('Jeffrey', expect.stringContaining('could not sync'));

    sync.get.mockResolvedValue({
      'trainer-battle-note:Jeffrey': { text: 'Old plan', updatedAt: 1 },
    });
    const reopened = new TrainerNotesStorage(local, sync, status);
    expect(await reopened.load('Jeffrey')).toEqual({
      text: 'Local plan', message: 'Saved on this device; waiting to sync.',
    });
    await advanceSync();
    expect(sync.set).toHaveBeenLastCalledWith({
      'trainer-battle-note:Jeffrey': expect.objectContaining({ text: 'Local plan' }),
    });
    expect(JSON.parse(local.getItem('trainer-battle-note:Jeffrey')!).dirty).toBe(false);
  });

  it('does not mark a newer edit synced when an older write finishes', async () => {
    let finishWrite!: () => void;
    sync.set.mockImplementationOnce(() => new Promise<void>(resolve => { finishWrite = resolve; }));
    notes.save('Jeffrey', 'First');
    await advanceSync();
    notes.save('Jeffrey', 'Second');
    finishWrite();
    await advanceSync();
    expect(sync.set).toHaveBeenLastCalledWith({
      'trainer-battle-note:Jeffrey': expect.objectContaining({ text: 'Second' }),
    });
    expect(JSON.parse(local.getItem('trainer-battle-note:Jeffrey')!)).toMatchObject({
      text: 'Second', dirty: false,
    });
  });

  it('uploads local-only notes when sync becomes available', async () => {
    new TrainerNotesStorage(local, undefined, status).save('Jeffrey', 'Offline plan');
    expect((await notes.load('Jeffrey')).text).toBe('Offline plan');
    await advanceSync();
    expect(sync.set).toHaveBeenCalledWith({
      'trainer-battle-note:Jeffrey': expect.objectContaining({ text: 'Offline plan' }),
    });
  });
});
