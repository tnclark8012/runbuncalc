import {describeSaveError, saveAccess, supportsSaveAccess} from './storage/save-access';
import {syncSelectedSnapshot} from './sync/sync';
import {initializeNativeDiagnostics} from './diagnostics';
import {reportWebReady} from './updates';
import {writebackDisabledReason, writebackParty, type SyncBaseline} from './sync/writeback';
import type {CalculatorPartyRequest} from '../../src/exporter/run-and-bun/party-writer';
import type {RunAndBunProgress} from '../../src/exporter/run-and-bun/progress';

initializeNativeDiagnostics();
window.addEventListener('runbuncalc:ready', reportWebReady, {once: true});

declare global {
  interface Window {
    extensions?: {
      importBoxJson(json: string): void;
      getPartyWriteRequest(progress: RunAndBunProgress): CalculatorPartyRequest;
      applySnapshotTrainer(progress: RunAndBunProgress): {selectedTrainer: string | null; reason: string | null};
    };
  }
}

const controls = document.getElementById('app-controls');
if (!controls) throw new Error('App sync controls are missing.');
if (supportsSaveAccess) {
  controls.hidden = false;
  const button = document.getElementById('app-sync');
  const status = document.getElementById('app-sync-status');
  const writeButton = document.getElementById('app-write-party');
  const writeStatus = document.getElementById('app-write-party-status');
  if (!(button instanceof HTMLButtonElement) || !status || !(writeButton instanceof HTMLButtonElement) || !writeStatus) {
    throw new Error('App sync controls are incomplete.');
  }
  let busy = false;
  let checking = false;
  let baseline: SyncBaseline | null = null;
  let writeMessage = '';
  let writeError = false;
  const refreshWriteButton = async () => {
    if (busy || checking) return;
    checking = true;
    writeButton.disabled = true;
    try {
      const state = await saveAccess.getState({target: 'snapshot'});
      let reason = writebackDisabledReason(state, baseline);
      if (!reason && baseline) reason = window.extensions?.getPartyWriteRequest(baseline.snapshot.progress).pokecenterBlockedReason ?? null;
      writeButton.title = reason ?? 'Back up the snapshot and match its party to the calculator. Reload this snapshot in the emulator afterward.';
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
  window.addEventListener('focus', refreshWriteButton);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshWriteButton(); });
  window.setInterval(() => { if (!document.hidden) void refreshWriteButton(); }, 2000);
  void refreshWriteButton();
  button.addEventListener('click', async () => {
    if (busy || checking) return;
    busy = true;
    baseline = null;
    writeMessage = '';
    writeError = false;
    button.disabled = true;
    writeButton.disabled = true;
    status.setAttribute('role', 'status');
    status.textContent = 'Reading and decoding selected files...';
    try {
      const importer = window.extensions?.importBoxJson;
      if (!importer) throw new Error('The calculator has not loaded. Reopen the app and retry.');
      const result = await syncSelectedSnapshot(saveAccess, importer);
      baseline = result.baseline;
      status.textContent = `Synced ${result.pokemon} Pokemon at ${new Date().toLocaleTimeString()}. ${result.warnings.join(' ')}`;
      try {
        const trainer = window.extensions?.applySnapshotTrainer(result.baseline.snapshot.progress);
        if (!trainer) throw new Error('The calculator trainer controls are unavailable.');
        status.textContent += trainer.selectedTrainer ? ` Next trainer (documented route): ${trainer.selectedTrainer}.` : ` ${trainer.reason}`;
      } catch (error) {
        status.setAttribute('role', 'alert');
        status.textContent += ` Trainer selection failed: ${describeSaveError(error)}`;
      }
    } catch (error) {
      status.setAttribute('role', 'alert');
      status.textContent = `Sync failed: ${describeSaveError(error)}`;
    } finally {
      busy = false;
      button.disabled = false;
      void refreshWriteButton();
    }
  });
  writeButton.addEventListener('click', async () => {
    if (busy || checking || !baseline) return;
    busy = true;
    button.disabled = true;
    writeButton.disabled = true;
    writeStatus.setAttribute('role', 'status');
    writeStatus.textContent = 'Backing up and updating the snapshot...';
    try {
      const request = window.extensions?.getPartyWriteRequest(baseline.snapshot.progress);
      if (!request) throw new Error('The calculator has not loaded. Reopen the app and retry.');
      const result = await writebackParty(saveAccess, baseline, request);
      baseline = result.baseline;
      writeMessage = `Party updated. Backup: ${result.backupName}. Reload the snapshot in the emulator before continuing.`;
      writeError = false;
      writeStatus.textContent = writeMessage;
    } catch (error) {
      writeStatus.setAttribute('role', 'alert');
      writeMessage = `Party update failed: ${describeSaveError(error)}`;
      writeError = true;
      writeStatus.textContent = writeMessage;
    } finally {
      busy = false;
      button.disabled = false;
      void refreshWriteButton();
    }
  });
}
