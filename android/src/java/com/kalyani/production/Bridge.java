package com.kalyani.production;

import android.util.Base64;
import android.webkit.JavascriptInterface;

/** What assets/bridge.js may ask for. Every call is checked: only a page of our own server gets an answer. */
final class Bridge {
    private final Main main;
    Bridge(Main main) { this.main = main; }

    @JavascriptInterface public void save(final String name, final String type, final String base64) {
        run(new Runnable() { @Override public void run() { main.save(name, type, Base64.decode(base64, Base64.DEFAULT)); } });
    }
    @JavascriptInterface public void share(final String name, final String type, final String base64, final String text) {
        run(new Runnable() { @Override public void run() { main.share(name, type, Base64.decode(base64, Base64.DEFAULT), text); } });
    }
    @JavascriptInterface public void print(final String html, final String title, final boolean sideways) {
        run(new Runnable() { @Override public void run() { main.print(html, title, sideways); } });
    }
    @JavascriptInterface public void open(final String url) {
        run(new Runnable() { @Override public void run() { main.openOutside(url); } });
    }
    @JavascriptInterface public void copy(final String text) {
        run(new Runnable() { @Override public void run() { main.copy(text); } });
    }
    @JavascriptInterface public void say(final String text) {
        run(new Runnable() { @Override public void run() { main.say(text); } });
    }

    private void run(final Runnable what) {
        main.runOnUiThread(new Runnable() { @Override public void run() { if (main.onOurPage()) what.run(); } });
    }
}
