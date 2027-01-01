package com.kalyani.production;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;

/** Small requests of the app itself. The screens make their own. */
final class Net {
    /** ngrok shows a warning page to browsers only. A name of our own, and this header, say that this is an app. */
    static final String SKIP = "ngrok-skip-browser-warning";
    static final String AGENT = "KalyaniApp/" + App.VERSION + " (Android)";

    static byte[] get(String url, int limit) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", AGENT);
        c.setRequestProperty(SKIP, "1");
        try {
            if (c.getResponseCode() != 200) throw new IOException("The answer was " + c.getResponseCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[16384];
            try (InputStream in = c.getInputStream()) {
                for (int n; (n = in.read(part)) > 0; ) {
                    out.write(part, 0, n);
                    if (out.size() > limit) throw new IOException("The answer is too big");
                }
            }
            return out.toByteArray();
        } finally { c.disconnect(); }
    }

    static String sha256(byte[] data) {
        try {
            StringBuilder s = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(data)) s.append(String.format("%02x", b));
            return s.toString();
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
}
