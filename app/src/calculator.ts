import {describeSaveError, saveAccess, supportsSaveAccess} from './storage/save-access';
import {syncSelectedSnapshot} from './sync/sync';
import {initializeNativeDiagnostics} from './diagnostics';
import {reportWebReady} from './updates';
import {isSameRevision, writebackDisabledReason, writebackParty, type PokeCenterCalculator} from './sync/writeback';
import {loadIconFromUrl, stampSelectedScreenshot} from './sync/screenshot';
import {getApkVersion} from './app-version';
import {isFeatureEnabled} from '../../src/extensions/feature-switches';
import type {CalculatorPartyRequest} from '../../src/exporter/run-and-bun/party-writer';
import type {RunAndBunProgress} from '../../src/exporter/run-and-bun/progress';
import type {GameStateSnapshot} from '../../src/exporter/run-and-bun/types';
import type {SaveRead} from './storage/save-access.contracts';

initializeNativeDiagnostics();
window.addEventListener('runbuncalc:ready', reportWebReady, {once: true});

declare global {
  interface Window {
    extensions?: {
      importBoxJson(json: string): void;
      getPartyWriteRequest(progress?: RunAndBunProgress): CalculatorPartyRequest;
      applySnapshotTrainer(progress: RunAndBunProgress): {selectedTrainer: string | null; reason: string | null};
    };
  }
}

function extensions() {
  const loaded = window.extensions;
  if (!loaded) throw new Error('The calculator has not loaded. Reopen the app and retry.');
  return loaded;
}

const calculator: PokeCenterCalculator = {
  importBox: json => extensions().importBoxJson(json),
  getRequest: progress => extensions().getPartyWriteRequest(progress),
  applyTrainer: progress => { extensions().applySnapshotTrainer(progress); },
};

const controls = document.getElementById('app-controls');
if (!controls) throw new Error('App sync controls are missing.');
if (supportsSaveAccess) {
  controls.hidden = false;
  const button = document.getElementById('app-sync');
  const replaceButton = document.getElementById('app-sync-replace');
  const status = document.getElementById('app-sync-status');
  const writeButton = document.getElementById('app-write-party');
  const writeStatus = document.getElementById('app-write-party-status');
  if (!(button instanceof HTMLButtonElement) || !(replaceButton instanceof HTMLButtonElement) || !status
      || !(writeButton instanceof HTMLButtonElement) || !writeStatus) {
    throw new Error('App sync controls are incomplete.');
  }
  let busy = false;
  let checking = false;
  let lastRead: SaveRead | null = null;
  let lastSnapshot: GameStateSnapshot | null = null;
  let writeMessage = '';
  let writeError = false;
  const setBusy = (value: boolean) => {
    busy = value;
    button.disabled = value;
    replaceButton.disabled = value;
    if (value) writeButton.disabled = true;
  };
  const refreshWriteButton = async () => {
    if (busy || checking) return;
    checking = true;
    writeButton.disabled = true;
    try {
      const state = await saveAccess.getState({target: 'snapshot'});
      let reason = writebackDisabledReason(state);
      // Restrictions from the calculator's snapshot only apply while the save is unchanged; a newer save is checked on click.
      if (!reason && lastSnapshot && isSameRevision(state, lastRead)) {
        if (lastSnapshot.battleMemory.activity !== 'outside-battle') reason = 'Cannot update the party during battle.';
        else reason = calculator.getRequest(lastSnapshot.progress).pokecenterBlockedReason;
      }
      writeButton.title = reason ?? 'Sync any newer save, keep your planned party, and heal it in the snapshot. Reload the snapshot in the emulator afterward.';
      writeButton.disabled = busy || reason !== null;
      if (!busy) {
        writeStatus.setAttribute('role', writeError ? 'alert' : 'status');
        writeStatus.textContent = [writeMessage, reason].filter(Boolean).join(' ');
      }
    } catch (error) {
      writeButton.title = describeSaveError(error);
      writeStatus.setAttribute('role', 'alert');
      writeStatus.textContent = `Cannot check snapshot: ${describeSaveError(error)}`;
    } finally {
      checking = false;
    }
  };
  const sync = async (keepParty: boolean, automatic: boolean) => {
    if (busy || checking) return;
    setBusy(true);
    writeMessage = '';
    writeError = false;
    status.setAttribute('role', 'status');
    status.textContent = automatic ? 'Newer save found. Syncing...' : 'Reading and decoding selected files...';
    try {
      let planned: CalculatorPartyRequest | null = null;
      if (keepParty) {
        try {
          planned = calculator.getRequest();
        } catch {
          planned = null;
        }
      }
      const result = await syncSelectedSnapshot(saveAccess, calculator.importBox, planned);
      lastRead = result.read;
      lastSnapshot = result.snapshot;
      const kept = result.partyKept ? ' Kept your planned party.' : '';
      status.textContent = `${automatic ? 'Auto-synced' : 'Synced'} ${result.pokemon} Pokemon at ${new Date().toLocaleTimeString()}.${kept} ${result.warnings.join(' ')}`;
      try {
        const trainer = extensions().applySnapshotTrainer(result.snapshot.progress);
        status.textContent += trainer.selectedTrainer ? ` Next trainer (documented route): ${trainer.selectedTrainer}.` : ` ${trainer.reason}`;
      } catch (error) {
        status.setAttribute('role', 'alert');
        status.textContent += ` Trainer selection failed: ${describeSaveError(error)}`;
      }
    } catch (error) {
      status.setAttribute('role', 'alert');
      status.textContent = `${automatic ? 'Auto-sync' : 'Sync'} failed: ${describeSaveError(error)}${automatic ? ' Will retry when you return.' : ''}`;
    } finally {
      setBusy(false);
      void refreshWriteButton();
    }
  };
  const autoLoad = async () => {
    if (busy || checking || !isFeatureEnabled('autoLoadStaleSave', await getApkVersion())) return;
    try {
      const state = await saveAccess.getState({target: 'snapshot'});
      if (state.access === 'ready' && state.selectedFile && !isSameRevision(state, lastRead)) await sync(true, true);
    } catch (error) {
      status.setAttribute('role', 'alert');
      status.textContent = `Cannot check for a newer save: ${describeSaveError(error)}`;
    }
  };
  const onReturn = () => {
    if (document.hidden) return;
    void autoLoad().finally(refreshWriteButton);
  };
  window.addEventListener('focus', onReturn);
  document.addEventListener('visibilitychange', onReturn);
  window.setInterval(() => { if (!document.hidden) void refreshWriteButton(); }, 2000);
  // The calculator page script loads after window.extensions; wait for it before the first auto-load.
  window.addEventListener('runbuncalc:ready', onReturn, {once: true});
  void refreshWriteButton();
  button.addEventListener('click', () => void sync(true, false));
  replaceButton.addEventListener('click', () => void sync(false, false));
  writeButton.addEventListener('click', async () => {
    if (busy || checking) return;
    setBusy(true);
    writeStatus.setAttribute('role', 'status');
    writeStatus.textContent = 'Checking for a newer save, backing up and updating the snapshot...';
    try {
      const result = await writebackParty(saveAccess, calculator);
      lastRead = result.read;
      lastSnapshot = result.snapshot;
      const warnings = [...result.warnings];
      if (isFeatureEnabled('stampSaveScreenshot', await getApkVersion())) {
        try {
          await stampSelectedScreenshot(saveAccess, result.read.document.uri, size => loadIconFromUrl('app-icon.png', size));
        } catch (error) {
          warnings.push(`Screenshot not stamped: ${describeSaveError(error)}`);
        }
      }
      writeMessage = [
        `Party updated${result.rebased ? ' after syncing the newer save' : ''}. Backup: ${result.backupName}.`,
        'Reload the snapshot in the emulator before continuing.', ...warnings,
      ].join(' ');
      writeError = false;
      writeStatus.textContent = writeMessage;
    } catch (error) {
      writeStatus.setAttribute('role', 'alert');
      writeMessage = `Party update failed: ${describeSaveError(error)}`;
      writeError = true;
      writeStatus.textContent = writeMessage;
    } finally {
      setBusy(false);
      void refreshWriteButton();
    }
  });
}
