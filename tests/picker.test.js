// Logic checks for web/picker.js. Run: node tests/picker.test.js
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const P = require("../web/picker.js");

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("ok   " + name); }
  catch (e) { console.error("FAIL " + name + "\n     " + e.message); process.exitCode = 1; }
}

// ----- tag parsing -----
test("tags: colon weights", () => {
  assert.deepStrictEqual(P.parseTags("platformer:5; cute:3"), { platformer: 5, cute: 3 });
});
test("tags: doc style with parentheses", () => {
  assert.deepStrictEqual(P.parseTags("beat-'em-up (5), co-op (4)"), { "beat-'em-up": 5, "co-op": 4 });
});
test("tags: no weights default to 3", () => {
  assert.deepStrictEqual(P.parseTags("puzzle, relaxing"), { puzzle: 3, relaxing: 3 });
});
test("tags: weights clamp to 1-5", () => {
  assert.deepStrictEqual(P.parseTags("a:9; b:0"), { a: 5, b: 1 });
});
test("tags: object and array forms", () => {
  assert.deepStrictEqual(P.parseTags({ RPG: 5 }), { RPG: 5 });
  assert.deepStrictEqual(P.parseTags(["RPG", ["cute", 2]]), { RPG: 3, cute: 2 });
});

// ----- formats -----
test("csv with header, quotes and extra columns", () => {
  const r = P.parseLibrary('name,system,tags,romm_id\n"Kirby, Dream Land",Game Boy,"cute:5; platformer:4",77\n');
  assert.strictEqual(r.format, "csv");
  assert.strictEqual(r.games.length, 1);
  assert.strictEqual(r.games[0].name, "Kirby, Dream Land");
  assert.strictEqual(r.games[0].rommId, "77");
  assert.strictEqual(r.games[0].tags.cute, 5);
});
test("csv names only → untagged games", () => {
  const r = P.parseLibrary("name,system\nTetris,Game Boy\nContra,NES\n");
  assert.strictEqual(r.games.length, 2);
  assert.ok(!P.isTagged(r.games[0]));
});
test("csv without header assumes name,system,tags", () => {
  const r = P.parseLibrary("Tetris,Game Boy,puzzle:5\n");
  assert.strictEqual(r.games[0].system, "Game Boy");
  assert.strictEqual(r.games[0].tags.puzzle, 5);
});
test("markdown tables from the tag docs, ♥ = favourite", () => {
  const md = "### Base set\n\n| Game | System | Rating | Tags |\n|---|---|---|---|\n" +
    "| Harvest Moon ♥ | SNES | - | life sim (5), relaxing (5) |\n| Castlevania | NES | ★★★ | platformer (5) |\n";
  const r = P.parseLibrary(md);
  assert.strictEqual(r.format, "markdown");
  assert.strictEqual(r.games.length, 2);
  assert.strictEqual(r.games[0].name, "Harvest Moon");
  assert.strictEqual(r.games[0].favorite, true);
  assert.strictEqual(r.games[0].rating, undefined);
  assert.strictEqual(r.games[1].rating, "★★★");
});
test("json array and {games: []}", () => {
  assert.strictEqual(P.parseLibrary('[{"name":"Tetris","system":"GB","tags":{"puzzle":5}}]').games[0].tags.puzzle, 5);
  assert.strictEqual(P.parseLibrary('{"games":["Tetris"]}').games[0].name, "Tetris");
});
test("csv round trip", () => {
  const a = P.parseLibrary('name,system,tags\n"A, B",SNES,"x:5; y:2"\n').games;
  const b = P.parseLibrary(P.toCsv(a)).games;
  assert.deepStrictEqual(b[0].tags, a[0].tags);
  assert.strictEqual(b[0].name, "A, B");
});
test("merge keeps tags when the new list has none", () => {
  const lib = P.parseLibrary("name,system,tags\nTetris,GB,puzzle:5\n").games;
  const names = P.parseLibrary("name,system,romm_id\nTetris,GB,12\nDr. Mario,GB,13\n").games;
  const m = P.mergeLibrary(lib, names, "merge");
  assert.strictEqual(m.added, 1);
  assert.strictEqual(m.updated, 1);
  const t = m.games.find((g) => g.name === "Tetris");
  assert.strictEqual(t.tags.puzzle, 5);
  assert.strictEqual(t.rommId, "12");
});

// ----- the owner's example library -----
const csv = fs.readFileSync(path.join(__dirname, "..", "examples", "my-library.csv"), "utf8");
const lib = P.parseLibrary(csv).games;
const byName = (n, s) => lib.find((g) => g.name === n && (!s || g.system === s));

test("example library loads fully", () => {
  assert.ok(lib.length > 1000, "games: " + lib.length);
  assert.ok(lib.every(P.isTagged), "every example game has tags");
  assert.strictEqual(new Set(lib.map((g) => g.id)).size, lib.length, "ids unique");
  assert.ok(lib.filter((g) => g.favorite).length > 100);
});
test("favourites: metroidvania lovers get metroidvanias", () => {
  const chosen = [byName("Super Metroid"), byName("Castlevania: Symphony of the Night"), byName("Metroid Fusion")].map((g) => g.id);
  const top = P.scoreFavorites(lib, { chosen }).slice(0, 8);
  const mv = top.filter((r) => r.game.tags.metroidvania).length;
  assert.ok(mv >= 6, "metroidvanias in top 8: " + mv + " → " + top.map((r) => r.game.name).join(", "));
  assert.ok(!top.some((r) => chosen.includes(r.game.id)), "chosen games excluded");
});
test("favourites: a disliked tag pushes those games down", () => {
  const chosen = [byName("Contra", "NES"), byName("Metal Slug X"), byName("Gunstar Heroes")].map((g) => g.id);
  const plain = P.scoreFavorites(lib, { chosen }).slice(0, 10);
  const noCoop = P.scoreFavorites(lib, { chosen, disliked: ["co-op"] }).slice(0, 10);
  const coop = (list) => list.filter((r) => (r.game.tags["co-op"] || 0) >= 4).length;
  assert.ok(coop(noCoop) < coop(plain), coop(plain) + " → " + coop(noCoop));
});
test("scratch: quick + easy + versus favours short casual versus games", () => {
  const qs = P.questionsFor(lib);
  const idx = (qid, label) => qs.find((q) => q.id === qid).opts.findIndex((o) => o.l === label);
  const w = P.wantsFromAnswers(qs, {
    length: idx("length", "Quick bursts"), depth: idx("depth", "Easy and breezy"),
    company: idx("company", "Head to head"),
  });
  const top = P.scoreWants(lib, w.want, w.avoid).slice(0, 10);
  top.forEach((r) => {
    assert.ok(r.game.tags.versus || r.game.tags.party || r.game.tags["quick sessions"], r.game.name);
    assert.ok(!r.game.tags["long haul"], r.game.name + " is long haul");
  });
});
test("scratch: long campaign avoids quick-session games", () => {
  const qs = P.questionsFor(lib);
  const q = qs.find((x) => x.id === "length");
  const w = P.wantsFromAnswers(qs, { length: q.opts.findIndex((o) => o.l === "A long campaign") });
  const top = P.scoreWants(lib, w.want, w.avoid).slice(0, 10);
  assert.ok(top.every((r) => r.game.tags["long haul"] || r.game.tags["story-rich"]), top.map((r) => r.game.name).join(", "));
  assert.ok(top.every((r) => !r.game.tags["quick sessions"]));
});
test("questions hide options the library can't answer", () => {
  const tiny = P.parseLibrary("name,system,tags\nTetris,GB,puzzle:5; quick sessions:5\n").games;
  const qs = P.questionsFor(tiny);
  const genre = qs.find((q) => q.id === "genre");
  assert.deepStrictEqual(genre.opts.map((o) => o.l), ["Puzzle"]);
});
test("untagged games never get picked", () => {
  const mixed = lib.slice(0, 50).concat(P.parseLibrary("name,system\nMystery Game,NES\n").games);
  const r = P.scoreWants(mixed, { platformer: 5 }, []);
  assert.ok(!r.some((x) => x.game.name === "Mystery Game"));
});

console.log("\n" + passed + " passed" + (process.exitCode ? ", some FAILED" : ""));
