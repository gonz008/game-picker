package io.github.gonz008.gamepicker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Environment;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * "Launch immediately": finds the game's ROM, picks the emulator Cocoon would use (or the one
 * chosen in Settings), and starts it with Cocoon's own launch command from its catalogue.
 *
 * Like Cocoon's "close and launch": if the emulator is still running another game it asks
 * first, then closes it (with root). If it's running the same game, it just brings it back.
 * Cocoon doesn't see these launches, so its playtime and back-to-game don't include them.
 */
final class GameLauncher {
    private static final String PREFS = "launch";

    private GameLauncher() {}

    static boolean hasFilesAccess() {
        return Environment.isExternalStorageManager();
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean installed(Context c, String pkg) {
        try {
            c.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private static String appLabel(Context c, String pkg) {
        try {
            PackageManager pm = c.getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (Exception e) {
            return pkg;
        }
    }

    /** What would happen for this game: which file and which emulator, or why not. */
    static JSONObject describe(Context c, String name, String system) {
        JSONObject out = new JSONObject();
        try {
            Plan p = plan(c, name, system, false);
            out.put("status", p.status);
            if (p.message != null) out.put("message", p.message);
            if (p.rom != null) out.put("rom", p.rom.fileName);
            if (p.player != null) out.put("player", p.player.name);
        } catch (Exception e) {
            put(out, "status", "error");
            put(out, "message", e.getMessage());
        }
        return out;
    }

    /** Launches the game. force = the user already agreed to close a running game. */
    static JSONObject launch(Activity a, String name, String system, boolean force) {
        JSONObject out = new JSONObject();
        try {
            Plan p = plan(a, name, system, true);
            if (!"ready".equals(p.status)) {
                out.put("status", p.status);
                if (p.message != null) out.put("message", p.message);
                return out;
            }
            String pkg = p.command.pkg;
            Boolean running = Root.isRunning(pkg);
            SharedPreferences sp = prefs(a);
            boolean sameGame = p.rom.path.equals(sp.getString("lastPath", "")) && pkg.equals(sp.getString("lastPkg", ""));

            if (Boolean.TRUE.equals(running) && sameGame) {
                // Same game still running: bring it back as it was, like Cocoon's back-to-game.
                Intent i = buildIntent(p.command, false);
                start(a, i);
                out.put("status", "resumed");
                out.put("player", p.player.name);
                return out;
            }
            if (Boolean.TRUE.equals(running)) {
                if (!force) {
                    out.put("status", "confirmSwitch");
                    out.put("app", appLabel(a, pkg));
                    return out;
                }
                Root.forceStop(pkg);
            }
            start(a, buildIntent(p.command, true));
            sp.edit().putString("lastPath", p.rom.path).putString("lastPkg", pkg).apply();
            out.put("status", "launched");
            out.put("rom", p.rom.fileName);
            out.put("player", p.player.name);
        } catch (Exception e) {
            put(out, "status", "error");
            put(out, "message", e.getMessage());
        }
        return out;
    }

    private static final class Plan {
        String status = "ready", message;
        LaunchLogic.Rom rom;
        LaunchLogic.Player player;
        LaunchLogic.Command command;
    }

    private static Plan plan(Context c, String name, String system, boolean freshScan) throws Exception {
        Plan p = new Plan();
        if (!hasFilesAccess()) {
            p.status = "needsAccess";
            return p;
        }
        List<LaunchLogic.Rom> roms = RomIndex.roms(c, false);
        p.rom = LaunchLogic.findRom(name, system, roms);
        if (p.rom == null && freshScan) p.rom = LaunchLogic.findRom(name, system, RomIndex.roms(c, true));
        if (p.rom == null) {
            p.status = "notFound";
            return p;
        }
        String platform = p.rom.platform;
        if (platform == null) {
            String[] ids = LaunchLogic.platformsFor(system);
            platform = ids.length > 0 ? ids[0] : null;
        }
        if (platform == null) {
            p.status = "noEmulator";
            p.message = "Game Picker doesn't know which emulator runs " + system + " games.";
            return p;
        }
        List<LaunchLogic.Player> players = Catalogue.players(c, platform);
        String chosen = prefs(c).getString("player." + platform, null);
        p.player = LaunchLogic.choosePlayer(players, chosen, pkg -> installed(c, pkg), p.rom.fileName);
        if (p.player == null) {
            p.status = "noEmulator";
            p.message = "None of the emulators Cocoon lists for " + Catalogue.platformName(c, platform) + " is installed.";
            return p;
        }
        Map<String, String> values = new HashMap<>();
        values.put("file.path", p.rom.path);
        values.put("file.uri", FileShareProvider.uriFor(p.rom.path).toString());
        values.put("file.name", p.rom.fileName);
        String base = p.rom.fileName.contains(".") ? p.rom.fileName.substring(0, p.rom.fileName.lastIndexOf('.')) : p.rom.fileName;
        values.put("file.basename", base);
        values.put("file.mime", "application/octet-stream");
        p.command = LaunchLogic.Command.parse(p.player.args, values);
        if (!p.command.missing.isEmpty() || p.command.pkg == null) {
            p.status = "noEmulator";
            p.message = p.player.name + " needs details Game Picker doesn't have (" + String.join(", ", p.command.missing) + ").";
        }
        return p;
    }

    /** Turns the parsed command into an Intent. fresh=false drops the "clear" flags (resume). */
    static Intent buildIntent(LaunchLogic.Command cmd, boolean fresh) {
        Intent i = new Intent();
        i.setComponent(new ComponentName(cmd.pkg, cmd.cls));
        if (cmd.action != null) i.setAction(cmd.action);
        Uri data = cmd.data != null ? Uri.parse(cmd.data) : null;
        if (data != null && cmd.type != null) i.setDataAndType(data, cmd.type);
        else if (data != null) i.setData(data);
        else if (cmd.type != null) i.setType(cmd.type);
        for (String cat : cmd.categories) i.addCategory(cat);
        for (LaunchLogic.Extra e : cmd.extras) {
            String v = e.values.isEmpty() ? "" : e.values.get(0);
            switch (e.type) {
                case "z": i.putExtra(e.key, Boolean.parseBoolean(v)); break;
                case "i": i.putExtra(e.key, Integer.parseInt(v.trim())); break;
                case "l": i.putExtra(e.key, Long.parseLong(v.trim())); break;
                case "u": i.putExtra(e.key, Uri.parse(v)); break;
                case "sa": i.putExtra(e.key, e.values.toArray(new String[0])); break;
                default: i.putExtra(e.key, v);
            }
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (fresh) for (String f : cmd.flags) {
            switch (f) {
                case "activity-clear-task": i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK); break;
                case "activity-clear-top": i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP); break;
                case "activity-single-top": i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP); break;
                case "activity-no-history": i.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY); break;
                case "activity-reorder-to-front": i.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT); break;
                case "activity-multiple-task": i.addFlags(Intent.FLAG_ACTIVITY_MULTIPLE_TASK); break;
                case "activity-exclude-from-recents": i.addFlags(Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS); break;
                default: break;
            }
        }
        if (cmd.usesUri) {
            // A read grant only travels with the data or ClipData, not with a string extra.
            String uri = cmd.data;
            for (LaunchLogic.Extra e : cmd.extras) {
                if (!e.values.isEmpty() && e.values.get(0).startsWith("content://" + FileShareProvider.AUTHORITY)) uri = e.values.get(0);
            }
            if (uri != null) i.setClipData(ClipData.newRawUri("game", Uri.parse(uri)));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        return i;
    }

    private static void start(Activity a, Intent i) throws Exception {
        try {
            a.startActivity(i);
        } catch (ActivityNotFoundException e) {
            throw new Exception("Couldn't open " + i.getComponent().getPackageName() + ". Is it installed and up to date?");
        } catch (SecurityException e) {
            throw new Exception("Android blocked the launch: " + e.getMessage());
        }
    }

    // ---------- emulator choice per system (Settings) ----------

    /** {platform, platformName, chosen, default, players:[{id,name}]} for a system, or null if unknown. */
    static JSONObject playersFor(Context c, String system) throws Exception {
        String[] ids = LaunchLogic.platformsFor(system);
        if (ids.length == 0) return null;
        String platform = ids[0];
        List<LaunchLogic.Player> all = Catalogue.players(c, platform);
        List<LaunchLogic.Player> inst = LaunchLogic.installedPlayers(all, pkg -> installed(c, pkg));
        LaunchLogic.Player def = LaunchLogic.choosePlayer(all, null, pkg -> installed(c, pkg), null);
        JSONObject o = new JSONObject();
        o.put("platform", platform);
        o.put("platformName", Catalogue.platformName(c, platform));
        o.put("chosen", prefs(c).getString("player." + platform, ""));
        o.put("default", def == null ? "" : def.id);
        JSONArray arr = new JSONArray();
        for (LaunchLogic.Player p : inst) arr.put(new JSONObject().put("id", p.id).put("name", p.name));
        o.put("players", arr);
        return o;
    }

    static void setPlayer(Context c, String platform, String id) {
        SharedPreferences.Editor e = prefs(c).edit();
        if (id == null || id.isEmpty()) e.remove("player." + platform);
        else e.putString("player." + platform, id);
        e.apply();
    }

    private static void put(JSONObject o, String k, String v) {
        try {
            o.put(k, v == null ? "" : v);
        } catch (Exception ignored) {
        }
    }

    /** Asks root about the emulator's process, and closes it for "close and launch". */
    static final class Root {
        /** TRUE/FALSE when root answered, null when it didn't (then we can't tell). */
        static Boolean isRunning(String pkg) {
            String out = run("pidof " + pkg + " >/dev/null && echo RUNNING || echo STOPPED");
            if (out == null) return null;
            if (out.contains("RUNNING")) return true;
            if (out.contains("STOPPED")) return false;
            return null;
        }

        static void forceStop(String pkg) {
            run("am force-stop " + pkg);
            try {
                Thread.sleep(300); // let Android finish tearing the task down
            } catch (InterruptedException ignored) {
            }
        }

        private static String run(String cmd) {
            Process p = null;
            try {
                p = new ProcessBuilder("su", "-c", cmd).redirectErrorStream(true).start();
                p.getOutputStream().close();
                if (!p.waitFor(12, TimeUnit.SECONDS)) { // long enough to answer Magisk's first prompt
                    p.destroy();
                    return null;
                }
                if (p.exitValue() != 0 && !cmd.startsWith("pidof")) return null;
                byte[] buf = new byte[256];
                InputStream in = p.getInputStream();
                int n = in.read(buf);
                return n > 0 ? new String(buf, 0, n) : "";
            } catch (Exception e) {
                return null;
            } finally {
                if (p != null) p.destroy();
            }
        }
    }
}
