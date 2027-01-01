package com.kalyani.production;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.provider.Settings;
import android.util.Log;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Updates the app itself (not the screens: those always come new from the server).
 *
 * android/download/newest.json on the live page tells the newest number and the SHA-256 of Kalyani.apk. Android takes
 * the file only when it is signed with the same key as the app on the phone. The first update asks the person once; from
 * Android 12 on, later ones need no press.
 */
final class Update {
    private static final int BIG = 30 * 1024 * 1024;

    /** At the start nothing is typed yet, so the update begins at once. Later (`ask`) the person chooses. */
    static void look(final Activity a, final boolean ask) {
        if (App.UPDATES.isEmpty()) return;
        new Thread() {
            @Override public void run() {
                try {
                    JSONObject newest = new JSONObject(new String(Net.get(App.UPDATES + "newest.json?t=" + System.currentTimeMillis(), 10000), "UTF-8"));
                    final int version = newest.getInt("version");
                    if (version <= App.VERSION) return;
                    final byte[] apk = Net.get(App.UPDATES + "Kalyani.apk?v=" + version, BIG);
                    if (!Net.sha256(apk).equals(newest.getString("sha256"))) throw new IOException("The file did not come complete");
                    a.runOnUiThread(new Runnable() { @Override public void run() { ready(a, apk, ask); } });
                } catch (IOException | JSONException e) { Log.w("Kalyani", "No update: " + e); } // the next opening tries again
            }
        }.start();
    }

    private static void ready(final Activity a, final byte[] apk, boolean ask) {
        if (a.isFinishing() || a.isDestroyed()) return;
        final boolean may = a.getPackageManager().canRequestPackageInstalls();
        if (may && !ask) { install(a, apk); return; }
        new AlertDialog.Builder(a).setTitle("New version of the app")
            .setMessage(may ? "Save your work first. The app closes for a moment. Then open it again."
                : "Android asks one time for your permission. Press Allow, turn on \"Allow from this source\" and come back. Then the app updates itself.")
            .setNegativeButton("Later", null)
            .setPositiveButton(may ? "Update" : "Allow", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int which) {
                    if (may) install(a, apk);
                    else {
                        waiting = apk;
                        a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
                    }
                }
            }).show();
    }

    private static byte[] waiting;
    /** Back from the permission page. */
    static void back(Activity a) {
        byte[] apk = waiting;
        waiting = null;
        if (apk != null && a.getPackageManager().canRequestPackageInstalls()) install(a, apk);
    }

    private static void install(final Activity a, final byte[] apk) {
        Toast.makeText(a, "The app is updating. Open it again when it closes.", Toast.LENGTH_LONG).show();
        new Thread() {
            @Override public void run() {
                try {
                    PackageInstaller installer = a.getPackageManager().getPackageInstaller();
                    for (PackageInstaller.SessionInfo old : installer.getMySessions()) installer.abandonSession(old.getSessionId());
                    PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                    p.setAppPackageName(a.getPackageName());
                    if (android.os.Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                    int id = installer.createSession(p);
                    try (PackageInstaller.Session s = installer.openSession(id)) {
                        try (OutputStream out = s.openWrite("Kalyani.apk", 0, apk.length)) {
                            out.write(apk);
                            s.fsync(out);
                        }
                        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (android.os.Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                        s.commit(PendingIntent.getBroadcast(a, id, new Intent(a, Answer.class), flags).getIntentSender());
                    }
                } catch (IOException | RuntimeException e) { Log.w("Kalyani", "The update did not start", e); }
            }
        }.start();
    }

    /** Android's answer: it needs a press of the person, or it did not work. After a good update this app is closed already. */
    public static class Answer extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent said) {
            int status = said.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent question = said.getParcelableExtra(Intent.EXTRA_INTENT);
                if (question != null) c.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                Log.w("Kalyani", "Update: " + status + " " + said.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
                if (status != PackageInstaller.STATUS_FAILURE_ABORTED) Toast.makeText(c, "The app could not update itself. It tries again at the next opening.", Toast.LENGTH_LONG).show();
            }
        }
    }
}
