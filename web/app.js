/* Game Picker UI. Runs as a web page (phones) and inside the Android app (Retroid). */
(function () {
  "use strict";
  const P = window.Picker;
  const Android = window.GamePickerAndroid || null; // present only inside the APK
  const EXAMPLE_URLS = [
    "examples/my-library.csv",
    "https://raw.githubusercontent.com/gonz008/game-picker/main/examples/my-library.csv",
  ];
  const COCOON_PKG = "rip.moth.cocoonshell";
  const LIB_KEY = "gp.library.v1";
  const SET_KEY = "gp.settings.v1";

  // ---------- storage (wrapped: storage can be missing or throw) ----------
  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  const state = {
    games: load(LIB_KEY, []),
    settings: Object.assign({ rommUrl: "", playMode: "cocoon" }, load(SET_KEY, {})),
    describeCache: {},  // game id -> what "Launch immediately" would do
    confirm: null,      // {gameId, app} while asking to close a running game
    stack: [],          // back stack of view names
    view: "home",
    // favourites flow
    chosen: [], tagState: {}, avoid: {}, favSearch: "",
    // scratch flow
    answers: {},
    // results
    ranked: [], idx: 0, context: "", systems: new Set(),
    // library
    libSearch: "", libFilter: "all",
    message: null,
  };

  function saveLibrary() {
    if (!save(LIB_KEY, state.games)) flash("Couldn't save on this device. Your list will reset when you close the app.", "warn");
  }
  function tagged() { return state.games.filter(P.isTagged); }

  // ---------- rendering helpers ----------
  const view = document.getElementById("view");
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function flash(text, kind) { state.message = { text: text, kind: kind || "" }; }
  function messageHtml() {
    if (!state.message) return "";
    const m = state.message; state.message = null;
    return '<div class="notice ' + esc(m.kind) + '" style="margin-bottom:14px">' + esc(m.text) + "</div>";
  }
  function topTags(g, n) {
    return Object.keys(g.tags).sort(function (a, b) { return g.tags[b] - g.tags[a]; }).slice(0, n);
  }
  function header() {
    const n = state.games.length, t = tagged().length;
    document.getElementById("libcount").textContent = n
      ? n + " games in your library" + (t < n ? " · " + (n - t) + " need tags" : "")
      : "Your library is empty";
  }

  function go(name, opts) {
    if (!(opts && opts.replace) && state.view !== name) state.stack.push(state.view);
    state.view = name;
    render();
    window.scrollTo(0, 0);
    focusFirst();
  }
  function back() {
    if (!state.stack.length) return false;
    state.view = state.stack.pop();
    render();
    focusFirst();
    return true;
  }
  window.gpBack = back; // the Android app calls this on its Back button
  // The Android app calls this when it comes back to the front (e.g. from the permission screen).
  window.gpResume = function () {
    state.describeCache = {};
    if (state.view === "settings" || state.view === "result") render();
  };

  function render() {
    header();
    const fn = VIEWS[state.view] || VIEWS.home;
    view.innerHTML = messageHtml() + fn();
    const after = AFTER[state.view];
    if (after) after();
  }

  // ---------- views ----------
  const VIEWS = {};
  const AFTER = {};

  VIEWS.home = function () {
    if (!state.games.length) return VIEWS.welcome();
    const t = tagged().length;
    let html = '<div class="row">' +
      '<button class="mode" data-act="startFav"><div class="ico">♥</div><p class="big">I have games I loved</p>' +
      "<p>Pick three favourites. Tell me what clicked and what didn't, and I'll find your next one.</p></button>" +
      '<button class="mode" data-act="startScratch"><div class="ico">🎲</div><p class="big">Start from scratch</p>' +
      "<p>A few quick questions: mood, how deep, how long, and who's playing.</p></button></div>";
    if (t < 3) html += '<div class="notice warn" style="margin-top:14px">Picks need tagged games. Only ' + t + " of your games have tags.</div>";
    html += '<div class="bar"><button class="btn ghost" data-act="go" data-to="library">My library</button>' +
      '<button class="btn ghost" data-act="go" data-to="import">Import a list</button>' +
      '<button class="btn ghost" data-act="go" data-to="settings">Settings</button></div>';
    return html;
  };

  VIEWS.welcome = function () {
    return '<div class="card"><p class="sec-t">Start with your game list</p>' +
      '<p class="sec-d">Game Picker starts empty. Give it a list of your games with tags, and it picks what to play next from the games you actually have.</p>' +
      '<div class="bar"><button class="btn" data-act="go" data-to="import">Import my list</button>' +
      '<button class="btn ghost" data-act="loadExample">Try an example library</button></div>' +
      '<p class="hint" style="margin-top:12px">The example is one person\'s 1,000-game retro library, so you can see how it works before making your own.</p></div>';
  };

  VIEWS.import = function () {
    return '<div class="card"><p class="sec-t">Import a game list</p>' +
      '<p class="sec-d">A CSV file, a JSON file, or Markdown tables. Tags are optional: games without them show up under "Needs tags".</p>' +
      '<div><label class="radio"><input type="radio" name="mode" value="merge" checked> Add to my library</label>' +
      '<label class="radio"><input type="radio" name="mode" value="replace"> Replace my library</label></div>' +
      '<div class="bar"><button class="btn" data-act="pickFile">Choose a file</button>' +
      '<button class="btn ghost" data-act="loadExample">Use the example library</button></div>' +
      '<input type="file" id="file" accept=".csv,.json,.md,.txt,text/*,application/json" hidden>' +
      '<p class="small" style="margin:18px 0 6px">Or paste a list:</p>' +
      '<textarea id="paste" placeholder="name,system,tags&#10;Super Metroid,SNES,metroidvania:5; exploration:5; sci-fi:5"></textarea>' +
      '<div class="bar"><button class="btn ghost" data-act="importPaste">Import pasted list</button></div></div>' +
      '<div class="card"><p class="sec-t" style="font-size:16px">How to format your list</p>' +
      '<p class="small">One game per row. Only <b>name</b> is required. Tags are weighted 1 to 5 (5 = what the game is about). Without weights each tag counts 3.</p>' +
      '<pre class="sample">name,system,tags,rating,favorite\nSuper Metroid,SNES,"metroidvania:5; exploration:5; sci-fi:5; great music:4",★★★,yes\nTetris,Game Boy,"puzzle:5; quick sessions:5; versus:4",,\nContra,NES,"run-and-gun, co-op, challenging",,</pre>' +
      '<p class="small">Optional columns: <b>rating</b> (★★☆ or a number), <b>favorite</b> (yes), <b>romm_id</b> (lets the phone version open the game in RomM).</p></div>';
  };
  AFTER.import = function () {
    const input = document.getElementById("file");
    input.addEventListener("change", function () {
      const f = input.files && input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = function () { doImport(String(reader.result), f.name); };
      reader.onerror = function () { flash("Couldn't read that file.", "warn"); render(); };
      reader.readAsText(f);
    });
  };
  function importMode() {
    const el = document.querySelector('input[name="mode"]:checked');
    return el ? el.value : "merge";
  }
  function doImport(text, source, mode) {
    let parsed;
    try { parsed = P.parseLibrary(text); }
    catch (e) { flash("That list couldn't be read (" + e.message + ").", "warn"); render(); return; }
    if (!parsed.games.length) { flash("No games found in " + source + ".", "warn"); render(); return; }
    const m = P.mergeLibrary(state.games, parsed.games, mode || importMode());
    state.games = m.games;
    saveLibrary();
    const untagged = parsed.games.filter(function (g) { return !P.isTagged(g); }).length;
    flash("Imported " + parsed.games.length + " games from " + source + " (" + m.added + " new, " + m.updated + " updated)" +
      (untagged ? ". " + untagged + " have no tags yet." : "."), "ok");
    state.stack = [];
    go("home", { replace: true });
  }
  function loadExample() {
    const mode = state.view === "import" ? importMode() : "replace";
    let i = 0;
    (function next() {
      if (i >= EXAMPLE_URLS.length) { flash("Couldn't download the example library. Check your connection.", "warn"); render(); return; }
      fetch(EXAMPLE_URLS[i++], { cache: "no-cache" })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then(function (t) { doImport(t, "the example library", mode); })
        .catch(next);
    })();
  }

  // ----- favourites: step 1 -----
  VIEWS.fav1 = function () {
    const q = state.favSearch.trim().toLowerCase();
    let list = tagged();
    if (q) list = list.filter(function (g) { return g.name.toLowerCase().indexOf(q) >= 0 || g.system.toLowerCase().indexOf(q) >= 0; });
    else list = list.slice().sort(function (a, b) { return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || a.name.localeCompare(b.name); });
    const shown = list.slice(0, 80);
    const chosen = state.chosen.map(byId).filter(Boolean);
    return '<div class="card"><p class="sec-t">Pick 3 games you really liked</p>' +
      '<p class="sec-d">' + (q ? "" : "Your ♥ favourites are listed first. ") + "Search or scroll, and pick three.</p>" +
      '<input type="search" id="favSearch" placeholder="Search your library" value="' + esc(state.favSearch) + '" autocomplete="off">' +
      '<div class="chips">' + chosen.map(function (g) {
        return '<button class="chip on" data-act="toggleFav" data-id="' + esc(g.id) + '">' + esc(g.name) + " ×</button>";
      }).join("") + "</div>" +
      '<div class="list">' + (shown.length ? shown.map(function (g) {
        const sel = state.chosen.indexOf(g.id) >= 0;
        return '<button class="item' + (sel ? " sel" : "") + '" data-act="toggleFav" data-id="' + esc(g.id) + '">' +
          '<span class="mark">' + (sel ? "✓" : g.favorite ? "♥" : "") + '</span><span class="nm">' + esc(g.name) +
          '</span><span class="sys">' + esc(g.system) + "</span></button>";
      }).join("") : '<div class="empty">No matches.</div>') + "</div>" +
      '<div class="bar"><button class="btn" data-act="toFav2"' + (state.chosen.length === 3 ? "" : " disabled") + ">Next →</button>" +
      '<button class="btn ghost" data-act="back">Back</button></div></div>';
  };
  AFTER.fav1 = function () {
    const s = document.getElementById("favSearch");
    s.addEventListener("input", function () {
      state.favSearch = s.value;
      const pos = s.selectionStart;
      render();
      const s2 = document.getElementById("favSearch");
      s2.focus(); s2.setSelectionRange(pos, pos);
    });
  };

  // ----- favourites: step 2 -----
  const AVOID_OPTIONS = ["challenging", "grindy", "long haul", "mature", "dark", "spooky", "survival horror",
    "fan translation", "touch-heavy", "3D", "rhythm", "fighting", "sports", "RPG", "visual novel", "quick sessions"];
  VIEWS.fav2 = function () {
    const base = P.profileFromFavorites(state.games, { chosen: state.chosen });
    const shared = Object.keys(base).sort(function (a, b) { return base[b] - base[a]; });
    const vocab = P.vocabulary(state.games);
    const avoid = AVOID_OPTIONS.filter(function (t) { return vocab[t] && shared.indexOf(t) < 0; });
    return '<div class="card"><p class="sec-t">What did you like, and not like?</p>' +
      '<p class="sec-d">These are what your three games are made of. Tell me what mattered.</p>' +
      '<p class="legend">Press once for <b>♥ more of this</b>, twice for <i>✗ less of this</i>, again to clear.</p>' +
      '<div class="chips">' + shared.map(function (t) {
        const s = state.tagState[t];
        return '<button class="chip' + (s === "like" ? " like" : s === "dis" ? " dis" : "") + '" data-act="cycleTag" data-tag="' + esc(t) + '">' +
          (s === "like" ? "♥ " : s === "dis" ? "✗ " : "") + esc(t) + "</button>";
      }).join("") + "</div>" +
      (avoid.length ? '<p class="legend" style="margin-top:16px">Anything else to steer away from? (optional)</p><div class="chips">' +
        avoid.map(function (t) {
          const on = state.avoid[t];
          return '<button class="chip' + (on ? " dis" : "") + '" data-act="toggleAvoid" data-tag="' + esc(t) + '">' + (on ? "✗ " : "") + esc(t) + "</button>";
        }).join("") + "</div>" : "") +
      '<div class="bar"><button class="btn" data-act="pickFav">Find my game →</button>' +
      '<button class="btn ghost" data-act="back">Back</button></div></div>';
  };

  // ----- scratch -----
  VIEWS.scratch = function () {
    const qs = P.questionsFor(state.games);
    return '<div class="card">' + qs.map(function (q) {
      const a = state.answers[q.id];
      return '<div class="q"><p class="qt">' + esc(q.q) + (q.hint ? ' <span class="hint">' + esc(q.hint) + "</span>" : "") + '</p><div class="opts">' +
        q.opts.map(function (o, i) {
          const on = q.multi ? (a || []).indexOf(i) >= 0 : a === i;
          return '<button class="opt' + (on ? " on" : "") + '" data-act="answer" data-q="' + esc(q.id) + '" data-i="' + i + '">' +
            esc(o.l) + (o.s ? "<small>" + esc(o.s) + "</small>" : "") + "</button>";
        }).join("") + "</div></div>";
    }).join("") + '<div class="bar"><button class="btn" data-act="pickScratch">Find my game →</button>' +
      '<button class="btn ghost" data-act="back">Back</button></div></div>';
  };

  // ----- results -----
  function rankedFiltered() {
    if (!state.systems.size) return state.ranked;
    return state.ranked.filter(function (r) { return state.systems.has(r.game.system); });
  }
  VIEWS.result = function () {
    const list = rankedFiltered();
    const systems = Array.from(new Set(state.ranked.map(function (r) { return r.game.system; }))).sort();
    const label = state.systems.size ? Array.from(state.systems).join(", ") : "all systems";
    let html = '<div class="chips" style="margin-top:0"><button class="chip' + (state.showSys ? " on" : "") +
      '" data-act="toggleSys">Showing ' + esc(label) + (state.showSys ? " ▴" : " ▾") + "</button></div>";
    if (state.showSys) {
      html += '<div class="chips"><button class="chip' + (state.systems.size ? "" : " on") + '" data-act="sys" data-sys="">All</button>' +
        systems.map(function (s) {
          return '<button class="chip' + (state.systems.has(s) ? " on" : "") + '" data-act="sys" data-sys="' + esc(s) + '">' + esc(s) + "</button>";
        }).join("") + "</div>";
    }
    if (!list.length) return html + '<div class="card"><div class="empty">Nothing matches those systems.</div></div>';
    if (state.idx >= list.length) state.idx = 0;
    const pick = list[state.idx], g = pick.game, hits = new Set(pick.hits);
    html += '<div class="card pick"><div class="kick">' + (state.idx === 0 ? "Your pick" : "Another idea") + " · " +
      (state.context === "fav" ? "based on your favourites" : "matched to your answers") + "</div>" +
      "<h2>" + esc(g.name) + "</h2>" +
      '<div class="meta"><span class="badge">' + esc(g.system) + "</span>" +
      (g.rating ? '<span class="stars">' + esc(g.rating) + "</span>" : "") + (g.favorite ? "<span>♥ a favourite</span>" : "") + "</div>" +
      '<div class="tags">' + topTags(g, 8).map(function (t) {
        return '<span class="tag' + (hits.has(t) ? " hit" : "") + '">' + esc(t) + "</span>";
      }).join("") + "</div>" +
      '<p class="why">' + esc(whyLine(pick)) + "</p>" + playButtons(g) + "</div>";
    const alts = list.filter(function (_, i) { return i !== state.idx; }).slice(0, 5);
    html += '<div class="card"><p class="small" style="margin:0 0 4px">Also worth a look</p>' + alts.map(function (r) {
      return '<button class="alt" data-act="choose" data-id="' + esc(r.game.id) + '"><span class="an">' + esc(r.game.name) + '</span><span class="as">' +
        esc(r.game.system) + '</span><span class="aw">' + esc(topTags(r.game, 3).join(" · ")) + "</span></button>";
    }).join("") + "</div>";
    html += '<div class="bar"><button class="btn" data-act="reroll">Pick another ↻</button>' +
      '<button class="btn ghost" data-act="back">Change answers</button>' +
      '<button class="btn ghost" data-act="home">Start over</button></div>';
    return html;
  };
  function whyLine(r) {
    const h = r.hits.slice(0, 4).join(", ");
    if (!h) return "A well-rated game from your library.";
    return state.context === "fav" ? "Shares what you liked in your three games: " + h + "."
      : "Lines up with what you asked for: " + h + ".";
  }
  function describe(g) {
    if (!state.describeCache[g.id]) {
      const raw = safe(function () { return Android.describeGame(g.name, g.system); });
      state.describeCache[g.id] = raw ? JSON.parse(raw) : { status: "error", message: "The app didn't answer." };
    }
    return state.describeCache[g.id];
  }
  function playButtons(g) {
    let out = "", hint = "";
    if (Android) {
      const hasCocoon = !!safe(function () { return Android.isInstalled(COCOON_PKG); });
      const cocoonBtn = function (primary) {
        return hasCocoon ? '<button class="btn' + (primary ? "" : " ghost") + '" data-act="openCocoon">Find it in Cocoon</button>' : "";
      };
      if (state.settings.playMode === "launch" && Android.describeGame) {
        if (state.confirm && state.confirm.gameId === g.id) {
          return '<div class="notice warn" style="margin-top:12px">' + esc(state.confirm.app) +
            " is still running another game. Close it and start " + esc(g.name) + "? Anything unsaved in that game is lost.</div>" +
            '<div class="bar"><button class="btn" data-act="playNow" data-force="1">Close it and play</button>' +
            '<button class="btn ghost" data-act="cancelConfirm">Cancel</button></div>';
        }
        const d = describe(g);
        if (d.status === "ready") {
          out += '<button class="btn" data-act="playNow">Play now</button>' + cocoonBtn(false);
          hint = "Plays " + d.rom + " with " + d.player + ".";
        } else if (d.status === "needsAccess") {
          out += '<button class="btn" data-act="allowFiles">Allow file access</button>' + cocoonBtn(false);
          hint = "To launch games directly, Game Picker needs All files access to find them in your ROM folders.";
        } else {
          out += cocoonBtn(true);
          hint = d.status === "notFound" ? "Couldn't find " + g.name + " in your ROM folders, so it can't launch it directly."
            : (d.message || "Can't launch this game directly.");
        }
      } else if (hasCocoon) {
        out += cocoonBtn(true);
        // Cocoon can't be told which game to show, so say where it is.
        hint = "Opens Cocoon. It's under " + g.system + ". Launching from Cocoon keeps its Home button and playtime working.";
      }
    } else {
      const base = (state.settings.rommUrl || "").trim().replace(/\/+$/, "");
      if (base && g.rommId) {
        const route = /pico-?8/i.test(g.system) ? "pico8" : "ejs";
        out += '<a class="btn" href="' + esc(base + "/rom/" + encodeURIComponent(g.rommId) + "/" + route) + '" target="_blank" rel="noopener">Play in browser</a>';
        out += '<a class="btn ghost" href="' + esc(base + "/rom/" + encodeURIComponent(g.rommId)) + '" target="_blank" rel="noopener">Open in RomM</a>';
      } else if (base) {
        out += '<a class="btn ghost" href="' + esc(base + "/") + '" target="_blank" rel="noopener">Open RomM</a>';
      }
    }
    return out ? '<div class="bar">' + out + "</div>" + (hint ? '<p class="hint" style="margin:8px 0 0">' + esc(hint) + "</p>" : "") : "";
  }

  // ----- library -----
  VIEWS.library = function () {
    const q = state.libSearch.trim().toLowerCase();
    let list = state.games;
    if (state.libFilter === "untagged") list = list.filter(function (g) { return !P.isTagged(g); });
    if (state.libFilter === "fav") list = list.filter(function (g) { return g.favorite; });
    if (q) list = list.filter(function (g) { return g.name.toLowerCase().indexOf(q) >= 0 || g.system.toLowerCase().indexOf(q) >= 0; });
    list = list.slice().sort(function (a, b) { return a.system.localeCompare(b.system) || a.name.localeCompare(b.name); });
    const untagged = state.games.length - tagged().length;
    const filters = [["all", "All"], ["untagged", "Needs tags (" + untagged + ")"], ["fav", "♥ Favourites"]];
    return '<div class="card"><p class="sec-t">My library</p>' +
      '<p class="sec-d">' + state.games.length + " games · " + Object.keys(P.vocabulary(state.games)).length + " tags in use</p>" +
      '<input type="search" id="libSearch" placeholder="Search" value="' + esc(state.libSearch) + '" autocomplete="off">' +
      '<div class="chips">' + filters.map(function (f) {
        return '<button class="chip' + (state.libFilter === f[0] ? " on" : "") + '" data-act="libFilter" data-f="' + f[0] + '">' + esc(f[1]) + "</button>";
      }).join("") + "</div>" +
      (state.libFilter === "untagged" && untagged ? '<p class="notice">These games are left out of picks until they have tags. Export your list, add tags in a spreadsheet, and import it again. Automatic tagging is on the way.</p>' : "") +
      '<div class="list">' + (list.length ? list.slice(0, 300).map(function (g) {
        return '<button class="item" data-act="toggleLove" data-id="' + esc(g.id) + '"><span class="mark">' + (g.favorite ? "♥" : "") +
          '</span><span class="nm">' + esc(g.name) + '<span class="tg">' + esc(topTags(g, 4).join(" · ") || "no tags yet") +
          '</span></span><span class="sys">' + esc(g.system) + "</span></button>";
      }).join("") + (list.length > 300 ? '<div class="empty">Showing 300 of ' + list.length + ". Search to narrow it down.</div>" : "")
        : '<div class="empty">Nothing here.</div>') + "</div>" +
      '<p class="hint">Press a game to mark or unmark it as a ♥ favourite.</p>' +
      '<div class="bar"><button class="btn ghost" data-act="export">Export as CSV</button>' +
      '<button class="btn ghost" data-act="go" data-to="import">Import more</button>' +
      '<button class="btn ghost" data-act="back">Back</button></div></div>';
  };
  AFTER.library = function () {
    const s = document.getElementById("libSearch");
    s.addEventListener("input", function () {
      state.libSearch = s.value;
      const pos = s.selectionStart;
      render();
      const s2 = document.getElementById("libSearch");
      s2.focus(); s2.setSelectionRange(pos, pos);
    });
  };

  // ----- settings -----
  function playSettingsHtml() {
    if (!Android || !Android.describeGame) return "";
    const mode = state.settings.playMode;
    let html = '<div class="card"><p class="sec-t" style="font-size:17px">When you press Play</p><div class="opts">' +
      '<button class="opt' + (mode === "cocoon" ? " on" : "") + '" data-act="setMode" data-mode="cocoon">Find it in Cocoon' +
      "<small>You launch it in Cocoon. Its Home button, playtime and close-and-launch keep working.</small></button>" +
      '<button class="opt' + (mode === "launch" ? " on" : "") + '" data-act="setMode" data-mode="launch">Launch immediately' +
      "<small>Starts the game straight away, with the emulator Cocoon would use. Cocoon won't track it.</small></button></div>";
    if (mode !== "launch") return html + "</div>";
    const access = !!safe(function () { return Android.hasFilesAccess(); });
    if (!access) {
      return html + '<p class="notice warn" style="margin-top:14px">Launching needs <b>All files access</b>, so Game Picker can find games in your ROM folders.</p>' +
        '<div class="bar"><button class="btn" data-act="allowFiles">Allow file access</button></div></div>';
    }
    const f = JSON.parse(safe(function () { return Android.romFolders(false); }) || "{}");
    html += '<p class="small" style="margin:16px 0 4px"><b>ROM folders found</b> (' + (f.roms || 0) + " games)</p>" +
      ((f.folders || []).length ? '<ul class="small" style="margin:0 0 4px;padding-left:20px">' + f.folders.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>"
        : '<p class="notice warn">No ROM folders found. Game Picker looks for folders like Rom Saves, ROMs or Games with system folders (snes, gba…) inside.</p>') +
      '<div class="bar" style="margin-top:6px"><button class="btn ghost" data-act="rescan">Look again</button></div>';
    // Emulator per system, defaulting to Cocoon's choice.
    const systems = Array.from(new Set(state.games.map(function (g) { return g.system; }))).sort();
    const rows = [];
    systems.forEach(function (s) {
      const raw = safe(function () { return Android.playersFor(s); });
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o.error) { rows.push('<p class="notice warn">' + esc(o.error) + "</p>"); return; }
      if (rows.some(function (r) { return r.indexOf('data-platform="' + o.platform + '"') >= 0; })) return;
      const def = o.players.find(function (p) { return p.id === o.default; });
      rows.push('<label class="small" style="display:block;margin-top:10px">' + esc(o.platformName) + "<br>" +
        '<select data-platform="' + esc(o.platform) + '" class="player">' +
        '<option value="">Same as Cocoon' + (def ? " (" + esc(def.name) + ")" : "") + "</option>" +
        o.players.map(function (p) {
          return '<option value="' + esc(p.id) + '"' + (o.chosen === p.id ? " selected" : "") + ">" + esc(p.name) + "</option>";
        }).join("") + "</select></label>");
    });
    if (rows.length) {
      html += '<p class="small" style="margin:18px 0 0"><b>Emulator for each system</b></p>' +
        '<p class="hint" style="margin:2px 0 0">"Same as Cocoon" uses Cocoon\'s default. If you changed a system\'s player in Cocoon, pick the same one here. ' +
        "RetroArch cores can't be checked from here, so make sure the core is installed (RetroArch → Load Core).</p>" + rows.join("");
    }
    return html + "</div>";
  }
  AFTER.settings = function () {
    Array.prototype.forEach.call(view.querySelectorAll("select.player"), function (sel) {
      sel.addEventListener("change", function () {
        safe(function () { Android.setPlayer(sel.dataset.platform, sel.value); });
        state.describeCache = {};
      });
    });
  };

  VIEWS.settings = function () {
    return playSettingsHtml() + '<div class="card"><p class="sec-t">Settings</p>' +
      (Android ? "" : '<p class="small" style="margin-bottom:6px"><b>RomM address</b> (optional). With it, games that have a romm_id get a Play button that opens RomM\'s in-browser player.</p>' +
        '<input type="url" id="romm" placeholder="https://romm.your-tailnet.ts.net" value="' + esc(state.settings.rommUrl) + '">' +
        '<div class="bar"><button class="btn" data-act="saveSettings">Save</button></div>') +
      '<p class="small" style="margin-top:22px"><b>Your library</b> is stored only on this device.</p>' +
      '<div class="bar"><button class="btn ghost" data-act="export">Export as CSV</button>' +
      '<button class="btn danger" data-act="clearLib">Clear my library</button>' +
      '<button class="btn ghost" data-act="back">Back</button></div></div>' +
      '<footer>Game Picker · <a href="https://github.com/gonz008/game-picker" target="_blank" rel="noopener">github.com/gonz008/game-picker</a></footer>';
  };

  // ---------- actions ----------
  function byId(id) { return state.games.find(function (g) { return g.id === id; }); }
  function safe(fn) { try { return fn(); } catch (e) { return null; } }

  const ACTIONS = {
    go: function (el) { go(el.dataset.to); },
    back: function () { back() || go("home", { replace: true }); },
    home: function () { state.stack = []; go("home", { replace: true }); },
    startFav: function () {
      if (tagged().length < 4) { flash("Import a list with tags first.", "warn"); return go("import"); }
      state.chosen = []; state.tagState = {}; state.avoid = {}; state.favSearch = ""; go("fav1");
    },
    startScratch: function () {
      if (tagged().length < 2) { flash("Import a list with tags first.", "warn"); return go("import"); }
      state.answers = {}; go("scratch");
    },
    toggleFav: function (el) {
      const id = el.dataset.id, i = state.chosen.indexOf(id);
      if (i >= 0) state.chosen.splice(i, 1);
      else if (state.chosen.length < 3) state.chosen.push(id);
      render(); refocus(el);
    },
    toFav2: function () { go("fav2"); },
    cycleTag: function (el) {
      const t = el.dataset.tag, cur = state.tagState[t];
      const next = cur === undefined ? "like" : cur === "like" ? "dis" : undefined;
      if (next) state.tagState[t] = next; else delete state.tagState[t];
      render(); refocus(el);
    },
    toggleAvoid: function (el) {
      const t = el.dataset.tag;
      if (state.avoid[t]) delete state.avoid[t]; else state.avoid[t] = true;
      render(); refocus(el);
    },
    pickFav: function () {
      const liked = [], disliked = [];
      Object.keys(state.tagState).forEach(function (t) { (state.tagState[t] === "like" ? liked : disliked).push(t); });
      state.ranked = P.scoreFavorites(state.games, { chosen: state.chosen, liked: liked, disliked: disliked, avoid: Object.keys(state.avoid) });
      state.context = "fav"; state.idx = 0; state.systems = new Set();
      go("result");
    },
    answer: function (el) {
      const qid = el.dataset.q, i = Number(el.dataset.i);
      const q = P.questionsFor(state.games).find(function (x) { return x.id === qid; });
      if (q.multi) {
        const a = state.answers[qid] || [], k = a.indexOf(i);
        if (k >= 0) a.splice(k, 1); else a.push(i);
        state.answers[qid] = a;
      } else state.answers[qid] = state.answers[qid] === i ? undefined : i;
      render(); refocus(el);
    },
    pickScratch: function () {
      const w = P.wantsFromAnswers(P.questionsFor(state.games), state.answers);
      state.ranked = P.scoreWants(state.games, w.want, w.avoid);
      state.context = "scratch"; state.idx = 0; state.systems = new Set();
      go("result");
    },
    toggleSys: function (el) { state.showSys = !state.showSys; render(); refocus(el); },
    sys: function (el) {
      const s = el.dataset.sys;
      if (!s) state.systems = new Set();
      else if (state.systems.has(s)) state.systems.delete(s);
      else state.systems.add(s);
      state.idx = 0; render(); refocus(el);
    },
    reroll: function () {
      const n = Math.min(rankedFiltered().length, 10);
      if (n > 1) state.idx = (state.idx + 1) % n;
      render(); focusFirst();
    },
    choose: function (el) {
      const list = rankedFiltered();
      const i = list.findIndex(function (r) { return r.game.id === el.dataset.id; });
      if (i >= 0) state.idx = i;
      render(); window.scrollTo(0, 0); focusFirst();
    },
    setMode: function (el) {
      state.settings.playMode = el.dataset.mode;
      save(SET_KEY, state.settings);
      state.describeCache = {};
      render(); refocus(el);
    },
    allowFiles: function () { safe(function () { Android.requestFilesAccess(); }); },
    rescan: function (el) {
      safe(function () { Android.romFolders(true); });
      state.describeCache = {};
      render(); refocus(el);
    },
    playNow: function (el) {
      const list = rankedFiltered();
      const g = list[state.idx] && list[state.idx].game;
      if (!g) return;
      const force = el.dataset.force === "1";
      state.confirm = null;
      const r = JSON.parse(safe(function () { return Android.launchGame(g.name, g.system, force); }) || '{"status":"error"}');
      if (r.status === "confirmSwitch") state.confirm = { gameId: g.id, app: r.app };
      else if (r.status === "launched" || r.status === "resumed") state.describeCache = {};
      else flash(r.message || (r.status === "notFound" ? "Couldn't find " + g.name + " in your ROM folders." : "Couldn't launch " + g.name + "."), "warn");
      render(); focusFirst();
    },
    cancelConfirm: function () { state.confirm = null; render(); focusFirst(); },
    openCocoon: function () {
      if (!safe(function () { return Android.openApp(COCOON_PKG); })) { flash("Couldn't open Cocoon.", "warn"); render(); }
    },
    pickFile: function () { document.getElementById("file").click(); },
    importPaste: function () {
      const t = document.getElementById("paste").value;
      if (!t.trim()) { flash("Paste a list first.", "warn"); return render(); }
      doImport(t, "your pasted list");
    },
    loadExample: loadExample,
    libFilter: function (el) { state.libFilter = el.dataset.f; render(); refocus(el); },
    toggleLove: function (el) {
      const g = byId(el.dataset.id);
      if (!g) return;
      if (g.favorite) delete g.favorite; else g.favorite = true;
      saveLibrary(); render(); refocus(el);
    },
    export: function () {
      const csv = P.toCsv(state.games), name = "game-picker-library.csv";
      if (Android) {
        const where = safe(function () { return Android.saveFile(name, csv); });
        flash(where ? "Saved to " + where : "Couldn't save the file.", where ? "ok" : "warn");
        return render();
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    },
    saveSettings: function () {
      state.settings.rommUrl = (document.getElementById("romm").value || "").trim();
      save(SET_KEY, state.settings);
      flash("Saved.", "ok"); render();
    },
    clearLib: function (el) {
      if (el.dataset.confirm !== "1") { el.dataset.confirm = "1"; el.textContent = "Press again to clear all " + state.games.length + " games"; return; }
      state.games = []; saveLibrary(); state.stack = []; flash("Library cleared.", "ok"); go("home", { replace: true });
    },
  };

  view.addEventListener("click", function (e) {
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled) return;
    const fn = ACTIONS[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el); }
  });

  // ---------- controller / keyboard navigation ----------
  // D-pad arrives as arrow keys. The Android app maps A to Enter and B to Back.
  function focusables() {
    return Array.prototype.filter.call(
      view.querySelectorAll("button:not([disabled]), a[href], input:not([type=hidden]):not([hidden]), textarea, select"),
      function (el) { return el.offsetParent !== null; });
  }
  function focusFirst() {
    const f = focusables();
    const target = view.querySelector(".pick .btn, [data-act=startFav], .btn") || f[0];
    // In the app, always select the main button so A works even after a screen tap.
    if (target && (Android || document.body.classList.contains("kbd"))) target.focus({ preventScroll: true });
  }
  function refocus(el) {
    if (!document.body.classList.contains("kbd")) return;
    const sel = '[data-act="' + el.dataset.act + '"]' + (el.dataset.id ? '[data-id="' + CSS.escape(el.dataset.id) + '"]' : "") +
      (el.dataset.tag ? '[data-tag="' + CSS.escape(el.dataset.tag) + '"]' : "") + (el.dataset.i ? '[data-i="' + el.dataset.i + '"][data-q="' + el.dataset.q + '"]' : "") +
      (el.dataset.sys !== undefined ? '[data-sys="' + CSS.escape(el.dataset.sys) + '"]' : "") + (el.dataset.f ? '[data-f="' + el.dataset.f + '"]' : "");
    const again = view.querySelector(sel);
    if (again) again.focus();
  }
  function move(dir) {
    const list = focusables();
    const cur = document.activeElement;
    if (!cur || list.indexOf(cur) < 0) { if (list[0]) list[0].focus(); return; }
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    list.forEach(function (el) {
      if (el === cur) return;
      const b = el.getBoundingClientRect();
      const bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const dx = bx - ax, dy = by - ay;
      let main, cross;
      if (dir === "up") { if (b.bottom > a.top + 2) return; main = -dy; cross = Math.abs(dx); }
      else if (dir === "down") { if (b.top < a.bottom - 2) return; main = dy; cross = Math.abs(dx); }
      else if (dir === "left") { if (b.right > a.left + 2 || Math.abs(dy) > a.height) return; main = -dx; cross = Math.abs(dy); }
      else { if (b.left < a.right - 2 || Math.abs(dy) > a.height) return; main = dx; cross = Math.abs(dy); }
      const score = main + cross * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); }
  }
  document.addEventListener("keydown", function (e) {
    const k = e.key;
    const typing = e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== "radio";
    if (k === "Escape" || k === "GoBack" || k === "BrowserBack") { e.preventDefault(); ACTIONS.back(); return; }
    const dirs = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    if (dirs[k]) {
      if (typing && (k === "ArrowLeft" || k === "ArrowRight")) return;
      document.body.classList.add("kbd");
      e.preventDefault(); move(dirs[k]);
    }
  });
  document.addEventListener("pointerdown", function () { document.body.classList.remove("kbd"); });
  if (Android) document.body.classList.add("kbd");

  render();
  focusFirst();
})();
