package io.github.gonz008.gamepicker;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Plain-Java checks for LaunchLogic. Run: javac … && java io.github.gonz008.gamepicker.LaunchLogicTest */
public final class LaunchLogicTest {
    private static int passed, failed;

    private static void check(String name, boolean ok, Object detail) {
        if (ok) {
            passed++;
            System.out.println("ok   " + name);
        } else {
            failed++;
            System.out.println("FAIL " + name + " → " + detail);
        }
    }

    private static LaunchLogic.Rom rom(String folderSystem, String file) {
        return new LaunchLogic.Rom("/storage/emulated/0/Rom Saves/" + folderSystem + "/" + file, file,
                LaunchLogic.platformsFor(folderSystem).length > 0 ? LaunchLogic.platformsFor(folderSystem)[0] : null);
    }

    public static void main(String[] a) {
        // systems
        check("library names map to catalogue ids",
                LaunchLogic.platformsFor("Genesis / Mega Drive")[0].equals("genesis")
                        && LaunchLogic.platformsFor("PC Engine / TG-16")[0].equals("tg16")
                        && LaunchLogic.platformsFor("Game Boy Color")[0].equals("gbc")
                        && LaunchLogic.platformsFor("PS1")[0].equals("psx")
                        && LaunchLogic.platformsFor("Neo Geo Pocket")[0].equals("ngpc"), "");
        check("folder names map too", LaunchLogic.platformsFor("neogeomvs")[0].equals("neogeo")
                && LaunchLogic.platformsFor("megadrive")[0].equals("genesis"), "");
        check("unknown system → empty", LaunchLogic.platformsFor("Toaster").length == 0, "");

        // title keys
        check("region and tags ignored", LaunchLogic.titleKey("Super Metroid (Japan, USA) (En,Ja).sfc")
                .equals(LaunchLogic.titleKey("Super Metroid")), LaunchLogic.titleKey("Super Metroid (Japan, USA) (En,Ja).sfc"));
        check("trailing article", LaunchLogic.titleKey("Legend of Zelda, The - A Link to the Past (USA).sfc")
                .equals(LaunchLogic.titleKey("The Legend of Zelda: A Link to the Past")), "");
        check("ampersand and accents", LaunchLogic.titleKey("Pokémon Black & White")
                .equals(LaunchLogic.titleKey("Pokemon Black and White")), "");
        check("p8.png carts", LaunchLogic.titleKey("celeste classic.p8.png").equals(LaunchLogic.titleKey("Celeste Classic")), "");

        // finding ROMs
        List<LaunchLogic.Rom> roms = Arrays.asList(
                rom("nes", "Contra (USA).nes"),
                rom("nes", "Contra Force (USA).nes"),
                rom("snes", "Super Metroid (Japan, USA) (En,Ja).sfc"),
                rom("snes", "Super Metroid (USA) (Beta).sfc"),
                rom("gba", "Super Metroid Hack [h1].gba"),
                rom("arcade", "Contra (US, Set 1).zip"),
                rom("snes", "Legend of Zelda, The - A Link to the Past (USA).sfc"));
        LaunchLogic.Rom r = LaunchLogic.findRom("Contra", "NES", roms);
        check("exact title, right system", r != null && r.fileName.equals("Contra (USA).nes"), r == null ? null : r.fileName);
        r = LaunchLogic.findRom("Contra", "Arcade", roms);
        check("same title on another system stays separate", r != null && r.fileName.startsWith("Contra (US, Set 1)"), r == null ? null : r.fileName);
        r = LaunchLogic.findRom("Contra Force", "NES", roms);
        check("longer title isn't confused", r != null && r.fileName.startsWith("Contra Force"), r == null ? null : r.fileName);
        r = LaunchLogic.findRom("Super Metroid", "SNES", roms);
        check("clean dump beats beta", r != null && !r.fileName.contains("Beta"), r == null ? null : r.fileName);
        r = LaunchLogic.findRom("The Legend of Zelda: A Link to the Past", "SNES", roms);
        check("doc title finds No-Intro name", r != null, "not found");
        check("missing game → null", LaunchLogic.findRom("Chrono Trigger", "SNES", roms) == null, "");

        // Cocoon's real commands (from its catalogue)
        String snes9x = "-n com.retroarch.aarch64/com.retroarch.browser.retroactivity.RetroActivityFuture\n"
                + "-e ROM {file.path}\n"
                + "-e LIBRETRO /data/data/com.retroarch.aarch64/cores/snes9x_libretro_android.so\n"
                + "-e CONFIGFILE /storage/emulated/0/Android/data/com.retroarch.aarch64/files/retroarch.cfg\n"
                + "--activity-clear-task\n--activity-clear-top";
        Map<String, String> v = new HashMap<>();
        v.put("file.path", "/storage/emulated/0/Rom Saves/snes/Super Metroid (Japan, USA) (En,Ja).sfc");
        v.put("file.uri", "content://x/f/1");
        LaunchLogic.Command c = LaunchLogic.Command.parse(snes9x, v);
        check("retroarch component", "com.retroarch.aarch64".equals(c.pkg)
                && "com.retroarch.browser.retroactivity.RetroActivityFuture".equals(c.cls), c.pkg + "/" + c.cls);
        check("path with spaces kept whole", c.extras.get(0).key.equals("ROM")
                && c.extras.get(0).values.get(0).equals(v.get("file.path")), c.extras.get(0).values);
        check("flags", c.flags.equals(Arrays.asList("activity-clear-task", "activity-clear-top")), c.flags);
        check("nothing missing", c.missing.isEmpty() && !c.usesUri, c.missing);

        String duck = "-n com.github.stenzek.duckstation/.EmulationActivity\n-e bootPath {file.uri}\n--ez resumeState false\n"
                + "--activity-clear-task\n--activity-clear-top";
        c = LaunchLogic.Command.parse(duck, v);
        check("relative activity name", "com.github.stenzek.duckstation.EmulationActivity".equals(c.cls), c.cls);
        check("uri extra and boolean extra", c.usesUri && c.extras.get(0).values.get(0).equals("content://x/f/1")
                && c.extras.get(1).type.equals("z") && c.extras.get(1).values.get(0).equals("false"), "");

        c = LaunchLogic.Command.parse("-n io.wip.pico8/com.godot.game.GodotAppLauncher\n-d {file.uri}", v);
        check("data uri", "content://x/f/1".equals(c.data) && c.usesUri, c.data);

        c = LaunchLogic.Command.parse("-n a.b/.C\n-e id {tags.app_id}", v);
        check("unknown placeholder reported", c.missing.contains("tags.app_id"), c.missing);

        // choosing the player like Cocoon
        List<LaunchLogic.Player> nes = Arrays.asList(
                new LaunchLogic.Player("nes.nesemu", "NES.emu", "-n com.explusalpha.NesEmu/.MainActivity\n-d {file.uri}", null),
                new LaunchLogic.Player("nes.ra64.nestopia", "RetroArch (64 bits) - nestopia", snes9x.replace("snes9x", "nestopia"), "^(.*)\\.(?:nes|zip)$"),
                new LaunchLogic.Player("nes.ra64.mesen", "RetroArch (64 bits) - mesen", snes9x.replace("snes9x", "mesen"), null));
        Set<String> installed = new HashSet<>(Arrays.asList("com.retroarch.aarch64"));
        LaunchLogic.Player p = LaunchLogic.choosePlayer(nes, null, installed::contains, "Contra (USA).nes");
        check("first installed player = Cocoon's default", p != null && p.id.equals("nes.ra64.nestopia"), p == null ? null : p.id);
        p = LaunchLogic.choosePlayer(nes, "nes.ra64.mesen", installed::contains, "Contra (USA).nes");
        check("user's choice wins", p != null && p.id.equals("nes.ra64.mesen"), p == null ? null : p.id);
        p = LaunchLogic.choosePlayer(nes, "nes.nesemu", installed::contains, "Contra (USA).nes");
        check("uninstalled choice falls back", p != null && p.id.equals("nes.ra64.nestopia"), p == null ? null : p.id);
        p = LaunchLogic.choosePlayer(nes, null, installed::contains, "Contra (USA).fds");
        check("player that refuses the file is skipped", p != null && p.id.equals("nes.ra64.mesen"), p == null ? null : p.id);
        check("installed list", LaunchLogic.installedPlayers(nes, installed::contains).size() == 2, "");

        System.out.println("\n" + passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }
}
