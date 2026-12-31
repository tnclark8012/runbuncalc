import { PokemonIndexToTrainerMap } from '../trainer-sets';

interface NoteRecord {
  text: string;
  updatedAt: number;
  dirty: boolean;
}

export interface SyncStorage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}
type StatusCallback = (trainer: string, message: string) => void;

const PREFIX = 'trainer-battle-note:';

function isNoteRecord(value: unknown): value is NoteRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<NoteRecord>;
  return typeof record.text === 'string' && typeof record.updatedAt === 'number';
}

export class TrainerNotesStorage {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private writes = new Map<string, Promise<void>>();

  constructor(
    private local: Storage,
    private sync: SyncStorage | undefined,
    private onStatus: StatusCallback,
  ) {}

  private key(trainer: string): string {
    return PREFIX + trainer;
  }

  private readLocal(trainer: string): NoteRecord | null {
    const raw = this.local.getItem(this.key(trainer));
    if (raw === null) return null;
    const record: unknown = JSON.parse(raw);
    if (!isNoteRecord(record)) throw new Error('Invalid saved note');
    return record;
  }

  async load(trainer: string): Promise<{ text: string; message: string }> {
    let local = this.readLocal(trainer);
    if (!this.sync) return { text: local?.text ?? '', message: '' };
    if (local?.dirty) {
      this.scheduleSync(trainer);
      return { text: local.text, message: 'Saved on this device; waiting to sync.' };
    }

    try {
      const key = this.key(trainer);
      const result = await this.sync.get(key);
      const remote: unknown = result[key];
      if (remote !== undefined && !isNoteRecord(remote)) throw new Error('Invalid synced note');
      // A pending write may have completed while the sync read was in flight.
      local = this.readLocal(trainer);
      if (local?.dirty) {
        this.scheduleSync(trainer);
        return { text: local.text, message: 'Saved on this device; waiting to sync.' };
      }
      if (isNoteRecord(remote) && (!local || remote.updatedAt > local.updatedAt)) {
        local = { ...remote, dirty: false };
        this.local.setItem(key, JSON.stringify(local));
      } else if (local && (!isNoteRecord(remote) || local.updatedAt > remote.updatedAt)) {
        local = { ...local, dirty: true };
        this.local.setItem(key, JSON.stringify(local));
        this.scheduleSync(trainer);
        return { text: local.text, message: 'Saved on this device; waiting to sync.' };
      }
      return { text: local?.text ?? '', message: '' };
    } catch (error) {
      return {
        text: local?.text ?? '',
        message: `Could not read synced notes: ${String(error)}. Showing notes saved on this device.`,
      };
    }
  }

  save(trainer: string, text: string): void {
    const previous = this.readLocal(trainer);
    const record: NoteRecord = {
      text,
      updatedAt: Math.max(Date.now(), (previous?.updatedAt ?? 0) + 1),
      dirty: !!this.sync,
    };
    this.local.setItem(this.key(trainer), JSON.stringify(record));
    if (this.sync) this.scheduleSync(trainer);
  }

  private scheduleSync(trainer: string): void {
    const timer = this.timers.get(trainer);
    if (timer) clearTimeout(timer);
    this.timers.set(trainer, setTimeout(() => {
      this.timers.delete(trainer);
      const previous = this.writes.get(trainer) ?? Promise.resolve();
      const write = previous.then(() => this.syncNote(trainer));
      this.writes.set(trainer, write);
      void write.then(() => {
        if (this.writes.get(trainer) === write) this.writes.delete(trainer);
      });
    }, 1000));
  }

  private async syncNote(trainer: string): Promise<void> {
    try {
      const record = this.readLocal(trainer);
      if (!record?.dirty || !this.sync) return;
      await this.sync.set({ [this.key(trainer)]: { text: record.text, updatedAt: record.updatedAt } });
      const latest = this.readLocal(trainer);
      if (latest?.updatedAt === record.updatedAt) {
        this.local.setItem(this.key(trainer), JSON.stringify({ ...latest, dirty: false }));
        this.onStatus(trainer, '');
      }
    } catch (error) {
      this.onStatus(trainer, `Saved on this device, but could not sync: ${String(error)}`);
    }
  }
}

export function initializeTrainerNotes(): void {
  const textarea = document.querySelector<HTMLTextAreaElement>('#trainer-battle-notes')!;
  const label = document.querySelector<HTMLElement>('#trainer-battle-notes-label')!;
  const status = document.querySelector<HTMLElement>('#trainer-battle-notes-status')!;
  const sync = typeof chrome !== 'undefined' ? chrome.storage?.sync : undefined;
  const storage = new TrainerNotesStorage(window.localStorage, sync, (trainer, message) => {
    if (trainer === currentTrainer && !unsaved.has(trainer)) status.textContent = message;
  });
  const trainerNames = new Set(Array.from(PokemonIndexToTrainerMap.values(), name => name.trim()));
  const unsaved = new Map<string, string>();
  let currentTrainer: string | undefined;
  let selectionVersion = 0;

  async function selectTrainer(): Promise<void> {
    const trainer = window.CURRENT_TRAINER?.trim();
    if (trainer === currentTrainer) return;
    currentTrainer = trainer && trainerNames.has(trainer) ? trainer : undefined;
    const version = ++selectionVersion;
    textarea.value = '';
    textarea.disabled = true;
    label.textContent = currentTrainer ? `Notes for ${currentTrainer}` : 'Select a trainer to add notes';
    status.textContent = '';
    if (!currentTrainer) return;
    const selected = currentTrainer;
    try {
      const note = await storage.load(selected);
      if (version !== selectionVersion) return;
      textarea.value = unsaved.get(selected) ?? note.text;
      status.textContent = unsaved.has(selected) ? 'Could not save this note on this device.' : note.message;
    } catch (error) {
      if (version !== selectionVersion) return;
      textarea.value = unsaved.get(selected) ?? '';
      status.textContent = `Could not read notes on this device: ${String(error)}`;
    }
    textarea.disabled = false;
  }

  textarea.addEventListener('input', () => {
    if (!currentTrainer) return;
    try {
      storage.save(currentTrainer, textarea.value);
      unsaved.delete(currentTrainer);
      status.textContent = sync ? 'Saved on this device; waiting to sync.' : '';
    } catch (error) {
      unsaved.set(currentTrainer, textarea.value);
      status.textContent = `Could not save this note on this device: ${String(error)}`;
    }
  });

  $('.opposing').on('change', () => { void selectTrainer(); });
  void selectTrainer();
}
