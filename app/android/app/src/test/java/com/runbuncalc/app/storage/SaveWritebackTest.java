package com.runbuncalc.app.storage;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ProviderInfo;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.util.Base64;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.file.Files;
import java.util.zip.GZIPOutputStream;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowContentResolver;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 37)
public class SaveWritebackTest {
    private SaveDocumentRepository repository;
    private WriteProvider provider;
    private byte[] original;
    private byte[] replacement;

    @Before
    public void setUp() throws Exception {
        Context context = RuntimeEnvironment.getApplication();
        new SaveSelectionStore(context).clear();
        new SaveSelectionStore(context, "rom-connection").clear();
        original = snapshot(false, 0);
        replacement = snapshot(false, 1);
        provider = new WriteProvider();
        ProviderInfo info = new ProviderInfo();
        info.authority = "write-saves";
        info.exported = true;
        info.grantUriPermissions = true;
        info.readPermission = "android.permission.MANAGE_DOCUMENTS";
        info.writePermission = "android.permission.MANAGE_DOCUMENTS";
        provider.attachInfo(context, info);
        ShadowContentResolver.registerProviderInternal("write-saves", provider);
        Files.write(provider.save.toPath(), original);
        repository = new SaveDocumentRepository(context);
        repository.connect(Uri.parse("content://write-saves/tree/folder"), true,
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        repository.selectFile("content://write-saves/tree/folder/document/save");
    }

    private JSObject write(JSObject baseline) throws Exception {
        return repository.writeSelected(baseline.getJSObject("document").getString("uri"),
            baseline.getJSObject("document").optLong("modifiedAt"), baseline.getString("sha256"),
            Base64.encodeToString(replacement, Base64.NO_WRAP));
    }

    @Test
    public void backsUpExactOriginalAndReturnsVerifiedWrittenRevision() throws Exception {
        assertTrue(repository.getState().getBoolean("canWrite"));
        JSObject result = write(repository.readSelected());
        assertArrayEquals(original, Files.readAllBytes(provider.backup.toPath()));
        assertArrayEquals(replacement, Files.readAllBytes(provider.save.toPath()));
        assertEquals("save.jg0.bak", result.getString("backupName"));
        assertEquals(repository.readSelected().getString("sha256"), result.getString("sha256"));
        assertFalse(result.has("dataBase64"));
        assertEquals(2L, result.getJSObject("document").getLong("modifiedAt"));
    }

    @Test
    public void replacesThePreviousBakOnlyAfterTheNextSuccessfulBaselineCheck() throws Exception {
        write(repository.readSelected());
        JSObject next = repository.readSelected();
        byte[] previous = replacement;
        replacement = snapshot(false, 2);
        write(next);
        assertArrayEquals(previous, Files.readAllBytes(provider.backup.toPath()));
        assertArrayEquals(replacement, Files.readAllBytes(provider.save.toPath()));
    }

    @Test
    public void refusesTimestampAndContentChangesWithoutTouchingTheBackupOrSnapshot() throws Exception {
        JSObject baseline = repository.readSelected();
        provider.modifiedAt++;
        assertEquals("FILE_CHANGED", assertThrows(SaveAccessException.class, () -> write(baseline)).code);
        assertFalse(provider.backup.exists());
        provider.modifiedAt--;
        Files.write(provider.save.toPath(), snapshot(false, 3));
        assertEquals("FILE_CHANGED", assertThrows(SaveAccessException.class, () -> write(baseline)).code);
        assertFalse(provider.backup.exists());
    }

    @Test
    public void refusesBattleSnapshotsBeforeMakingABackup() throws Exception {
        Files.write(provider.save.toPath(), snapshot(true, 0));
        assertEquals("IN_BATTLE", assertThrows(SaveAccessException.class,
            () -> write(repository.readSelected())).code);
        assertFalse(provider.backup.exists());
    }

    @Test
    public void abortsIfTheSaveChangesWhileTheBackupIsBeingWritten() throws Exception {
        JSObject baseline = repository.readSelected();
        provider.changeDuringBackup = true;
        assertEquals("FILE_CHANGED", assertThrows(SaveAccessException.class, () -> write(baseline)).code);
        assertArrayEquals(original, Files.readAllBytes(provider.save.toPath()));
        assertEquals(0, provider.saveWrites);
    }

    @Test
    public void backupFailureNeverTruncatesTheSnapshot() throws Exception {
        JSObject baseline = repository.readSelected();
        provider.failBackup = true;
        assertThrows(IOException.class, () -> write(baseline));
        assertArrayEquals(original, Files.readAllBytes(provider.save.toPath()));
        assertEquals(0, provider.saveWrites);
    }

    @Test
    public void rejectsBackupAliasesAndCorruptionBeforeTruncatingTheSnapshot() throws Exception {
        JSObject baseline = repository.readSelected();
        provider.aliasBackup = true;
        assertEquals("BACKUP_FAILED", assertThrows(SaveAccessException.class, () -> write(baseline)).code);
        assertArrayEquals(original, Files.readAllBytes(provider.save.toPath()));
        provider.aliasBackup = false;
        provider.corruptBackup = true;
        assertEquals("BACKUP_FAILED", assertThrows(SaveAccessException.class, () -> write(baseline)).code);
        assertArrayEquals(original, Files.readAllBytes(provider.save.toPath()));
        assertEquals(0, provider.saveWrites);
    }

    @Test
    public void uncertainWritePreservesBackupAndDoesNotReturnSuccess() throws Exception {
        JSObject baseline = repository.readSelected();
        provider.failSave = true;
        SaveAccessException error = assertThrows(SaveAccessException.class, () -> write(baseline));
        assertEquals("WRITE_UNCONFIRMED", error.code);
        assertTrue(error.getMessage().contains("save.jg0.bak"));
        assertArrayEquals(original, Files.readAllBytes(provider.backup.toPath()));
    }

    @Test
    public void requiresAWriteEnabledFolderAndKnownTimestamp() throws Exception {
        JSObject baseline = repository.readSelected();
        assertEquals("FILE_CHANGED", assertThrows(SaveAccessException.class, () -> repository.writeSelected(
            baseline.getJSObject("document").getString("uri"), 0, baseline.getString("sha256"),
            Base64.encodeToString(replacement, Base64.NO_WRAP))).code);
        Context context = RuntimeEnvironment.getApplication();
        context.getContentResolver().releasePersistableUriPermission(Uri.parse("content://write-saves/tree/folder"),
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        assertEquals("WRITE_PERMISSION_REQUIRED", assertThrows(SaveAccessException.class, () -> write(baseline)).code);
        assertFalse(provider.backup.exists());
    }

    @Test
    public void readsAndOverwritesOnlyThePairedJpegScreenshot() throws Exception {
        String uri = "content://write-saves/tree/folder/document/save";
        assertEquals("PREVIEW_MISSING", assertThrows(SaveAccessException.class, () -> repository.readSelectedPreview(uri)).code);
        byte[] jpeg = {(byte) 0xFF, (byte) 0xD8, 1, (byte) 0xFF, (byte) 0xD9};
        byte[] stamped = {(byte) 0xFF, (byte) 0xD8, 2, 3, (byte) 0xFF, (byte) 0xD9};
        Files.write(provider.preview.toPath(), jpeg);
        JSObject read = repository.readSelectedPreview(uri);
        assertEquals(Base64.encodeToString(jpeg, Base64.NO_WRAP), read.getString("dataBase64"));
        String previewUri = read.getJSObject("document").getString("uri");
        assertEquals("INVALID_WRITE", assertThrows(SaveAccessException.class, () -> repository.writeSelectedPreview(
            uri, previewUri, Base64.encodeToString(new byte[] {1, 2, 3}, Base64.NO_WRAP))).code);
        assertEquals("FILE_CHANGED", assertThrows(SaveAccessException.class, () -> repository.writeSelectedPreview(
            "content://write-saves/tree/folder/document/other", previewUri, Base64.encodeToString(stamped, Base64.NO_WRAP))).code);
        repository.writeSelectedPreview(uri, previewUri, Base64.encodeToString(stamped, Base64.NO_WRAP));
        assertArrayEquals(stamped, Files.readAllBytes(provider.preview.toPath()));
        assertArrayEquals(original, Files.readAllBytes(provider.save.toPath()));
        assertFalse(provider.backup.exists());
    }

    private static byte[] snapshot(boolean battle, int marker) throws IOException {
        byte[] bytes = new byte[740238];
        bytes[0] = 10;
        bytes[0x1DF + 0x26F9] = (byte) (battle ? 2 : 0);
        bytes[1000] = (byte) marker;
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (GZIPOutputStream gzip = new GZIPOutputStream(output)) {
            gzip.write(bytes);
        }
        return output.toByteArray();
    }

    public static class WriteProvider extends ContentProvider {
        File save;
        File backup;
        File preview;
        long modifiedAt = 1;
        boolean failBackup;
        boolean failSave;
        boolean changeDuringBackup;
        boolean aliasBackup;
        boolean corruptBackup;
        int saveWrites;

        @Override public boolean onCreate() {
            try {
                File folder = Files.createTempDirectory(getContext().getCacheDir().toPath(), "writeback").toFile();
                save = new File(folder, "save.jg0");
                backup = new File(folder, "save.jg0.bak");
                preview = new File(folder, "SAVE.js0");
                return true;
            } catch (IOException error) {
                throw new IllegalStateException(error);
            }
        }

        private MatrixCursor cursor(String[] projection) {
            return new MatrixCursor(projection == null ? new String[] {
                DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED,
                DocumentsContract.Document.COLUMN_MIME_TYPE
            } : projection);
        }

        private void row(MatrixCursor cursor, String id) {
            boolean folder = id.equals("folder");
            File file = file(id);
            MatrixCursor.RowBuilder row = cursor.newRow();
            for (String column : cursor.getColumnNames()) {
                switch (column) {
                    case DocumentsContract.Document.COLUMN_DOCUMENT_ID: row.add(id); break;
                    case DocumentsContract.Document.COLUMN_DISPLAY_NAME: row.add(folder ? "folder" : file.getName()); break;
                    case DocumentsContract.Document.COLUMN_SIZE: row.add(folder ? null : file.length()); break;
                    case DocumentsContract.Document.COLUMN_LAST_MODIFIED: row.add(folder ? null : modifiedAt); break;
                    case DocumentsContract.Document.COLUMN_MIME_TYPE:
                        row.add(folder ? DocumentsContract.Document.MIME_TYPE_DIR : "application/octet-stream"); break;
                    default: row.add(null);
                }
            }
        }

        private Cursor queryDocument(String id, String[] projection) {
            MatrixCursor cursor = cursor(projection);
            row(cursor, id);
            return cursor;
        }
        private Cursor queryChildren(String[] projection) {
            MatrixCursor cursor = cursor(projection);
            row(cursor, "save");
            if (backup.exists()) row(cursor, "backup");
            if (preview.exists()) row(cursor, "preview");
            return cursor;
        }
        @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
            return uri.getPath().endsWith("/children") ? queryChildren(projection)
                : queryDocument(DocumentsContract.getDocumentId(uri), projection);
        }
        @Override public Bundle call(String method, String arg, Bundle extras) {
            assertEquals("android:createDocument", method);
            assertEquals("save.jg0.bak", extras.getString(DocumentsContract.Document.COLUMN_DISPLAY_NAME));
            try { assertTrue(backup.createNewFile()); }
            catch (IOException error) { throw new IllegalStateException(error); }
            Bundle result = new Bundle();
            result.putParcelable("uri", Uri.parse(aliasBackup ? "content://write-saves/document/save"
                : "content://write-saves/tree/folder/document/backup"));
            return result;
        }
        @Override public String getType(Uri uri) { return "application/octet-stream"; }
        @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException(); }
        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            String id = DocumentsContract.getDocumentId(uri);
            boolean writing = mode.contains("w");
            if (writing && ((id.equals("backup") && failBackup) || (id.equals("save") && failSave))) {
                throw new FileNotFoundException("Simulated provider write failure.");
            }
            if (writing && id.equals("backup") && changeDuringBackup) modifiedAt++;
            if (writing && id.equals("save")) { modifiedAt++; saveWrites++; }
            if (!writing && id.equals("backup") && corruptBackup) {
                try { Files.write(backup.toPath(), new byte[] {1}); }
                catch (IOException error) { throw new FileNotFoundException(error.getMessage()); }
            }
            return ParcelFileDescriptor.open(file(id), ParcelFileDescriptor.parseMode(mode));
        }
        private File file(String id) {
            return id.equals("backup") ? backup : id.equals("preview") ? preview : save;
        }
    }
}
