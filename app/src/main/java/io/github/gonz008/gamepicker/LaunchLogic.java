package io.github.gonz008.gamepicker;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The parts of "Launch immediately" that don't need Android, so they can be tested
 * on any computer: which system a name means, which ROM file is a given game,
 * which emulator Cocoon would pick, and what an "am start" line asks for.
 */
public final class LaunchLogic {
    private LaunchLogic() {}

    // ---------- systems ----------

    /** Names people use for a system (library column or ROM folder) → Cocoon catalogue platform ids, best first. */
    private static final Map<String, String[]> SYSTEMS = new HashMap<>();

    private static void sys(String[] ids, String... names) {
        for (String n : names) SYSTEMS.put(norm(n), ids);
    }

    private static String[] ids(String... ids) {
        return ids;
    }

    static {
        sys(ids("nes"), "nes", "famicom", "fc", "nintendo", "nintendo entertainment system");
        sys(ids("fds"), "fds", "famicom disk system");
        sys(ids("snes"), "snes", "sfc", "super famicom", "super nintendo", "super nes");
        sys(ids("gb"), "gb", "game boy", "gameboy");
        sys(ids("gbc"), "gbc", "game boy color", "gameboy color", "game boy colour");
        sys(ids("gba"), "gba", "game boy advance", "gameboy advance");
        sys(ids("nds"), "nds", "ds", "nintendo ds");
        sys(ids("n64"), "n64", "nintendo 64", "nintendo64");
        sys(ids("virtualboy"), "virtualboy", "virtual boy", "vb");
        sys(ids("genesis"), "genesis", "mega drive", "megadrive", "md", "genesis / mega drive", "genesis mega drive");
        sys(ids("mastersystem"), "mastersystem", "master system", "sms", "sega master system");
        sys(ids("gamegear"), "gamegear", "game gear", "gg");
        sys(ids("segacd"), "segacd", "sega cd", "mega cd", "megacd");
        sys(ids("sega32x"), "sega32x", "32x", "sega 32x");
        sys(ids("saturn"), "saturn", "sega saturn");
        sys(ids("dreamcast"), "dreamcast", "dc", "sega dreamcast");
        sys(ids("psx"), "psx", "ps1", "ps", "playstation", "playstation 1", "sony playstation");
        sys(ids("psp"), "psp", "playstation portable");
        sys(ids("neogeo"), "neogeo", "neo geo", "neogeomvs", "neogeoaes", "mvs", "aes");
        sys(ids("ngpc", "ngp"), "ngpc", "neo geo pocket color", "neo geo pocket");
        sys(ids("ngp", "ngpc"), "ngp");
        sys(ids("neogeocd"), "neogeocd", "neo geo cd");
        sys(ids("tg16"), "tg16", "pc engine / tg-16", "pc engine", "pcengine", "turbografx-16", "turbografx 16", "tg-16", "pce");
        sys(ids("tg-cd"), "tg-cd", "tgcd", "pc engine cd", "turbografx-cd", "pcecd");
        sys(ids("atari2600"), "atari2600", "atari 2600", "2600");
        sys(ids("atari7800"), "atari7800", "atari 7800", "7800");
        sys(ids("atarilynx"), "atarilynx", "atari lynx", "lynx");
        sys(ids("pico8"), "pico8", "pico-8");
        sys(ids("fbneo", "mame"), "arcade", "fbneo", "fba", "finalburn neo");
        sys(ids("mame", "fbneo"), "mame");
        sys(ids("cps1", "fbneo"), "cps1");
        sys(ids("cps2", "fbneo"), "cps2");
        sys(ids("cps3", "fbneo"), "cps3");
    }

    /** Lowercase letters and digits only ("Genesis / Mega Drive" → "genesismegadrive"). */
    static String norm(String s) {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.length());
        for (char c : s.toLowerCase(Locale.ROOT).toCharArray()) {
            if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) b.append(c);
        }
        return b.toString();
    }

    /** Catalogue platform ids for a system name, best first; empty if unknown. */
    public static String[] platformsFor(String name) {
        String[] ids = SYSTEMS.get(norm(name));
        return ids == null ? new String[0] : ids;
    }

    // ---------- matching a game to a ROM file ----------

    private static final Pattern BRACKETS = Pattern.compile("\\([^)]*\\)|\\[[^]]*\\]|\\{[^}]*\\}");
    private static final Pattern ARTICLE_AFTER_COMMA = Pattern.compile(",\\s*(the|a|an)(?=\\s*(-|:|$))", Pattern.CASE_INSENSITIVE);

    /**
     * A title reduced to what identifies the game: no region or revision tags, no extension,
     * "Zelda, The" = "The Zelda", "&" = "and", accents and punctuation gone.
     */
    public static String titleKey(String name) {
        if (name == null) return "";
        String s = name.trim();
        // Drop a file extension (".sfc", ".zip", ".p8.png").
        s = s.replaceFirst("(?i)\\.p8\\.png$", "");
        s = s.replaceFirst("(?i)\\.[a-z0-9]{1,4}$", "");
        s = BRACKETS.matcher(s).replaceAll(" ").trim();
        // No-Intro moves a leading article to the end of the main title:
        // "Legend of Zelda, The - A Link to the Past". Drop it there and at the front,
        // so both spellings give the same key.
        s = ARTICLE_AFTER_COMMA.matcher(s).replaceAll("");
        s = s.replaceAll("(?i)^(the|a|an)\\s+", "");
        s = s.replace("&", " and ");
        s = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return norm(s);
    }

    /** One candidate file: its name and the system its folder stands for (may be null). */
    public static final class Rom {
        public final String path;
        public final String fileName;
        public final String platform;

        public Rom(String path, String fileName, String platform) {
            this.path = path;
            this.fileName = fileName;
            this.platform = platform;
        }
    }

    /**
     * Picks the ROM for a game. Same system and same title wins; an exact title beats one that
     * only starts the same way ("Contra" vs "Contra Force" never match each other). Ties go to
     * a clean dump over hacks, betas and other variants, then the shorter name.
     */
    public static Rom findRom(String gameName, String gameSystem, List<Rom> roms) {
        String key = titleKey(gameName);
        if (key.isEmpty()) return null;
        String[] wanted = platformsFor(gameSystem);
        Rom best = null;
        int bestScore = Integer.MIN_VALUE;
        for (Rom r : roms) {
            int sys = systemScore(wanted, r.platform);
            if (sys < 0) continue;
            String fk = titleKey(r.fileName);
            if (!fk.equals(key)) continue;
            int score = sys * 100 - variantPenalty(r.fileName) * 10 - r.fileName.length() / 10;
            if (score > bestScore) {
                bestScore = score;
                best = r;
            }
        }
        return best;
    }

    /** 2 = same system, 1 = system unknown on one side, -1 = a different system. */
    private static int systemScore(String[] wanted, String platform) {
        if (wanted.length == 0 || platform == null) return 1;
        for (String w : wanted) if (w.equals(platform)) return 2;
        for (String alt : platformsFor(platform)) for (String w : wanted) if (w.equals(alt)) return 2;
        return -1;
    }

    private static final Pattern VARIANT = Pattern.compile(
            "(?i)\\((beta|proto|prototype|demo|sample|hack|pirate|unl|kiosk)[^)]*\\)|\\[(h|b|t|a|o|f|p)[^]]*\\]");

    private static int variantPenalty(String fileName) {
        int n = 0;
        Matcher m = VARIANT.matcher(fileName);
        while (m.find()) n++;
        if (fileName.matches("(?i).*\\((usa|world|u|en)[^)]*\\).*")) n -= 1; // prefer English releases
        return n;
    }

    // ---------- choosing the emulator the way Cocoon does ----------

    public static final class Player {
        public final String id;
        public final String name;
        public final String args;
        public final String filenameRegex;

        public Player(String id, String name, String args, String filenameRegex) {
            this.id = id;
            this.name = name;
            this.args = args;
            this.filenameRegex = filenameRegex;
        }

        /** The app this player starts ("-n pkg/activity"), or null. */
        public String packageName() {
            Command c = Command.parse(args, new HashMap<>());
            return c.pkg;
        }

        boolean accepts(String fileName) {
            if (filenameRegex == null || filenameRegex.isEmpty()) return true;
            try {
                return Pattern.compile(filenameRegex, Pattern.CASE_INSENSITIVE).matcher(fileName).matches();
            } catch (RuntimeException e) {
                return true;
            }
        }
    }

    /**
     * The player to use: the user's choice if it's still installed, otherwise Cocoon's default,
     * which is the first player in the catalogue's order whose app is installed.
     */
    public static Player choosePlayer(List<Player> players, String chosenId, Predicate<String> installed, String fileName) {
        if (chosenId != null && !chosenId.isEmpty()) {
            for (Player p : players) {
                if (p.id.equals(chosenId) && isInstalled(p, installed)) return p;
            }
        }
        for (Player p : players) {
            if (isInstalled(p, installed) && (fileName == null || p.accepts(fileName))) return p;
        }
        return null;
    }

    private static boolean isInstalled(Player p, Predicate<String> installed) {
        String pkg = p.packageName();
        return pkg != null && installed.test(pkg);
    }

    /** Players whose app is installed, in catalogue order (for the settings list). */
    public static List<Player> installedPlayers(List<Player> players, Predicate<String> installed) {
        List<Player> out = new ArrayList<>();
        for (Player p : players) if (isInstalled(p, installed)) out.add(p);
        return out;
    }

    // ---------- "am start" arguments ----------

    /** One extra: its type ("s", "z", "i", "l", "u", "sa") and value(s). */
    public static final class Extra {
        public final String type;
        public final String key;
        public final List<String> values;

        Extra(String type, String key, List<String> values) {
            this.type = type;
            this.key = key;
            this.values = values;
        }
    }

    /**
     * What a Daijishō/Cocoon "amStartArguments" block asks Android to start. Each line is one
     * option; placeholders like {file.path} are filled in first. Values may contain spaces
     * ("-e ROM /storage/emulated/0/Rom Saves/snes/Game.sfc"), so a value runs to the end of its line.
     */
    public static final class Command {
        public String pkg, cls, action, data, type;
        public final List<String> categories = new ArrayList<>();
        public final List<Extra> extras = new ArrayList<>();
        public final List<String> flags = new ArrayList<>();
        /** Placeholders the line used but we couldn't fill (the game can't launch). */
        public final List<String> missing = new ArrayList<>();
        public boolean usesUri;

        private static final Pattern PLACEHOLDER = Pattern.compile("\\{([a-z_.0-9]+)\\}", Pattern.CASE_INSENSITIVE);

        public static Command parse(String args, Map<String, String> values) {
            Command c = new Command();
            if (args == null) return c;
            for (String raw : args.split("\\r?\\n")) {
                String line = raw.trim();
                if (line.isEmpty()) continue;
                if (line.contains("{file.uri}")) c.usesUri = true;
                line = c.fill(line, values);
                int sp = line.indexOf(' ');
                String opt = sp < 0 ? line : line.substring(0, sp);
                String rest = sp < 0 ? "" : line.substring(sp + 1).trim();
                switch (opt) {
                    case "-n": {
                        int slash = rest.indexOf('/');
                        if (slash > 0) {
                            c.pkg = rest.substring(0, slash);
                            String cl = rest.substring(slash + 1);
                            c.cls = cl.startsWith(".") ? c.pkg + cl : cl;
                        }
                        break;
                    }
                    case "-a": c.action = rest; break;
                    case "-d": c.data = rest; break;
                    case "-t": c.type = rest; break;
                    case "-c": c.categories.add(rest); break;
                    case "-e":
                    case "--es": c.extra("s", rest, false); break;
                    case "--ez": c.extra("z", rest, false); break;
                    case "--ei": c.extra("i", rest, false); break;
                    case "--el": c.extra("l", rest, false); break;
                    case "--eu": c.extra("u", rest, false); break;
                    case "--esa": c.extra("sa", rest, true); break;
                    default:
                        if (opt.startsWith("--")) c.flags.add(opt.substring(2));
                }
            }
            return c;
        }

        private String fill(String line, Map<String, String> values) {
            Matcher m = PLACEHOLDER.matcher(line);
            StringBuffer out = new StringBuffer();
            while (m.find()) {
                String v = values.get(m.group(1));
                if (v == null) {
                    missing.add(m.group(1));
                    v = m.group(0);
                }
                m.appendReplacement(out, Matcher.quoteReplacement(v));
            }
            m.appendTail(out);
            return out.toString();
        }

        private void extra(String type, String rest, boolean array) {
            int sp = rest.indexOf(' ');
            String key = sp < 0 ? rest : rest.substring(0, sp);
            String value = sp < 0 ? "" : rest.substring(sp + 1);
            List<String> vals = new ArrayList<>();
            if (array) {
                for (String v : value.split(",")) vals.add(v);
            } else {
                vals.add(value);
            }
            extras.add(new Extra(type, key, vals));
        }
    }
}
