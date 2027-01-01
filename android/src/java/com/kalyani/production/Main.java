package com.kalyani.production;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.text.InputType;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The whole app: one screen that shows the software from the server (the laptop, or later the cloud).
 * The screens are not in the app. They come from the server at every opening, so they are always the version of the server.
 */
public class Main extends Activity {
    private static final int PICK = 1, CAMERA_FOR_PAGE = 2, CAMERA_FOR_PHOTO = 3;
    private static final long PAGE_GAP = 60 * 1000L, APP_GAP = 6 * 60 * 60 * 1000L;
    private static final Map<String, String> HEADERS = Collections.singletonMap(Net.SKIP, "1");

    private FrameLayout root;
    private WebView web;
    private View cover;             // start, question for the link, or "no connection", above the page
    private String link;            // https://name, without / at the end. Empty until the person gave it
    private boolean failed;         // the page that is loading now did not come
    private String bridge;
    private String shown;           // SHA-256 of the page that is open, to see that the server has a newer one
    private long left, pageLooked, appLooked;
    private boolean asking;
    private ValueCallback<Uri[]> picking;
    private String[] wanted = {};
    private File photo;
    private PermissionRequest camera;
    private WebView paper;          // kept until the print is done

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.dark));
        // Android 15 draws an app behind the clock, the buttons and the keyboard. Keep the page between them, on every size.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                    return WindowInsets.CONSUMED;
                }
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                return in.consumeSystemWindowInsets();
            }
        });
        setContentView(root);
        bridge = asset("bridge.js");
        link = settings().getString("link", "");
        makeWeb();
        if (link.isEmpty()) askLink(""); else load();
        appLooked = SystemClock.elapsedRealtime();
        Update.look(this, false);
    }

    private SharedPreferences settings() { return getSharedPreferences("kalyani", MODE_PRIVATE); }
    private boolean testing() { return (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0; }

    private String asset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[8192];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toString("UTF-8");
        } catch (IOException e) { throw new IllegalStateException(e); }
    }

    // ---------- The page ----------

    private void makeWeb() {
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUserAgentString(Net.AGENT);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true); // a chosen file comes as content://
        s.setMediaPlaybackRequiresUserGesture(false); // the picture of the scanner starts by itself
        s.setBuiltInZoomControls(true); // two fingers make a wide table bigger
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebView.setWebContentsDebuggingEnabled(testing());
        web.addJavascriptInterface(new Bridge(this), "KalyaniApp");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Asks());
        // A file that bridge.js did not see
        web.setDownloadListener(new DownloadListener() {
            @Override public void onDownloadStart(String url, String agent, String disposition, String type, long size) {
                if (url.startsWith("blob:") || url.startsWith("data:")) web.evaluateJavascript("window.kalyaniSave&&kalyaniSave(" + JSONObject.quote(url) + ",'file')", null);
                else openOutside(url);
            }
        });
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
    }

    private void load() {
        failed = false;
        cover(waiting());
        web.loadUrl(link + "/", HEADERS);
        rememberPage();
    }

    private boolean ours(Uri u) {
        Uri mine = Uri.parse(link);
        return !link.isEmpty() && mine.getScheme().equals(u.getScheme()) && mine.getAuthority().equalsIgnoreCase(String.valueOf(u.getAuthority()));
    }
    boolean onOurPage() { return web != null && web.getUrl() != null && ours(Uri.parse(web.getUrl())); }

    private class Pages extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (ours(r.getUrl())) return false;
            if (r.isForMainFrame()) openOutside(r.getUrl().toString());
            return true;
        }
        @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) { if (ours(Uri.parse(url))) v.evaluateJavascript(bridge, null); }
        @Override public void onPageFinished(WebView v, String url) {
            if (failed || !ours(Uri.parse(url))) return;
            v.evaluateJavascript(bridge, null); // does nothing the second time
            if (cover == null) return; // only another page of the software, not a new loading
            v.clearHistory(); // Back never goes to an older loading
            uncover();
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) fail("" + e.getDescription()); }
        @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) fail("The answer was " + e.getStatusCode()); }
        @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { h.cancel(); fail("The link is not safe"); }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // The phone had too little memory. Begin again in place of closing.
            root.removeView(v);
            v.destroy();
            makeWeb();
            if (!link.isEmpty()) load();
            return true;
        }
    }

    private void fail(String why) {
        Log.w("Kalyani", why);
        failed = true;
        cover(box("The software does not answer",
            "1. Is the internet of this phone on?\n2. Is the laptop on, and is Start Kalyani open there?\n3. Is the link on? On the laptop: Manage users > Open for others.",
            button("Try again", true, new View.OnClickListener() { @Override public void onClick(View v) { load(); } }),
            button("Change the link", false, new View.OnClickListener() { @Override public void onClick(View v) { askLink(link); } })));
    }

    // ---------- Newer screens on the server while the app stayed open ----------

    private interface Got { void page(String sha); }
    private void page(final Got got) {
        final String from = link;
        new Thread() {
            @Override public void run() {
                try {
                    final String sha = Net.sha256(Net.get(from + "/", 1024 * 1024));
                    runOnUiThread(new Runnable() { @Override public void run() { if (from.equals(link) && !isDestroyed()) got.page(sha); } });
                } catch (IOException e) { Log.w("Kalyani", "No answer: " + e); }
            }
        }.start();
    }
    private void rememberPage() {
        shown = null;
        pageLooked = SystemClock.elapsedRealtime();
        page(new Got() { @Override public void page(String sha) { shown = sha; } });
    }
    private void lookForNewPage() {
        pageLooked = SystemClock.elapsedRealtime();
        page(new Got() {
            @Override public void page(String sha) {
                if (shown == null) { shown = sha; return; }
                if (sha.equals(shown) || asking || cover != null || isFinishing()) return;
                asking = true;
                new AlertDialog.Builder(Main.this).setTitle("New version of the software").setMessage("Save your work first. Then open the new version.")
                    .setNegativeButton("Later", null)
                    .setPositiveButton("Open now", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { load(); } })
                    .setOnDismissListener(new DialogInterface.OnDismissListener() { @Override public void onDismiss(DialogInterface d) { asking = false; } })
                    .show();
            }
        });
    }

    @Override protected void onPause() {
        super.onPause();
        left = SystemClock.elapsedRealtime(); // not in onStop, which can come many seconds later
        CookieManager.getInstance().flush(); // the login stays when Android closes the app
    }
    @Override protected void onStart() {
        super.onStart();
        Update.back(this);
        long now = SystemClock.elapsedRealtime();
        if (left == 0) return;
        if (!link.isEmpty() && cover == null && now - left > PAGE_GAP && now - pageLooked > PAGE_GAP) lookForNewPage();
        if (now - appLooked > APP_GAP) { appLooked = now; Update.look(this, true); }
    }
    @Override protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
    @Override public void onBackPressed() {
        if (cover == null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    // ---------- The link ----------

    private void askLink(String old) {
        final EditText field = new EditText(this);
        field.setHint("name.ngrok-free.app");
        field.setText(old);
        field.setSingleLine();
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setImeOptions(EditorInfo.IME_ACTION_GO);
        field.setContentDescription("Link of the software");
        final TextView problem = text("", 15, 0xffb3261e);
        problem.setVisibility(View.GONE);
        final Button[] open = new Button[1];
        open[0] = button("Open", true, new View.OnClickListener() {
            @Override public void onClick(View v) {
                final String typed = clean(field.getText().toString());
                problem.setVisibility(View.GONE);
                if (typed == null) { problem.setText("This is not the link. It looks like https://name.ngrok-free.app"); problem.setVisibility(View.VISIBLE); return; }
                open[0].setEnabled(false);
                open[0].setText("Checking…");
                check(typed, new Runnable() {
                    @Override public void run() {
                        InputMethodManager keys = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                        keys.hideSoftInputFromWindow(field.getWindowToken(), 0);
                        link = typed;
                        settings().edit().putString("link", link).apply();
                        load();
                    }
                }, new Runnable() {
                    @Override public void run() {
                        open[0].setEnabled(true);
                        open[0].setText("Open");
                        problem.setText("The software does not answer at this link. Is the laptop on, with Start Kalyani open and the link turned on?");
                        problem.setVisibility(View.VISIBLE);
                    }
                });
            }
        });
        Button paste = button("Paste", false, new View.OnClickListener() {
            @Override public void onClick(View v) {
                ClipboardManager c = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                ClipData d = c.getPrimaryClip();
                if (d == null || d.getItemCount() == 0) { say("Copy the link first."); return; }
                field.setText(String.valueOf(d.getItemAt(0).coerceToText(Main.this)).trim());
                field.setSelection(field.length());
            }
        });
        cover(box("Link of the software", "You need it only the first time.\n\nThe admin finds it on the laptop: Manage users > Open for others > Copy link, and sends it to you on WhatsApp. Copy it and press Paste.", field, problem, paste, open[0]));
    }

    /** https://host of a link, also when it stands inside a message. null: there is none. */
    private String clean(String typed) {
        for (String word : typed.trim().split("\\s+")) {
            String s = word.contains("://") ? word : "https://" + word;
            Uri u = Uri.parse(s);
            String host = u.getHost();
            if (host == null) continue;
            if (testing() && "http".equals(u.getScheme()) && host.equals("localhost")) return "http://" + u.getAuthority();
            if ("https".equals(u.getScheme()) && host.toLowerCase().matches("[a-z0-9-]+(\\.[a-z0-9-]+)+") && u.getUserInfo() == null) return "https://" + host.toLowerCase() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        }
        return null;
    }

    private void check(final String link, final Runnable good, final Runnable bad) {
        new Thread() {
            @Override public void run() {
                boolean ok = false;
                try { ok = new JSONObject(new String(Net.get(link + "/health", 10000), "UTF-8")).optBoolean("ok"); } catch (IOException | JSONException e) { Log.w("Kalyani", "Link: " + e); }
                runOnUiThread(ok ? good : bad);
            }
        }.start();
    }

    // ---------- What lies above the page ----------

    private int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private void cover(View v) {
        uncover();
        cover = v;
        root.addView(v, new FrameLayout.LayoutParams(-1, -1));
    }
    private void uncover() {
        if (cover != null) root.removeView(cover);
        cover = null;
    }
    private ImageView logo() {
        ImageView i = new ImageView(this);
        i.setImageResource(R.drawable.logo);
        i.setAdjustViewBounds(true);
        i.setMaxWidth(dp(190));
        i.setContentDescription("Kalyani");
        return i;
    }
    private View waiting() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(getColor(R.color.dark));
        l.setClickable(true);
        l.addView(logo(), new LinearLayout.LayoutParams(-2, -2));
        ProgressBar p = new ProgressBar(this);
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(dp(28), dp(28));
        at.topMargin = dp(28);
        l.addView(p, at);
        return l;
    }
    private TextView text(String s, int size, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.2f);
        return t;
    }
    private Button button(String name, boolean main, View.OnClickListener press) {
        Button b = new Button(this, null, android.R.attr.borderlessButtonStyle);
        b.setText(name);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTextColor(main ? Color.WHITE : getColor(R.color.pink));
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(6));
        if (main) g.setColor(getColor(R.color.pink)); else g.setStroke(dp(1), 0xffb9b3bd);
        b.setBackground(g);
        b.setMinHeight(dp(48));
        b.setOnClickListener(press);
        return b;
    }
    /** Logo, a title and what follows. It scrolls, so it fits a small phone, a sideways phone and big letters too. */
    private View box(String title, String about, View... more) {
        LinearLayout in = new LinearLayout(this);
        in.setOrientation(LinearLayout.VERTICAL);
        in.setPadding(dp(24), dp(32), dp(24), dp(32));
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-2, -2);
        at.gravity = Gravity.CENTER_HORIZONTAL;
        at.bottomMargin = dp(28);
        in.addView(logo(), at);
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(20), dp(20), dp(20), dp(20));
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(10));
        g.setColor(Color.WHITE);
        card.setBackground(g);
        TextView head = text(title, 21, 0xff171418);
        head.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        card.addView(head);
        List<View> all = new ArrayList<>();
        all.add(text(about, 15, 0xff4d4752));
        Collections.addAll(all, more);
        for (View v : all) {
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
            p.topMargin = dp(12);
            card.addView(v, p);
        }
        in.addView(card, new LinearLayout.LayoutParams(-1, -2));
        // On a tablet not wider than a hand can read
        FrameLayout middle = new FrameLayout(this);
        FrameLayout.LayoutParams mid = new FrameLayout.LayoutParams(getResources().getConfiguration().screenWidthDp > 480 ? dp(480) : -1, -2, Gravity.CENTER_HORIZONTAL);
        middle.addView(in, mid);
        ScrollView s = new ScrollView(this);
        s.setFillViewport(true);
        s.setClickable(true);
        s.setBackgroundColor(getColor(R.color.dark));
        s.addView(middle);
        return s;
    }

    // ---------- Files, camera ----------

    private class Asks extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> answer, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = answer;
            Set<String> types = new LinkedHashSet<>();
            for (String a : p.getAcceptTypes()) for (String one : a.split(",")) {
                one = one.trim();
                if (one.startsWith(".")) one = Files.type("x" + one);
                if (one.contains("/")) types.add(one);
            }
            wanted = types.toArray(new String[0]);
            boolean pictures = false;
            for (String t : wanted) pictures |= t.startsWith("image/");
            if (pictures && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA_FOR_PHOTO);
            else pick(pictures);
            return true;
        }
        @Override public void onPermissionRequest(final PermissionRequest r) {
            boolean video = false;
            for (String what : r.getResources()) video |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(what);
            if (!video || !ours(r.getOrigin())) { r.deny(); return; }
            camera = r;
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) giveCamera(true);
            else requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA_FOR_PAGE);
        }
        @Override public void onPermissionRequestCanceled(PermissionRequest r) { camera = null; }
    }

    private void giveCamera(boolean yes) {
        if (camera == null) return;
        if (yes) camera.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else camera.deny();
        camera = null;
    }

    private void pick(boolean withCamera) {
        Intent files = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(wanted.length == 1 ? wanted[0] : "*/*");
        if (wanted.length > 1) files.putExtra(Intent.EXTRA_MIME_TYPES, wanted);
        Intent choose = Intent.createChooser(files, "Choose a file");
        photo = null;
        if (withCamera) {
            photo = Files.fresh(this, "Photo " + new java.text.SimpleDateFormat("yyyy-MM-dd HH-mm-ss", java.util.Locale.US).format(new java.util.Date()) + ".jpg");
            Uri to = Files.uri(photo);
            Intent take = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, to).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            take.setClipData(ClipData.newRawUri("", to));
            choose.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] {take});
        }
        try { startActivityForResult(choose, PICK); } catch (ActivityNotFoundException e) { picked(null); }
    }
    private void picked(Uri file) {
        if (picking != null) picking.onReceiveValue(file == null ? null : new Uri[] {file});
        picking = null;
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] answers) {
        boolean yes = answers.length > 0 && answers[0] == PackageManager.PERMISSION_GRANTED;
        if (code == CAMERA_FOR_PAGE) giveCamera(yes);
        if (code == CAMERA_FOR_PHOTO && picking != null) pick(yes);
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK) return;
        Uri file = data == null ? null : data.getData();
        if (file == null && photo != null && photo.length() > 0) file = Files.uri(photo);
        picked(result == RESULT_OK ? file : null);
    }

    /** Into the folder Downloads, and then the person chooses what to do with it. */
    void save(String name, String type, byte[] data) {
        final String mime = type == null || type.isEmpty() || type.equals("application/octet-stream") ? Files.type(name) : type.split(";")[0];
        final File file;
        boolean kept = false;
        try {
            file = Files.write(this, name, data);
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, file.getName());
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Kalyani");
                Uri to = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (to != null) try (OutputStream out = getContentResolver().openOutputStream(to)) { out.write(data); kept = true; }
            }
        } catch (IOException | RuntimeException e) { Log.w("Kalyani", e); say("The file could not be saved. Is the phone full?"); return; }
        new AlertDialog.Builder(this).setTitle(file.getName())
            .setMessage(kept ? "Saved in Downloads, in the folder Kalyani." : "Press Share to send or keep this file.")
            .setNeutralButton("Close", null)
            .setNegativeButton("Share", new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { send(file, mime, ""); } })
            .setPositiveButton("Open", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int w) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(Files.uri(file), mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); }
                    catch (ActivityNotFoundException e) { say("No app on this phone opens this file."); }
                }
            }).show();
    }

    void share(String name, String type, byte[] data, String text) {
        try { send(name.isEmpty() ? null : Files.write(this, name, data), type, text); } catch (IOException e) { say("The file could not be shared. Is the phone full?"); }
    }
    private void send(File file, String type, String text) {
        Intent i = new Intent(Intent.ACTION_SEND).setType(file == null ? "text/plain" : type);
        if (!text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
        if (file != null) {
            i.putExtra(Intent.EXTRA_STREAM, Files.uri(file)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", Files.uri(file)));
        }
        startActivity(Intent.createChooser(i, null));
    }

    void print(String html, final String title, boolean sideways) {
        final PrintAttributes how = new PrintAttributes.Builder().setMediaSize(sideways ? PrintAttributes.MediaSize.ISO_A4.asLandscape() : PrintAttributes.MediaSize.ISO_A4).build();
        if (paper != null) { root.removeView(paper); paper.destroy(); }
        paper = new WebView(this); // runs no script
        paper.getSettings().setUserAgentString(Net.AGENT);
        paper.getSettings().setAllowFileAccess(false);
        paper.setVisibility(View.INVISIBLE);
        root.addView(paper, 0, new FrameLayout.LayoutParams(-1, -1));
        paper.setWebViewClient(new WebViewClient() {
            private boolean done;
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { root.removeView(v); v.destroy(); paper = null; return true; }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onPageFinished(final WebView v, String url) {
                if (done) return;
                done = true;
                v.postDelayed(new Runnable() { // the letters and the logo are there then
                    @Override public void run() { if (v == paper && !isDestroyed()) ((PrintManager) getSystemService(PRINT_SERVICE)).print(title, v.createPrintDocumentAdapter(title), how); }
                }, 400);
            }
        });
        paper.loadDataWithBaseURL(link + "/", html, "text/html", "UTF-8", null);
    }

    void openOutside(String url) {
        Uri u = Uri.parse(url);
        String how = String.valueOf(u.getScheme());
        if (!how.matches("https?|mailto|tel|whatsapp")) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (ActivityNotFoundException e) { say("No app on this phone opens this."); }
    }
    void copy(String text) { ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Kalyani", text)); }
    void say(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }
}
