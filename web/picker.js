/*
 * Game Picker core: importing game lists and scoring picks.
 * No DOM here, so the same file runs in the page, the Android app and the Node tests.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Picker = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULT_WEIGHT = 3;

  // ---------- small helpers ----------
  function clean(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  }
  function gameId(name, system) {
    return (clean(system) + "::" + clean(name)).toLowerCase();
  }
  function truthy(v) {
    return /^(1|y|yes|true|x|♥|fav|favorite|favourite)$/i.test(clean(v));
  }
  function clampWeight(n) {
    n = Math.round(Number(n));
    if (!isFinite(n)) return DEFAULT_WEIGHT;
    return Math.max(1, Math.min(5, n));
  }

  /**
   * Parses tags written in any of the supported styles into {tag: weight}:
   *   "platformer:5; cute:3"   "platformer (5), cute (3)"   "platformer=5|cute"
   *   "platformer, cute"  (no weights → 3)   {platformer: 5}   ["platformer", ["cute", 3]]
   */
  function parseTags(value) {
    const out = {};
    if (value == null || value === "") return out;
    if (Array.isArray(value)) {
      value.forEach(function (t) {
        if (Array.isArray(t)) addTag(out, t[0], t[1]);
        else if (t && typeof t === "object") addTag(out, t.tag || t.name, t.weight);
        else Object.assign(out, parseTags(String(t)));
      });
      return out;
    }
    if (typeof value === "object") {
      Object.keys(value).forEach(function (k) { addTag(out, k, value[k]); });
      return out;
    }
    const text = String(value);
    // Split on ; or | or , (commas inside "(5)" are not a problem: weights have no commas).
    const parts = text.split(/[;|]|,(?![^(]*\))/);
    parts.forEach(function (p) {
      p = clean(p);
      if (!p) return;
      let m = p.match(/^(.*?)\s*\((\d+)\)$/) || p.match(/^(.*?)\s*[:=]\s*(\d+)$/);
      if (m) addTag(out, m[1], m[2]);
      else addTag(out, p, DEFAULT_WEIGHT);
    });
    return out;
  }
  function addTag(out, tag, weight) {
    tag = clean(tag);
    if (!tag) return;
    const w = weight == null || weight === "" ? DEFAULT_WEIGHT : clampWeight(weight);
    out[tag] = Math.max(out[tag] || 0, w);
  }

  function makeGame(fields) {
    let name = clean(fields.name);
    let favorite = truthy(fields.favorite);
    if (/♥\s*$/.test(name)) { favorite = true; name = clean(name.replace(/♥\s*$/, "")); }
    const system = clean(fields.system) || "Unknown";
    if (!name) return null;
    const g = { id: gameId(name, system), name: name, system: system, tags: parseTags(fields.tags) };
    const rating = clean(fields.rating);
    if (rating && rating !== "-") g.rating = rating;
    if (favorite) g.favorite = true;
    const romm = clean(fields.romm_id || fields.rommId || fields.romm);
    if (romm) g.rommId = romm;
    const file = clean(fields.file || fields.path || fields.filename);
    if (file) g.file = file;
    return g;
  }

  // ---------- CSV ----------
  function parseCsvRows(text) {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (f) { return clean(f) !== ""; }); });
  }

  const HEADER_ALIASES = {
    name: ["name", "game", "title"],
    system: ["system", "platform", "console"],
    tags: ["tags", "tag"],
    rating: ["rating", "stars"],
    favorite: ["favorite", "favourite", "fav", "loved"],
    romm_id: ["romm_id", "rommid", "romm"],
    file: ["file", "path", "filename", "rom"],
  };
  function headerMap(cells) {
    const map = {};
    cells.forEach(function (c, i) {
      const key = clean(c).toLowerCase();
      Object.keys(HEADER_ALIASES).forEach(function (field) {
        if (HEADER_ALIASES[field].indexOf(key) >= 0 && map[field] == null) map[field] = i;
      });
    });
    return map.name != null ? map : null;
  }

  function parseCsv(text) {
    const rows = parseCsvRows(text);
    if (!rows.length) return [];
    let map = headerMap(rows[0]);
    let start = 1;
    if (!map) { map = { name: 0, system: 1, tags: 2 }; start = 0; }
    const games = [];
    for (let r = start; r < rows.length; r++) {
      const cells = rows[r];
      const get = function (f) { return map[f] == null ? "" : cells[map[f]]; };
      const g = makeGame({
        name: get("name"), system: get("system"), tags: get("tags"), rating: get("rating"),
        favorite: get("favorite"), romm_id: get("romm_id"), file: get("file"),
      });
      if (g) games.push(g);
    }
    return games;
  }

  // ---------- Markdown tables (the project's tag-doc format) ----------
  function parseMarkdown(text) {
    const games = [];
    let map = null;
    text.split(/\r?\n/).forEach(function (line) {
      if (!/^\s*\|/.test(line)) { map = null; return; }
      const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(clean);
      if (cells.every(function (c) { return /^:?-{2,}:?$/.test(c) || c === ""; })) return;
      if (!map) { map = headerMap(cells); return; }
      const get = function (f) { return map[f] == null ? "" : cells[map[f]]; };
      const g = makeGame({
        name: get("name"), system: get("system"), tags: get("tags"), rating: get("rating"),
        favorite: get("favorite"), romm_id: get("romm_id"), file: get("file"),
      });
      if (g) games.push(g);
    });
    return games;
  }

  // ---------- JSON ----------
  function parseJson(text) {
    let data = JSON.parse(text);
    if (data && !Array.isArray(data)) data = data.games || data.library || data.items || [];
    return (data || []).map(function (o) {
      if (typeof o === "string") return makeGame({ name: o });
      return makeGame({
        name: o.name || o.title || o.game, system: o.system || o.platform, tags: o.tags,
        rating: o.rating, favorite: o.favorite || o.favourite, romm_id: o.romm_id || o.rommId,
        file: o.file || o.path,
      });
    }).filter(Boolean);
  }

  /** Detects the format and parses it. Returns {games, format}. */
  function parseLibrary(text) {
    text = String(text || "").replace(/^\uFEFF/, "");
    const t = text.trim();
    if (!t) return { games: [], format: "empty" };
    if (t[0] === "[" || t[0] === "{") return { games: parseJson(t), format: "json" };
    if (/^\s*\|.*\|\s*$/m.test(t) && /^\s*\|\s*:?-{2,}/m.test(t)) return { games: parseMarkdown(t), format: "markdown" };
    return { games: parseCsv(t), format: "csv" };
  }

  /** Merges imported games into a library. mode "replace" or "merge". */
  function mergeLibrary(existing, incoming, mode) {
    const byId = new Map();
    if (mode !== "replace") (existing || []).forEach(function (g) { byId.set(g.id, g); });
    let added = 0, updated = 0;
    incoming.forEach(function (g) {
      const old = byId.get(g.id);
      if (!old) { byId.set(g.id, g); added++; return; }
      // Keep what the old entry knew if the new one is blank (e.g. a names-only list).
      const merged = Object.assign({}, old, g);
      if (!Object.keys(g.tags).length) merged.tags = old.tags;
      if (!g.rommId && old.rommId) merged.rommId = old.rommId;
      if (!g.rating && old.rating) merged.rating = old.rating;
      if (!g.favorite && old.favorite) merged.favorite = true;
      byId.set(g.id, merged);
      updated++;
    });
    return { games: Array.from(byId.values()), added: added, updated: updated };
  }

  function toCsv(games) {
    const q = function (s) {
      s = String(s == null ? "" : s);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [["name", "system", "tags", "rating", "favorite", "romm_id"].join(",")];
    games.forEach(function (g) {
      const tags = Object.keys(g.tags).sort(function (a, b) { return g.tags[b] - g.tags[a]; })
        .map(function (t) { return t + ":" + g.tags[t]; }).join("; ");
      lines.push([g.name, g.system, tags, g.rating || "", g.favorite ? "yes" : "", g.rommId || ""].map(q).join(","));
    });
    return lines.join("\n") + "\n";
  }

  // ---------- scoring ----------
  function isTagged(g) { return Object.keys(g.tags || {}).length > 0; }

  /** 0–3: filled stars if rated, otherwise a neutral middle. */
  function quality(g) {
    if (g.rating) {
      const filled = (g.rating.match(/★/g) || []).length;
      if (/[★☆]/.test(g.rating)) return filled;
      const n = parseFloat(g.rating);
      if (isFinite(n)) return Math.max(0, Math.min(3, n > 3 ? n * 3 / 5 : n));
    }
    return 2.2;
  }
  function qmult(g) { return 1 + 0.06 * quality(g); }

  function vocabulary(games) {
    const counts = {};
    games.forEach(function (g) { Object.keys(g.tags).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    return counts;
  }

  /**
   * Picks from favourites.
   * opts: {chosen: [ids], liked: [tags], disliked: [tags], avoid: [tags]}
   */
  function profileFromFavorites(games, opts) {
    const byId = new Map(games.map(function (g) { return [g.id, g]; }));
    const base = {};
    (opts.chosen || []).forEach(function (id) {
      const g = byId.get(id);
      if (!g) return;
      Object.keys(g.tags).forEach(function (t) { base[t] = (base[t] || 0) + g.tags[t]; });
    });
    return base;
  }
  function scoreFavorites(games, opts) {
    const base = profileFromFavorites(games, opts);
    const liked = opts.liked || [], disliked = opts.disliked || [], avoid = opts.avoid || [];
    const exclude = new Set(opts.chosen || []);
    return games.filter(function (g) { return isTagged(g) && !exclude.has(g.id); }).map(function (g) {
      let s = 0;
      Object.keys(g.tags).forEach(function (t) { s += g.tags[t] * (base[t] || 0); });
      liked.forEach(function (t) { s += (g.tags[t] || 0) * 9; });
      disliked.forEach(function (t) { s -= (g.tags[t] || 0) * 11; });
      avoid.forEach(function (t) { s -= (g.tags[t] || 0) * 12; });
      const hits = Object.keys(g.tags).filter(function (t) { return base[t] || liked.indexOf(t) >= 0; });
      return { game: g, score: s * qmult(g), hits: hits };
    }).sort(byScore);
  }

  /** Picks from answers. want: {tag: weight}, avoid: [tags]. */
  function scoreWants(games, want, avoid) {
    avoid = avoid || [];
    return games.filter(isTagged).map(function (g) {
      let s = 0;
      Object.keys(want).forEach(function (t) { s += (g.tags[t] || 0) * want[t]; });
      avoid.forEach(function (t) { s -= (g.tags[t] || 0) * 8; });
      const hits = Object.keys(want).filter(function (t) { return g.tags[t]; });
      return { game: g, score: s * qmult(g) + quality(g) * 0.4, hits: hits };
    }).sort(byScore);
  }
  function byScore(a, b) { return b.score - a.score || a.game.name.localeCompare(b.game.name); }

  // ---------- questions for "from scratch" ----------
  // Each option names tags; options whose tags aren't in the library are hidden.
  const QUESTIONS = [
    { id: "length", q: "How long do you want to play?", multi: false, opts: [
      { l: "Quick bursts", s: "5–15 minutes, pick up and put down", tags: { "quick sessions": 6 }, avoid: ["long haul"] },
      { l: "A good session", s: "An hour or two", tags: {} },
      { l: "A long campaign", s: "Dozens of hours", tags: { "long haul": 6, "story-rich": 3 }, avoid: ["quick sessions"] },
    ] },
    { id: "depth", q: "How much brain do you want to spend?", multi: false, opts: [
      { l: "Easy and breezy", s: "Low stress, gentle", tags: { "beginner-friendly": 5, relaxing: 5 }, avoid: ["challenging", "grindy"] },
      { l: "A fair test", s: "Some challenge", tags: {} },
      { l: "Deep and demanding", s: "Punishing or strategic", tags: { challenging: 5, strategic: 4 }, avoid: ["beginner-friendly"] },
    ] },
    { id: "company", q: "Playing solo or with someone?", multi: false, opts: [
      { l: "Just me", tags: {} },
      { l: "Co-op", s: "Team up with a friend", tags: { "co-op": 7 } },
      { l: "Head to head", s: "Beat a friend", tags: { versus: 6, party: 3 } },
      { l: "Pass the device", s: "Take turns on one screen", tags: { "pass-and-play": 7 } },
    ] },
    { id: "feel", q: "What are you in the mood for?", multi: true, hint: "Pick any.", opts: [
      { l: "Action and reflexes", tags: { action: 3, reflexes: 4, "high speed": 3, "run-and-gun": 3 } },
      { l: "Story and characters", tags: { "story-rich": 5, RPG: 3, cinematic: 2 } },
      { l: "Puzzles and thinking", tags: { puzzle: 5, strategic: 2 } },
      { l: "Explore a world", tags: { exploration: 5, metroidvania: 3, "action-adventure": 3, "open-ended": 2 } },
      { l: "Cozy and chill", tags: { relaxing: 5, cute: 3, "life sim": 3, fishing: 2 } },
      { l: "Build and manage", tags: { customization: 4, "management sim": 4, "city builder": 4, strategy: 3 } },
      { l: "Score chasing", tags: { "score chasing": 5, "arcade style": 3 } },
      { l: "Spooky and dark", tags: { spooky: 4, dark: 4, "survival horror": 4 } },
      { l: "Funny and weird", tags: { funny: 4, weird: 4 } },
      { l: "Collect and raise", tags: { collecting: 4, "monster raising": 4 } },
      { l: "Great music", tags: { "great music": 5, rhythm: 3 } },
    ] },
    { id: "genre", q: "Any genres you're craving?", multi: true, hint: "Optional.", opts: [
      { l: "Platformer", tags: { platformer: 6 } },
      { l: "RPG", tags: { RPG: 6, "action-RPG": 4 } },
      { l: "Fighting", tags: { fighting: 6 } },
      { l: "Shooter", tags: { shmup: 5, "first-person shooter": 4, "run-and-gun": 4, "rail shooter": 4 } },
      { l: "Racing", tags: { racing: 6 } },
      { l: "Strategy and tactics", tags: { strategy: 5, "tactics RPG": 5, "real-time strategy": 4 } },
      { l: "Beat-'em-up", tags: { "beat-'em-up": 6 } },
      { l: "Puzzle", tags: { puzzle: 6 } },
      { l: "Adventure or visual novel", tags: { adventure: 5, "visual novel": 5 } },
      { l: "Sports", tags: { sports: 6, wrestling: 4 } },
      { l: "Pinball and arcade", tags: { pinball: 5, "block breaker": 5, "arcade style": 3 } },
    ] },
  ];

  /** The questions, with options trimmed to tags this library actually has. */
  function questionsFor(games) {
    const vocab = vocabulary(games);
    return QUESTIONS.map(function (q) {
      const opts = q.opts.filter(function (o) {
        const tags = Object.keys(o.tags);
        return !tags.length || tags.some(function (t) { return vocab[t]; });
      });
      return Object.assign({}, q, { opts: opts });
    }).filter(function (q) {
      return q.opts.filter(function (o) { return Object.keys(o.tags).length; }).length >= 1;
    });
  }

  /** answers: {questionId: optionIndex | [indexes]} over questionsFor(games). */
  function wantsFromAnswers(questions, answers) {
    const want = {}, avoid = new Set();
    questions.forEach(function (q) {
      const a = answers[q.id];
      const picked = q.multi ? (a || []).map(function (i) { return q.opts[i]; })
        : (a == null ? [] : [q.opts[a]]);
      picked.filter(Boolean).forEach(function (o) {
        Object.keys(o.tags).forEach(function (t) { want[t] = (want[t] || 0) + o.tags[t]; });
        (o.avoid || []).forEach(function (t) { avoid.add(t); });
      });
    });
    return { want: want, avoid: Array.from(avoid) };
  }

  return {
    parseTags: parseTags, parseLibrary: parseLibrary, mergeLibrary: mergeLibrary, toCsv: toCsv,
    gameId: gameId, isTagged: isTagged, quality: quality, vocabulary: vocabulary,
    profileFromFavorites: profileFromFavorites, scoreFavorites: scoreFavorites, scoreWants: scoreWants,
    questionsFor: questionsFor, wantsFromAnswers: wantsFromAnswers, QUESTIONS: QUESTIONS,
  };
});
