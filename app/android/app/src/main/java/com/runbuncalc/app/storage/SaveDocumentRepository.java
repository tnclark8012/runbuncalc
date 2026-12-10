package com.runbuncalc.app.storage;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayInputStream;
import java.util.Arrays;
import java.util.zip.GZIPInputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;

public final class SaveDocumentRepository {
    private static final String[] COLUMNS = {
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_SIZE,
        DocumentsContract.Document.COLUMN_LAST_MODIFIED,
        DocumentsContract.Document.COLUMN_MIME_TYPE
    };
    private static final int MAX_PREVIEW_BYTES = 1024 * 1024;
    private final ContentResolver resolver;
    private final SaveSelectionStore selections;
    private final SaveSelectionStore otherSelections;
    private final SaveFileReader reader = new SaveFileReader();
    private final boolean rom;

    public SaveDocumentRepository(Context context) {
        this(context, false);
    }

    public SaveDocumentRepository(Context context, boolean rom) {
        this.rom = rom;
        resolver = context.getContentResolver();
        selections = new SaveSelectionStore(context, rom ? "rom-connection" : "save-connection");
        otherSelections = new SaveSelectionStore(context, rom ? "save-connection" : "rom-connection");
    }

    public JSObject getState() throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        JSObject state = new JSObject();
        state.put("source", selection.source());
        state.put("folderUri", nullable(selection.folderUri));
        state.put("selectedUri", nullable(selection.fileUri));
        state.put("selectedFile", JSObject.NULL);
        state.put("canWrite", !rom && selection.folderUri != null && hasWriteGrant(selection.grantUri()));
        if (selection.grantUri() == null) {
            state.put("access", "unconfigured");
            return state;
        }
        if (!hasGrant(selection.grantUri())) {
            state.put("access", "permission-required");
            return state;
        }
        try {
            if (selection.folderUri != null) metadata(rootDocument(selection.folderUri));
            if (selection.fileUri != null) state.put("selectedFile", metadata(Uri.parse(selection.fileUri)).json());
            state.put("access", "ready");
        } catch (SecurityException error) {
            state.put("access", "permission-required");
        } catch (FileNotFoundException error) {
            state.put("access", "missing");
        }
        return state;
    }

    public JSObject connect(Uri uri, boolean folder) throws SaveAccessException, IOException {
        return connect(uri, folder, Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }

    public JSObject connect(Uri uri, boolean folder, int flags) throws SaveAccessException, IOException {
        if (!"content".equals(uri.getScheme())) {
            throw new SaveAccessException("INVALID_URI", "Choose a document using Android's system picker.");
        }
        SaveSelection previous = selections.load();
        SaveSelection next = folder ? SaveSelection.folder(uri.toString()) : SaveSelection.file(uri.toString());
        boolean alreadyGranted = hasGrant(uri.toString());
        resolver.takePersistableUriPermission(uri, flags & (Intent.FLAG_GRANT_READ_URI_PERMISSION
            | (rom ? 0 : Intent.FLAG_GRANT_WRITE_URI_PERMISSION)));
        try {
            Document selected = metadata(folder ? rootDocument(uri.toString()) : uri);
            if (!folder) validateFile(selected);
            selections.save(next);
        } catch (IOException | SaveAccessException | SecurityException error) {
            if (!alreadyGranted) release(uri.toString());
            throw error;
        }
        if (!Objects.equals(previous.grantUri(), next.grantUri())) release(previous.grantUri());
        return getState();
    }

    public JSObject listFiles() throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        if (selection.folderUri == null) {
            throw new SaveAccessException("NO_FOLDER", "Connect a save folder first.");
        }
        Uri tree = Uri.parse(selection.folderUri);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree,
            DocumentsContract.getTreeDocumentId(tree));
        JSArray files = new JSArray();
        List<Document> snapshots = new ArrayList<>();
        boolean truncated = false;
        try (Cursor cursor = query(children)) {
            while (cursor.moveToNext()) {
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(4))) continue;
                if (!allowsName(cursor.getString(1))) continue;
                if ((rom ? files.length() : snapshots.size()) == 200) {
                    truncated = true;
                    break;
                }
                Uri document = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                Document file = document(cursor, document);
                if (rom) files.put(file.json());
                else snapshots.add(file);
            }
        }
        if (!rom) {
            Map<String, Document> previews = new HashMap<>();
            for (Document snapshot : snapshots) previews.put(previewName(snapshot.name), null);
            try (Cursor cursor = query(children)) {
                while (cursor.moveToNext()) {
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(4))) continue;
                    String name = cursor.getString(1);
                    if (name == null || !previews.containsKey(name.toLowerCase(Locale.ROOT))) continue;
                    Uri uri = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                    previews.put(name.toLowerCase(Locale.ROOT), document(cursor, uri));
                }
            }
            for (Document snapshot : snapshots) {
                Document preview = previews.get(previewName(snapshot.name));
                if (preview == null) continue;
                JSObject file = snapshot.json();
                file.put("preview", preview.json());
                files.put(file);
            }
        }
        JSObject result = new JSObject();
        result.put("files", files);
        result.put("truncated", truncated);
        return result;
    }

    private static String previewName(String snapshotName) {
        return snapshotName.toLowerCase(Locale.ROOT).replaceFirst("\\.jg0$", ".js0");
    }

    public JSObject selectFile(String value) throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        if (selection.folderUri == null) throw new SaveAccessException("NO_FOLDER", "Connect a save folder first.");
        Uri tree = Uri.parse(selection.folderUri);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree,
            DocumentsContract.getTreeDocumentId(tree));
        try (Cursor cursor = query(children)) {
            while (cursor.moveToNext()) {
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(4))) continue;
                Uri document = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                if (document.toString().equals(value)) {
                    validateFile(document(cursor, document));
                    selections.save(selection.selectChild(document.toString()));
                    return getState();
                }
            }
        }
        throw new SaveAccessException("INVALID_SELECTION", "Choose a file from the connected folder. Refresh its listing if it changed.");
    }

    public JSObject readSelected() throws SaveAccessException, IOException {
        return readSelected(false);
    }

    public JSObject readSelected(boolean includeData) throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        if (selection.fileUri == null) throw new SaveAccessException("NO_FILE", "Select a save file first.");
        if (!hasGrant(selection.grantUri())) {
            throw new SaveAccessException("PERMISSION_REQUIRED", "Save access was revoked. Reconnect the file or folder.");
        }
        Uri uri = Uri.parse(selection.fileUri);
        Document before = metadata(uri);
        validateFile(before);
        SaveFileReader.Result read;
        try (InputStream stream = resolver.openInputStream(uri)) {
            if (stream == null) throw new IOException("The provider returned no file stream.");
            read = reader.read(stream, SaveFileReader.MAX_BYTES, includeData);
        }
        Document after = metadata(uri);
        if (!Objects.equals(before.size, after.size) || !Objects.equals(before.modifiedAt, after.modifiedAt)
            || (after.size != null && after.size != read.bytes)) {
            throw new SaveAccessException("FILE_CHANGED", "The save changed during the read. Wait for the emulator to finish saving, then retry.");
        }
        JSObject result = new JSObject();
        result.put("document", after.json());
        result.put("bytes", read.bytes);
        result.put("sha256", read.sha256);
        result.put("readAt", Instant.now().toString());
        if (includeData) result.put("dataBase64", Base64.encodeToString(read.data, Base64.NO_WRAP));
        return result;
    }

    public JSObject writeSelected(String expectedUri, long expectedModifiedAt, String expectedSha256, String dataBase64)
        throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        if (rom || selection.folderUri == null || !hasWriteGrant(selection.grantUri())) {
            throw new SaveAccessException("WRITE_PERMISSION_REQUIRED",
                "Reconnect the snapshot folder with write access in App settings before updating the party.");
        }
        if (!Objects.equals(selection.fileUri, expectedUri) || expectedModifiedAt <= 0
            || !expectedSha256.matches("[0-9a-f]{64}")) {
            throw new SaveAccessException("FILE_CHANGED", "The snapshot connection changed. Sync again before updating the party.");
        }
        if (dataBase64.length() > 2 * 1024 * 1024) {
            throw new SaveAccessException("INVALID_WRITE", "The updated snapshot is too large.");
        }
        byte[] replacement = Base64.decode(dataBase64, Base64.DEFAULT);
        validateWritableSnapshot(replacement);
        JSObject current = checkedRead(expectedUri, expectedModifiedAt, expectedSha256);
        byte[] original = Base64.decode(current.getString("dataBase64"), Base64.DEFAULT);
        validateWritableSnapshot(original);
        Document selected = metadata(Uri.parse(expectedUri));
        String backupName = selected.name + ".bak";
        Uri backup = backupDocument(selection.folderUri, backupName, expectedUri);
        writeBytes(backup, original);
        if (!Arrays.equals(original, readBytes(backup))) {
            throw new SaveAccessException("BACKUP_FAILED", "The backup could not be verified. The snapshot was not overwritten.");
        }
        // Backup creation may take time: recheck both the timestamp and content immediately before truncating.
        checkedRead(expectedUri, expectedModifiedAt, expectedSha256);
        try {
            writeBytes(Uri.parse(expectedUri), replacement);
            JSObject result = readSelected(true);
            byte[] written = Base64.decode(result.getString("dataBase64"), Base64.DEFAULT);
            if (!Arrays.equals(replacement, written)) throw new IOException("Written snapshot differs from the requested data.");
            result.remove("dataBase64");
            result.put("backupName", backupName);
            return result;
        } catch (IOException | SaveAccessException | SecurityException error) {
            throw new SaveAccessException("WRITE_UNCONFIRMED",
                "The snapshot write could not be confirmed. Stop the emulator and check " + backupName
                    + " before retrying; it contains the pre-write snapshot. " + error.getMessage(), error);
        }
    }

    /** Finds the .js0 screenshot paired with the selected snapshot in the connected folder. */
    private Document selectedPreview(String expectedUri) throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        if (rom || selection.folderUri == null || selection.fileUri == null || !hasGrant(selection.grantUri())) {
            throw new SaveAccessException("NO_FOLDER", "Connect the snapshot folder in App settings.");
        }
        if (!selection.fileUri.equals(expectedUri)) {
            throw new SaveAccessException("FILE_CHANGED", "The snapshot connection changed.");
        }
        String name = previewName(metadata(Uri.parse(expectedUri)).name);
        Uri tree = Uri.parse(selection.folderUri);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        Document found = null;
        try (Cursor cursor = query(children)) {
            while (cursor.moveToNext()) {
                String candidate = cursor.getString(1);
                if (candidate == null || !candidate.toLowerCase(Locale.ROOT).equals(name)
                    || DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(4))) continue;
                if (found != null) throw new SaveAccessException("PREVIEW_AMBIGUOUS", "More than one matching screenshot exists.");
                found = document(cursor, DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0)));
            }
        }
        if (found == null) throw new SaveAccessException("PREVIEW_MISSING", "The snapshot has no matching .js0 screenshot.");
        return found;
    }

    private static boolean isJpeg(byte[] bytes) {
        return bytes.length >= 4 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8
            && (bytes[bytes.length - 2] & 0xFF) == 0xFF && (bytes[bytes.length - 1] & 0xFF) == 0xD9;
    }

    public JSObject readSelectedPreview(String expectedUri) throws SaveAccessException, IOException {
        Document preview = selectedPreview(expectedUri);
        byte[] bytes;
        try (InputStream stream = resolver.openInputStream(Uri.parse(preview.uri))) {
            if (stream == null) throw new IOException("The provider returned no file stream.");
            bytes = reader.read(stream, MAX_PREVIEW_BYTES, true).data;
        }
        if (!isJpeg(bytes)) throw new SaveAccessException("INVALID_PREVIEW", "The screenshot is not a JPEG.");
        JSObject result = new JSObject();
        result.put("document", preview.json());
        result.put("dataBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
        return result;
    }

    /** Overwrites the paired screenshot without a backup: it is cosmetic and regenerated by the emulator. */
    public JSObject writeSelectedPreview(String expectedUri, String expectedPreviewUri, String dataBase64)
        throws SaveAccessException, IOException {
        SaveSelection selection = selections.load();
        if (selection.folderUri == null || !hasWriteGrant(selection.grantUri())) {
            throw new SaveAccessException("WRITE_PERMISSION_REQUIRED", "Reconnect the snapshot folder with write access in App settings.");
        }
        Document preview = selectedPreview(expectedUri);
        if (!preview.uri.equals(expectedPreviewUri)) throw new SaveAccessException("FILE_CHANGED", "The screenshot changed.");
        if (dataBase64.length() > MAX_PREVIEW_BYTES * 2) throw new SaveAccessException("INVALID_WRITE", "The screenshot is too large.");
        byte[] replacement = Base64.decode(dataBase64, Base64.DEFAULT);
        if (!isJpeg(replacement)) throw new SaveAccessException("INVALID_WRITE", "The screenshot is not a JPEG.");
        Uri uri = Uri.parse(preview.uri);
        writeBytes(uri, replacement);
        try (InputStream stream = resolver.openInputStream(uri)) {
            if (stream == null || !Arrays.equals(replacement, reader.read(stream, MAX_PREVIEW_BYTES, true).data)) {
                throw new IOException("The written screenshot differs from the requested data.");
            }
        }
        JSObject result = new JSObject();
        result.put("document", metadata(uri).json());
        return result;
    }

    private JSObject checkedRead(String uri, long modifiedAt, String sha256) throws SaveAccessException, IOException {
        JSObject current = readSelected(true);
        JSObject document = current.getJSObject("document");
        if (document == null || !uri.equals(document.getString("uri"))
            || document.optLong("modifiedAt", -1) != modifiedAt
            || !sha256.equals(current.getString("sha256"))) {
            throw new SaveAccessException("FILE_CHANGED", "The snapshot changed since the last sync. Sync again before updating the party.");
        }
        return current;
    }

    private Uri backupDocument(String folder, String name, String selectedUri) throws IOException, SaveAccessException {
        Uri tree = Uri.parse(folder);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        Uri backup = null;
        try (Cursor cursor = query(children)) {
            while (cursor.moveToNext()) {
                if (!name.equals(cursor.getString(1))) continue;
                Uri found = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                if (backup != null || sameDocument(found, Uri.parse(selectedUri))
                    || DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(4))) {
                    throw new SaveAccessException("BACKUP_FAILED", "Cannot safely identify the snapshot's .bak backup.");
                }
                backup = found;
            }
        }
        if (backup == null) backup = DocumentsContract.createDocument(resolver, rootDocument(folder), "application/octet-stream", name);
        if (backup == null || sameDocument(backup, Uri.parse(selectedUri)) || !name.equals(metadata(backup).name)) {
            throw new SaveAccessException("BACKUP_FAILED", "The provider could not create the exact .bak backup. The snapshot was not overwritten.");
        }
        return backup;
    }

    private static boolean sameDocument(Uri first, Uri second) {
        return Objects.equals(first.getAuthority(), second.getAuthority())
            && Objects.equals(DocumentsContract.getDocumentId(first), DocumentsContract.getDocumentId(second));
    }

    private void writeBytes(Uri uri, byte[] bytes) throws IOException {
        try (OutputStream stream = resolver.openOutputStream(uri, "wt")) {
            if (stream == null) throw new IOException("The provider returned no write stream.");
            stream.write(bytes);
            stream.flush();
        }
    }

    private byte[] readBytes(Uri uri) throws IOException, SaveAccessException {
        try (InputStream stream = resolver.openInputStream(uri)) {
            if (stream == null) throw new IOException("The provider returned no read stream.");
            return reader.read(stream, SaveFileReader.MAX_BYTES, true).data;
        }
    }

    private static void validateWritableSnapshot(byte[] bytes) throws IOException, SaveAccessException {
        try (GZIPInputStream stream = new GZIPInputStream(new ByteArrayInputStream(bytes))) {
            byte[] memory = new byte[740238];
            int position = 0;
            while (position < memory.length) {
                int count = stream.read(memory, position, memory.length - position);
                if (count < 0) break;
                position += count;
            }
            if (position != memory.length || stream.read() != -1 || memory[0] != 10
                || memory[1] != 0 || memory[2] != 0 || memory[3] != 0) {
                throw new SaveAccessException("INVALID_WRITE", "Unsupported or truncated John GBA format-10 snapshot.");
            }
            if ((memory[0x1DF + 0x26F9] & 2) != 0) {
                throw new SaveAccessException("IN_BATTLE", "Cannot update the party during battle.");
            }
        }
    }

    private boolean allowsName(String name) {
        return name != null && (rom ? name.matches("(?i).+\\.gba") : name.matches("(?i).+\\.jg0"));
    }

    private void validateFile(Document document) throws SaveAccessException {
        if (document.directory || !allowsName(document.name)) {
            throw new SaveAccessException("INVALID_SELECTION",
                rom ? "Select a Run & Bun ROM (.gba)." : "Select a John GBA slot-0 snapshot (.jg0). Other slots, .sav files, and .js0 previews are not supported.");
        }
    }

    public JSObject forget() throws SaveAccessException, IOException {
        // This preference file belongs exclusively to this plugin; also permits recovery from invalid data.
        SaveSelection old;
        try {
            old = selections.load();
        } catch (SaveAccessException error) {
            if (!"INVALID_SELECTION".equals(error.code)) throw error;
            old = null;
        }
        selections.clear();
        if (old != null) release(old.grantUri());
        return getState();
    }

    private boolean hasGrant(String value) {
        for (UriPermission grant : resolver.getPersistedUriPermissions()) {
            if (grant.isReadPermission() && grant.getUri().toString().equals(value)) return true;
        }
        return false;
    }

    private boolean hasWriteGrant(String value) {
        for (UriPermission grant : resolver.getPersistedUriPermissions()) {
            if (grant.isReadPermission() && grant.isWritePermission() && grant.getUri().toString().equals(value)) return true;
        }
        return false;
    }

    private void release(String value) throws SaveAccessException {
        if (value == null || !hasGrant(value)) return;
        // A folder grant can be shared by the independent ROM and snapshot connections.
        if (Objects.equals(otherSelections.load().grantUri(), value)) return;
        for (UriPermission grant : resolver.getPersistedUriPermissions()) {
            if (!grant.getUri().toString().equals(value)) continue;
            int flags = (grant.isReadPermission() ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0)
                | (grant.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0);
            resolver.releasePersistableUriPermission(Uri.parse(value), flags);
            break;
        }
    }

    private static Uri rootDocument(String value) {
        Uri tree = Uri.parse(value);
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    private Cursor query(Uri uri) throws IOException {
        Cursor cursor = resolver.query(uri, COLUMNS, null, null, null);
        if (cursor == null) throw new IOException("The document provider returned no response. Try reconnecting.");
        return cursor;
    }

    private Document metadata(Uri uri) throws IOException {
        try (Cursor cursor = query(uri)) {
            if (!cursor.moveToFirst()) throw new FileNotFoundException("The selected document no longer exists.");
            return document(cursor, uri);
        }
    }

    private static Document document(Cursor cursor, Uri uri) throws IOException {
        if (cursor.isNull(1)) throw new IOException("The document provider returned no filename.");
        return new Document(uri.toString(), cursor.getString(1),
            cursor.isNull(2) ? null : cursor.getLong(2),
            cursor.isNull(3) ? null : cursor.getLong(3),
            DocumentsContract.Document.MIME_TYPE_DIR.equals(cursor.getString(4)));
    }

    private static Object nullable(Object value) {
        return value == null ? JSObject.NULL : value;
    }

    private static final class Document {
        final String uri;
        final String name;
        final Long size;
        final Long modifiedAt;
        final boolean directory;

        Document(String uri, String name, Long size, Long modifiedAt, boolean directory) {
            this.uri = uri;
            this.name = name;
            this.size = size;
            this.modifiedAt = modifiedAt;
            this.directory = directory;
        }

        JSObject json() {
            JSObject result = new JSObject();
            result.put("uri", uri);
            result.put("name", name);
            result.put("size", nullable(size));
            result.put("modifiedAt", nullable(modifiedAt));
            return result;
        }
    }
}
