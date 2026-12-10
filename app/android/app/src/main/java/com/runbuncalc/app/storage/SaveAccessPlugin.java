package com.runbuncalc.app.storage;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "SaveAccess")
public final class SaveAccessPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy = new AtomicBoolean();
    private SaveDocumentRepository documents;
    private SaveDocumentRepository romDocuments;

    @Override
    public void load() {
        documents = new SaveDocumentRepository(getContext());
        romDocuments = new SaveDocumentRepository(getContext(), true);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        execute(call, () -> documents(call).getState());
    }

    @PluginMethod
    public void listFiles(PluginCall call) {
        execute(call, () -> documents(call).listFiles());
    }

    @PluginMethod
    public void selectFile(PluginCall call) {
        String uri = call.getString("uri");
        if (uri == null || uri.isEmpty()) {
            call.reject("Select a file from the connected folder.", "INVALID_SELECTION");
            return;
        }
        execute(call, () -> documents(call).selectFile(uri));
    }

    @PluginMethod
    public void readSelected(PluginCall call) {
        execute(call, () -> documents(call).readSelected(Boolean.TRUE.equals(call.getBoolean("includeData", false))));
    }

    @PluginMethod
    public void writeSelected(PluginCall call) {
        String uri = call.getString("expectedUri");
        Long modifiedAt = call.getLong("expectedModifiedAt");
        String sha256 = call.getString("expectedSha256");
        String data = call.getString("dataBase64");
        if (uri == null || modifiedAt == null || sha256 == null || data == null) {
            call.reject("Sync the snapshot before updating its party.", "INVALID_WRITE");
            return;
        }
        execute(call, () -> documents.writeSelected(uri, modifiedAt, sha256, data));
    }

    @PluginMethod
    public void readSelectedPreview(PluginCall call) {
        String uri = call.getString("expectedUri");
        if (uri == null) {
            call.reject("Select a snapshot first.", "INVALID_SELECTION");
            return;
        }
        execute(call, () -> documents.readSelectedPreview(uri));
    }

    @PluginMethod
    public void writeSelectedPreview(PluginCall call) {
        String uri = call.getString("expectedUri");
        String previewUri = call.getString("expectedPreviewUri");
        String data = call.getString("dataBase64");
        if (uri == null || previewUri == null || data == null) {
            call.reject("Read the screenshot before updating it.", "INVALID_WRITE");
            return;
        }
        execute(call, () -> documents.writeSelectedPreview(uri, previewUri, data));
    }

    @PluginMethod
    public void forget(PluginCall call) {
        execute(call, () -> documents(call).forget());
    }

    @PluginMethod
    public void chooseFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        choose(call, intent, "folderPicked");
    }

    @PluginMethod
    public void chooseFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
            "application/octet-stream", "application/gzip", "application/x-gzip",
            "application/x-gba-rom", "application/x-gameboy-advance-rom"
        });
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        choose(call, intent, "filePicked");
    }

    private void choose(PluginCall call, Intent intent, String callback) {
        if (!begin(call)) return;
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (!"rom".equals(call.getString("target", "snapshot"))) {
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        }
        getActivity().runOnUiThread(() -> {
            try {
                startActivityForResult(call, intent, callback);
            } catch (ActivityNotFoundException error) {
                busy.set(false);
                call.reject("No system document picker is available on this device.", "PICKER_UNAVAILABLE", error);
            }
        });
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult result) {
        picked(call, result, true);
    }

    @ActivityCallback
    private void filePicked(PluginCall call, ActivityResult result) {
        picked(call, result, false);
    }

    private void picked(PluginCall call, ActivityResult result, boolean folder) {
        if (call == null) {
            busy.set(false);
            return;
        }
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            busy.set(false);
            call.reject("Selection cancelled. The previous connection is unchanged.", "PICKER_CANCELLED");
            return;
        }
        if ((data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0
            || (data.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) == 0) {
            busy.set(false);
            call.reject("This provider did not grant persistent read access. Choose a local document.", "PERMISSION_REQUIRED");
            return;
        }
        int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        submit(call, () -> documents(call).connect(uri, folder, flags));
    }

    private SaveDocumentRepository documents(PluginCall call) throws SaveAccessException {
        String target = call.getString("target", "snapshot");
        if ("rom".equals(target)) return romDocuments;
        if ("snapshot".equals(target)) return documents;
        throw new SaveAccessException("INVALID_TARGET", "Choose the ROM or snapshot connection.");
    }

    private boolean begin(PluginCall call) {
        if (busy.compareAndSet(false, true)) return true;
        call.reject("Another save operation is in progress.", "BUSY");
        return false;
    }

    private void execute(PluginCall call, Operation action) {
        if (begin(call)) submit(call, action);
    }

    private void submit(PluginCall call, Operation action) {
        try {
            worker.execute(() -> {
                try {
                    JSObject result = action.run();
                    busy.set(false);
                    call.resolve(result);
                } catch (SaveAccessException error) {
                    busy.set(false);
                    call.reject(error.getMessage(), error.code, error);
                } catch (SecurityException error) {
                    busy.set(false);
                    call.reject("Save access was denied. Reconnect the file or folder.", "PERMISSION_REQUIRED", error);
                } catch (FileNotFoundException error) {
                    busy.set(false);
                    call.reject("The save is missing. Reconnect its file or folder.", "FILE_NOT_FOUND", error);
                } catch (IOException | IllegalArgumentException | IllegalStateException | android.database.SQLException error) {
                    busy.set(false);
                    call.reject("Cannot access the save: " + error.getMessage(), "IO_ERROR", error);
                }
            });
        } catch (RejectedExecutionException error) {
            busy.set(false);
            call.reject("Save access has stopped. Reopen the app and try again.", "APP_CLOSED", error);
        }
    }

    private interface Operation {
        JSObject run() throws SaveAccessException, IOException;
    }

    @Override
    protected void handleOnDestroy() {
        worker.shutdownNow();
    }
}
