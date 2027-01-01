package com.kalyani.production;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** Lets one other app (WhatsApp, a PDF reader, the camera) use one file of this app, only when the person sends it there. */
public class Files extends ContentProvider {
    private static final long KEEP = 24 * 60 * 60 * 1000L;

    private static File folder(Context c) {
        File f = new File(c.getCacheDir(), "files");
        f.mkdirs();
        return f;
    }

    /** A file in its own folder, so that the other app sees the real name. Files older than a day go away. */
    static File fresh(Context c, String name) {
        File[] old = folder(c).listFiles();
        if (old != null) for (File dir : old) {
            File[] inside = dir.listFiles();
            if (dir.lastModified() > System.currentTimeMillis() - KEEP) continue;
            if (inside != null) for (File f : inside) f.delete();
            dir.delete();
        }
        File dir = new File(folder(c), Long.toString(System.nanoTime()));
        dir.mkdirs();
        String clean = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        return new File(dir, clean.isEmpty() || clean.startsWith(".") ? "file" + clean : clean);
    }

    static File write(Context c, String name, byte[] data) throws IOException {
        File f = fresh(c, name);
        try (FileOutputStream out = new FileOutputStream(f)) { out.write(data); }
        return f;
    }

    static Uri uri(File f) {
        return new Uri.Builder().scheme("content").authority("com.kalyani.production.files").appendPath(f.getParentFile().getName()).appendPath(f.getName()).build();
    }

    static String type(String name) {
        int dot = name.lastIndexOf('.');
        String type = dot < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase());
        return type == null ? "application/octet-stream" : type;
    }

    private File file(Uri uri) throws FileNotFoundException {
        try {
            File f = new File(folder(getContext()), uri.getPath()).getCanonicalFile();
            if (f.getPath().startsWith(folder(getContext()).getCanonicalPath() + File.separator)) return f;
        } catch (IOException e) { /* the same answer as for a wrong path */ }
        throw new FileNotFoundException();
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return type(uri.getLastPathSegment()); }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }
    @Override public Cursor query(Uri uri, String[] want, String where, String[] args, String sort) {
        String[] columns = want != null ? want : new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor answer = new MatrixCursor(columns);
        Object[] row = new Object[columns.length];
        try {
            File f = file(uri);
            for (int i = 0; i < row.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(columns[i]) ? f.getName() : OpenableColumns.SIZE.equals(columns[i]) ? f.length() : null;
        } catch (FileNotFoundException e) { return answer; }
        answer.addRow(row);
        return answer;
    }
    @Override public Uri insert(Uri uri, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String w, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String w, String[] a) { throw new UnsupportedOperationException(); }
}
