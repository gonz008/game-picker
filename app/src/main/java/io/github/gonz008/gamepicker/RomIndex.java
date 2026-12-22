package io.github.gonz008.gamepicker;

import android.content.Context;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;

import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * The ROM files on the device. Looks in the usual ROM folders on every storage
 * (internal and SD card): Rom Saves, ROMs, Games, Emulation… and any top-level folder that
 * holds two or more system folders. Each system folder (snes, gba, neogeomvs…) tells the
 * system; files sit directly in it or one folder deeper (multi-disc games).
 */
final class RomIndex {
    private static final String[] ROOT_NAMES = {
            "Rom Saves", "ROMs", "Roms", "roms", "ROM", "Games", "games", "Emulation", "emulation",
            "Emulation/roms", "ES-DE/ROMs", "RetroGames", "Retro"};
    private static final long MAX_AGE_MS = 10 * 60 * 1000;

    private static List<LaunchLogic.Rom> roms = new ArrayList<>();
    private static List<String> roots = new ArrayList<>();
    private static long builtAt;

    private RomIndex() {}

    static synchronized List<LaunchLogic.Rom> roms(Context c, boolean fresh) {
        if (fresh || System.currentTimeMillis() - builtAt > MAX_AGE_MS) build(c);
        return roms;
    }

    static synchronized List<String> roots(Context c) {
        if (builtAt == 0) build(c);
        return roots;
    }

    private static List<File> storages(Context c) {
        List<File> out = new ArrayList<>();
        StorageManager sm = c.getSystemService(StorageManager.class);
        if (sm != null) for (StorageVolume v : sm.getStorageVolumes()) {
            File d = v.getDirectory();
            if (d != null && d.canRead()) out.add(d);
        }
        if (out.isEmpty()) out.add(new File("/storage/emulated/0"));
        return out;
    }

    private static void build(Context c) {
        Set<File> found = new LinkedHashSet<>();
        for (File s : storages(c)) {
            for (String n : ROOT_NAMES) {
                File f = new File(s, n);
                if (f.isDirectory()) found.add(f);
            }
            File[] top = s.listFiles();
            if (top != null) for (File t : top) {
                if (!t.isDirectory() || t.getName().startsWith(".") || t.getName().equals("Android")) continue;
                if (systemChildren(t) >= 2) found.add(t);
            }
        }
        List<LaunchLogic.Rom> list = new ArrayList<>();
        List<String> rootPaths = new ArrayList<>();
        for (File root : found) {
            rootPaths.add(root.getPath());
            File[] systems = root.listFiles();
            if (systems == null) continue;
            for (File sysDir : systems) {
                if (!sysDir.isDirectory() || sysDir.getName().startsWith(".")) continue;
                String[] ids = LaunchLogic.platformsFor(sysDir.getName());
                if (ids.length == 0) continue;
                addFiles(list, sysDir, ids[0], 1);
            }
        }
        roms = list;
        roots = rootPaths;
        builtAt = System.currentTimeMillis();
    }

    private static void addFiles(List<LaunchLogic.Rom> out, File dir, String platform, int depthLeft) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            String n = f.getName();
            if (n.startsWith(".")) continue;
            if (f.isDirectory()) {
                if (depthLeft > 0 && !n.equalsIgnoreCase("media") && !n.equalsIgnoreCase("images")) {
                    addFiles(out, f, platform, depthLeft - 1);
                }
            } else if (isRomName(n, platform)) {
                out.add(new LaunchLogic.Rom(f.getPath(), n, platform));
            }
        }
    }

    private static final Set<String> DISC_SYSTEMS = new java.util.HashSet<>(java.util.Arrays.asList(
            "psx", "saturn", "segacd", "dreamcast", "tg-cd", "neogeocd", "psp"));

    /** Skips the files that sit next to ROMs but aren't games. */
    private static boolean isRomName(String n, String platform) {
        String l = n.toLowerCase();
        if (l.endsWith(".bin") && DISC_SYSTEMS.contains(platform)) return false; // a track of a .cue
        return !(l.endsWith(".png") && !l.endsWith(".p8.png")) && !l.endsWith(".jpg") && !l.endsWith(".xml")
                && !l.endsWith(".txt") && !l.endsWith(".srm") && !l.endsWith(".sav") && !l.endsWith(".nfo")
                && !l.endsWith(".db") && !l.contains(".state");
    }

    private static int systemChildren(File dir) {
        File[] kids = dir.listFiles();
        if (kids == null) return 0;
        int n = 0;
        for (File k : kids) if (k.isDirectory() && LaunchLogic.platformsFor(k.getName()).length > 0) n++;
        return n;
    }
}
