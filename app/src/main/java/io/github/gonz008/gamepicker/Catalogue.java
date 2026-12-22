package io.github.gonz008.gamepicker;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Cocoon's emulator catalogue (Daijishō format): every platform and the exact launch command
 * of each emulator. Downloaded from Cocoon's public repo the same way Cocoon gets it, kept on
 * the device, and refreshed once a week. Nothing from it is bundled in the app.
 */
final class Catalogue {
    private static final String[] URLS = {
            "https://raw.githubusercontent.com/inssekt/CocoonFE/catalogue/android.json",
            "https://raw.githubusercontent.com/KansoMirai/CocoonFE/catalogue/android.json",
    };
    private static final long MAX_AGE_MS = 7L * 24 * 60 * 60 * 1000;

    private static Map<String, List<LaunchLogic.Player>> players;
    private static Map<String, String> names;

    private Catalogue() {}

    private static File cacheFile(Context c) {
        return new File(c.getFilesDir(), "cocoon-catalogue.json");
    }

    /** Players for a catalogue platform id, in Cocoon's order. Downloads the catalogue if needed. */
    static synchronized List<LaunchLogic.Player> players(Context c, String platform) throws Exception {
        ensure(c);
        List<LaunchLogic.Player> l = players.get(platform);
        return l == null ? new ArrayList<>() : l;
    }

    static synchronized String platformName(Context c, String platform) {
        try {
            ensure(c);
        } catch (Exception e) {
            return platform;
        }
        String n = names.get(platform);
        return n == null ? platform : n;
    }

    private static void ensure(Context c) throws Exception {
        File f = cacheFile(c);
        boolean stale = !f.exists() || System.currentTimeMillis() - f.lastModified() > MAX_AGE_MS;
        if (stale) {
            try {
                download(f);
                players = null;
            } catch (Exception e) {
                if (!f.exists()) throw new Exception("Couldn't download Cocoon's emulator list. Connect to the internet once and try again.");
            }
        }
        if (players == null) parse(read(f));
    }

    private static void download(File to) throws Exception {
        Exception last = null;
        for (String u : URLS) {
            HttpURLConnection con = null;
            try {
                con = (HttpURLConnection) new URL(u).openConnection();
                con.setConnectTimeout(10000);
                con.setReadTimeout(20000);
                if (con.getResponseCode() != 200) throw new Exception("HTTP " + con.getResponseCode());
                byte[] body = readAll(con.getInputStream());
                new JSONObject(new String(body, StandardCharsets.UTF_8)); // must parse before we keep it
                File tmp = new File(to.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(body);
                }
                if (!tmp.renameTo(to)) throw new Exception("couldn't save");
                return;
            } catch (Exception e) {
                last = e;
            } finally {
                if (con != null) con.disconnect();
            }
        }
        throw last;
    }

    private static String read(File f) throws Exception {
        try (InputStream in = new FileInputStream(f)) {
            return new String(readAll(in), StandardCharsets.UTF_8);
        }
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private static void parse(String json) throws Exception {
        Map<String, List<LaunchLogic.Player>> map = new HashMap<>();
        Map<String, String> nm = new HashMap<>();
        JSONArray platforms = new JSONObject(json).getJSONArray("platforms");
        for (int i = 0; i < platforms.length(); i++) {
            JSONObject p = platforms.getJSONObject(i);
            String id = p.getString("id");
            nm.put(id, p.optString("name", id));
            List<LaunchLogic.Player> list = new ArrayList<>();
            JSONArray pl = p.optJSONArray("players");
            if (pl != null) for (int j = 0; j < pl.length(); j++) {
                JSONObject o = pl.getJSONObject(j);
                String args = o.optString("amStartArguments", "");
                if (args.isEmpty()) continue;
                list.add(new LaunchLogic.Player(o.optString("id"), o.optString("name"), args,
                        o.optString("acceptedFilenameRegex", null)));
            }
            map.put(id, list);
        }
        players = map;
        names = nm;
    }
}
