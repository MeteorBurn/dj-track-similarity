/* Вкладка SET BUILDER. Треки берутся из выбранной базы (library.js), сет считает engine.js; всё от моделей помечено «пример». */
"use strict";
let db = Library.db;
const { SHAPES, COLORS } = Engine;
const blank = () => ({ version: 1, refs: [], shape: "arch", points: [...SHAPES.arch.points], count: 12, bpmFrom: 125, bpmTo: 128, bpmMode: "even", step: 3, kinship: "mid", color: "none", bars: 16, strict: 1, banned: [], pins: [], key: { mode: "off", from: "8A", to: "8A" } });
/* Пример строится из того, что есть в базе: спокойное начало и конец почти без ровных ударов. */
function example() {
  const pool = db.tracks.filter((t) => Engine.usable(t) && t.dur > 180), best = (f) => pool.reduce((a, t) => (!a || f(t) < f(a) ? t : a), null), start = best((t) => Math.abs(t.pct.lufs - 30) + Math.abs(t.pct.ons - 30) + Math.abs(t.bpm - 125) * 12);
  const end = best((t) => (t === start ? 1e9 : t.pct.ons + Math.abs(t.bpm - 128) * 12));
  return { ...blank(), refs: [[start, "start"], [end, "end"]].filter(([t]) => t).map(([t, role]) => ({ id: t.id, role })) };
}
const S = { recipe: blank(), set: null, stale: false, view: "empty", demo: "empty", loading: true, offline: "", gone: "", models: false, tab: "track", slot: 0, seam: 0, shift: {}, scale: "own", heard: {}, unsaved: "", taken: new Set(), progress: null, error: "", query: "", more: false, run: 0 };
const T = (id) => db.byId.get(id);
const EX = '<span class="sb-chip example">example</span>';
const fake = (id, k, lo, hi) => lo + ((Math.abs(id * 7919 + k * 104729) % 1000) / 1000) * (hi - lo);

function seamOf(i) { const a = T(S.set.items[i]), b = T(S.set.items[i + 1]); return Engine.seam(db, a, b, S.set.recipe.bars, S.shift[`${a.id}>${b.id}`] ?? null); }
const seamKey = (i) => `${S.set.items[i]}>${S.set.items[i + 1]}`;
const markKey = (i) => `${T(S.set.items[i]).uuid}>${T(S.set.items[i + 1]).uuid}`;
function changed() { if (S.set) S.stale = true; render(); }

/* ---------- запуск ---------- */
/* Сверка с базой: удалённые треки уходят из рецепта и сета, другая база начинает с чистого листа. */
async function sync() {
  await compare();
  if (restored !== Library.catalog) await (restoring ??= restore().finally(() => { restoring = null; }));
}
async function compare() {
  const catalog = Library.catalog, names = new Map([...(S.set?.items || []), ...S.recipe.refs.map((x) => x.id)].map((id) => [id, T(id)?.name]));
  if (!(await Library.refresh())) return;
  db = Library.db;
  // Плеер помнит трек, его волну и готовый переход по номеру, а в другой базе под ним другой трек.
  if (catalog && catalog !== Library.catalog) {
    if (Deck.root) Deck.close(); clearTimeout(Player.waveTimer); Player.waveStop?.abort(); if (Player.blob) URL.revokeObjectURL(Player.blob.url);
    for (const clip of Object.keys(WAVES)) delete WAVES[clip];
    Object.assign(Player, { clip: null, loading: false, turn: Player.turn + 1, blob: null, waveStop: null });
    Object.assign(S, { recipe: blank(), set: null, stale: false, view: "empty", demo: "empty", gone: "", shift: {}, heard: {} }); return;
  }
  if (Player.clip?.[0] === "b" && !T(+Player.clip.slice(1))) { if (Deck.root) Deck.close(); Player.clip = null; } // трек удалён из базы
  if (S.set) await Library.curves(S.set.items); // переанализированные треки
  const lost = [...names].filter(([id]) => id > 0 && !T(id)).map(([, name]) => name);
  if (!lost.length) return;
  const r = S.recipe, has = (x) => T(x.id); r.refs = r.refs.filter(has); r.pins = r.pins.filter(has);
  S.gone = lost.join(", "); if (S.set?.items.some((id) => !T(id))) { S.set = null; if (S.view !== "calc") S.view = "empty"; }
}
async function make(recipe, step = () => {}) {
  await Library.curves(Engine.shortlist(db, recipe), step);
  const g = Engine.build(db, recipe); let x;
  do { await new Promise((r) => setTimeout(r, 0)); x = g.next(); if (!x.done) step(x.value.slot, x.value.of, true); } while (!x.done && !step.stopped?.());
  return x.value;
}
async function build() {
  const run = ++S.run, before = S.set; S.view = "calc"; S.error = ""; S.gone = ""; S.progress = { slot: 0, of: 1, read: true }; render();
  if (matchMedia("(max-width: 860px)").matches) $("#set").scrollIntoView({ block: "start" });
  const step = (slot, of, placed) => { if (run === S.run) { S.progress = { slot, of, read: !placed }; progress(); } }; step.stopped = () => run !== S.run;
  try {
    await sync(); if (run !== S.run) return;
    const set = await make(S.recipe, step); if (run !== S.run) return;
    // Закрепление, которое вытеснил первый или последний трек, не должно вернуться само, когда его уберут.
    S.recipe.pins = S.recipe.pins.filter((p) => set.items[p.slot] === p.id);
    S.set = set; S.stale = false; S.shift = {}; S.view = "ready"; S.slot = Math.min(S.slot, set.items.length - 1); S.seam = Math.min(S.seam, set.items.length - 2); saveSet();
  } catch (e) { if (run !== S.run) return; S.set = before?.items.every((id) => T(id)) ? before : null; S.view = "error"; S.error = e.message; sameVersion(); }
  render();
}
/* Сборка не состоялась: номер снова от того сета, что на экране. */
function sameVersion() { if (S.set) S.recipe.version = S.set.recipe.version; }
function stop() { S.run++; sameVersion(); S.view = S.set ? "ready" : "empty"; render(); }
async function setView(v) {
  const run = ++S.run; S.error = ""; S.gone = ""; if (T(-1)) { S.set = null; db.byId.delete(-1); }
  $("#set .sb-body").scrollTop = 0;
  if (v === "empty") { S.recipe = blank(); S.set = null; S.tab = "track"; S.slot = 0; S.seam = 0; S.shift = {}; S.view = "empty"; S.stale = false; return render(); }
  S.recipe = example();
  if (v === "error") { Object.assign(S.recipe, { bpmFrom: 198, bpmTo: 200, step: 2, refs: [] }); S.set = null; return build(); }
  S.view = "calc"; S.progress = { slot: 0, of: 1, read: true }; render();
  try { const set = await make(S.recipe); if (run !== S.run) return; S.set = set; } catch (e) { if (run === S.run) { S.set = null; S.view = "error"; S.error = e.message; render(); } return; }
  S.stale = false; S.shift = {}; S.view = "ready"; S.slot = 0; S.seam = Math.max(0, S.set.items.slice(1).findIndex((_, i) => seamOf(i).verdict !== "good"));
  if (v === "calc") { S.view = "calc"; S.progress = { slot: 7, of: 12 }; }
  if (v === "low") { S.tab = "seam"; S.seam = S.set.items.length - 2; S.view = "ready"; }
  if (v === "nodata") {
    db.byId.set(-1, { id: -1, name: "New track, not analyzed", dur: 372, x: "flac", ready: true, lc: [], onsets: [], beats: [], downs: [], phrases: [], bars: [], parts: [], start: 0, end: 372, s0: 0, s1: 0, pct: {}, bpm: null, lufs: null, ons: null, example: true });
    S.set.items[6] = -1; S.set.fixed.push(6); S.slot = 6; S.tab = "track"; S.view = "nodata";
  }
  S.demo = v; render();
}

/* ---------- примеры и режим показа, шаги ---------- */
function examples() {
  const v = { empty: "Blank set", ready: "Example: finished set", calc: "Example: building", nodata: "Example: missing data", low: "Example: low confidence", error: "Example: error" };
  return `<select id="demo" aria-label="Load an example or reset the set" ${S.loading || !db.tracks.length ? "disabled" : ""}><option selected disabled>Examples</option>${Object.entries(v).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select>`;
}
function modes() {
  return `<div class="sb-mode"><div class="segmented" role="group" aria-label="Display mode"><button type="button" data-act="models" data-v2="0" class="${S.models ? "" : "active"}" aria-pressed="${!S.models}" title="The set and every value on screen come from SONARA">SONARA</button><button type="button" data-act="models" data-v2="1" class="${S.models ? "active" : ""}" aria-pressed="${S.models}" title="Adds made-up examples of what models could show. The build still uses SONARA.">Preview</button></div></div>`;
}
function steps() {
  const r = S.recipe, n = S.set ? S.set.items.length - 1 : 0, open = S.set ? Array.from({ length: n }, (_, i) => i).filter((i) => seamOf(i).verdict !== "good" && !S.heard[markKey(i)]).length : 0;
  const tracks = inSet(), taken = tracks.filter((id) => S.taken.has(id)).length, all = tracks.length && taken === tracks.length;
  const list = [["Arc", SHAPES[r.shape]?.name || "Custom", true, "line"], ["Anchors", r.refs.length ? `${r.refs.length} in recipe` : S.set ? "none" : "optional", r.refs.length > 0 || !!S.set, "recipe"], ["Build", S.set ? (S.stale ? "outdated" : `${S.set.items.length} tracks`) : "", !!S.set && !S.stale, "build"], ["Transitions", S.set ? (open ? `${open} to check` : "checked") : "", !!S.set && !open && !S.stale, "seams"], ["Done", S.set ? `${taken} of ${tracks.length} added` : "", !!all, "done"]];
  const now = list.findIndex((x, i) => !x[2] && i !== 1);
  $("#steps").innerHTML = list.map(([n1, d, ok, go], i) => {
    const disabled = S.loading || S.view === "calc" || (i > 2 && !S.set) || (i === 2 && !db.tracks.length);
    return `<button type="button" data-act="step" data-go="${go}" data-state="${ok ? "done" : i === now ? "now" : "next"}" ${disabled ? "disabled" : ""} ${i === now ? 'aria-current="step"' : ""} title="${n1} ${d}"><b>${ok ? icon("check") : i + 1}</b><span>${n1}</span><small>${d}</small></button>`;
  }).join("");
}

/* ---------- рецепт ---------- */
const KEYS = ["A", "B"].flatMap((l) => Array.from({ length: 12 }, (_, i) => `${i + 1}${l}`));
/* План тональности словами: повторы подряд сливаются. */
function keyHint(r) {
  if (r.key.mode === "off") return "";
  const places = new Map(); if (S.set && !S.stale) S.set.fixed.forEach((i) => places.set(i, S.set.items[i]));
  else { const a = r.refs.find((x) => x.role === "start"), b = r.refs.find((x) => x.role === "end"); if (a) places.set(0, a.id); if (b) places.set(r.count - 1, b.id); }
  const p = S.set?.keys && !S.stale ? S.set.keys : Engine.keyPlan(db, r, places).keys;
  return `<p class="sb-hint" id="key-plan">${p && !(S.set?.keys && !S.stale) ? "Roughly: " : ""}${p ? p.filter((k, i) => k !== p[i - 1]).join(" → ") : "The keys will follow from the first track the build picks."}</p>`;
}
/* Что даёт переход: принятые у диджеев значения шагов по кругу. */
function keyMove(a, b) {
  const far = Engine.keyDistance(a, b); if (far == null) return "";
  if (!far) return "same key, holds the mood";
  if (far > 1) return `${far} steps apart: mix over the drums`;
  if (a.slice(-1) !== b.slice(-1)) return b.endsWith("B") ? "minor to major, brighter" : "major to minor, darker";
  return (parseInt(b) - parseInt(a) + 12) % 12 === 1 ? "one step up, lifts the energy" : "one step down, calmer";
}
const ROLE = { start: "Opens the set", in: "In the set", end: "Closes the set", guide: "Guide only" };
const outline = (p) => { const l = p.map((v, i) => `${(i / (p.length - 1)) * 96 + 2},${100 - v}`).join(" L"); return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M${l}"/></svg>`; };
const seg = (key, options, cur, label) => `<div class="segmented" role="group" aria-label="${label}">${options.map(([v, n, t]) => `<button type="button" data-act="opt" data-key="${key}" data-v2="${v}" class="${String(cur) === String(v) ? "active" : ""}" aria-pressed="${String(cur) === String(v)}" title="${t || ""}">${n}</button>`).join("")}</div>`;
const setting = (name, control, hint = "") => `<div class="sb-setting" title="${hint}"><span>${name}</span>${control}</div>`;
function tempoLabels() {
  const names = Engine.followsArc(S.recipe) ? [["Lowest", "Tempo at the bottom of the curve"], ["Peak", "Tempo at the peak"]] : [["Start", "Tempo at the start"], ["End", "Tempo at the end"]];
  ["bpmFrom", "bpmTo"].forEach((id, i) => { const field = $("#" + id); field.previousElementSibling.textContent = names[i][0]; field.setAttribute("aria-label", names[i][1]); });
}
function recipe() {
  const r = S.recipe, scroll = $("#recipe .sb-body")?.scrollTop || 0;
  $("#recipe").innerHTML = `<div class="panel-title">${icon("sliders-horizontal")}<h2>Recipe</h2>${examples()}</div><div class="sb-body">
  <section class="sb-field" id="line-field"><header><b>Set arc</b><span>${SHAPES[r.shape]?.hint || "Custom shape"}</span></header>
    <div class="sb-shapes" role="group" aria-label="Set shape">${Object.entries(SHAPES).map(([k, s]) => `<button type="button" data-act="shape" data-v2="${k}" class="${r.shape === k ? "active" : ""}" aria-pressed="${r.shape === k}" title="${s.hint}">${outline(s.points)}<span>${s.name}</span></button>`).join("")}</div>
    ${setting("Number of tracks", `<div class="stepper"><button type="button" data-act="count" data-v2="-1" aria-label="Fewer tracks">−</button><input id="count" type="number" min="4" max="24" value="${r.count}" aria-label="Number of tracks"><button type="button" data-act="count" data-v2="1" aria-label="More tracks">+</button></div>`)}</section>
  <section class="sb-field"><header><b>Anchor tracks</b><span>${r.refs.length || "Optional"}</span></header>
    ${r.refs.map((x, i) => { const t = T(x.id); return `<div class="sb-anchor">${playButton(`b${t.id}`, t.name, "Full track", "sb-small")}<strong title="${esc(t.name)}">${esc(t.name)}</strong><button type="button" class="icon-button sb-small sb-bare" data-act="unref" data-i="${i}" title="Remove from anchors" aria-label="Remove from anchors: ${esc(t.name)}">${icon("x")}</button><select data-role="${i}" aria-label="Role of ${esc(t.name)}" title="Choose what the track does in the set. “Guide only” shapes the character but stays out of the set.">${Object.entries(ROLE).map(([k, n]) => `<option value="${k}" ${k === x.role ? "selected" : ""}>${n}</option>`).join("")}</select></div>`; }).join("") || '<p class="sb-hint">The first anchor sets the starting tempo and character.</p>'}
    ${browseAnchors() ? `<button type="button" class="sb-pick" data-act="step" data-go="recipe">${icon("search")}Find anchors</button>` : searchBox()}
    ${r.refs.length ? setting("Stay close", seg("kinship", [["free", "Loose", "The character can move far from the anchors"], ["mid", "Medium", "The character stays close, with some variety"], ["tight", "Tight", "Choose this to keep one character through the whole set. Fewer tracks will qualify"]], r.kinship, "Stay close to anchors"), "How closely brightness, low end, punch, percussion and width match. The character shifts gradually from one anchor to the next") : ""}</section>
  <section class="sb-field"><header><b>Tempo</b><span>BPM</span></header>
    <div class="sb-tempo-row"><div class="sb-tempo"><label><span></span><input id="bpmFrom" type="number" min="60" max="200" step="0.5" value="${r.bpmFrom}"></label>${icon("arrow-right")}<label><span></span><input id="bpmTo" type="number" min="60" max="200" step="0.5" value="${r.bpmTo}"></label></div>
    ${setting("Tempo tolerance", seg("step", [[2, "±2%"], [3, "±3%"], [5, "±5%"]], r.step, "Tempo tolerance"), "How far a track's tempo may be from the plan. Tracks beyond it are not picked")}</div>
    ${setting("Change", seg("bpmMode", [["even", "Linear", "Tempo moves evenly from the first number to the second, whatever the arc shape"], ["line", "Follow arc", "Tempo follows the arc: the first number at the bottom, the second at the peak, then back down"]], r.bpmMode, "Tempo change"))}</section>
  <section class="sb-field"><header><b>Key</b><span>Camelot</span></header>
    ${setting("Mode", `<div class="segmented" role="group" aria-label="Key">${[["off", "Off", "Key is ignored when picking tracks"], ["auto", "Auto", "Key follows the curve: a rise moves up the Camelot wheel, a fall moves back, a flat curve holds one key. Anchor tracks keep their own keys"], ["range", "Range", "Choose the first and last key. Choose the same one twice to keep the whole set in one key"]].map(([v, n, h]) => `<button type="button" data-act="key" data-v2="${v}" class="${r.key.mode === v ? "active" : ""}" aria-pressed="${r.key.mode === v}" title="${h}">${n}</button>`).join("")}</div>`)}
    ${r.key.mode === "range" ? `<div class="sb-tempo sb-wide">${["from", "to"].map((k) => `<label>${k === "from" ? "Start" : "End"}<select data-keyend="${k}" aria-label="Key ${k === "from" ? "at the start" : "at the end"}">${KEYS.map((x) => `<option ${x === r.key[k] ? "selected" : ""}>${x}</option>`).join("")}</select></label>`).join(icon("arrow-right"))}</div>` : ""}
    ${r.key.mode === "off" ? "" : setting("Key path", keyHint(r))}</section>
  <details class="sb-more" ${S.more ? "open" : ""}><summary>Advanced ${icon("chevron-down")}<span>${r.bars} bars, ${{ 0.5: "curve first", 1: "balanced", 2: "transitions first" }[r.strict]}${r.color === "none" ? "" : `, ${COLORS[r.color].name.toLowerCase()}`}</span></summary>
    <div class="sb-duo">${setting("Transition length, bars", seg("bars", [[8, "8"], [16, "16"], [32, "32"]], r.bars, "Transition length"))}
    ${setting("Also changes", `<select data-key="color" aria-label="Also changes by the end">${Object.entries(COLORS).map(([k, c]) => `<option value="${k}" ${k === r.color ? "selected" : ""}>${c.name}</option>`).join("")}</select>`, "What else shifts gradually by the end of the set")}</div>
    ${setting("Priority", seg("strict", [[0.5, "Curve", "Keeps closer to the shape and accepts more transitions that are only workable"], [1, "Balanced"], [2, "Transitions", "Clean transitions come first, and the shape may drift"]], r.strict, "Priority"))}
  </details>
  ${S.models ? `<section class="sb-example"><div class="sb-row"><b>Coming with models</b>${EX}</div><p>Theme in words: “dry minimal, no vocals” <br><small>CLAP and MuLan</small></p><p>Anchors matched by sound instead of five numbers <br><small>MuQ and MERT</small></p><p>A second curve: energy or mood <br><small>Rhythm Lab classifiers</small></p></section>` : ""}
  </div><div class="sb-foot"><span class="sb-stale" role="status" ${S.stale ? "" : "hidden"}>Recipe changed. Rebuild to apply it.</span><button type="button" class="stage-start-button" data-act="build" ${S.view === "calc" || S.loading || !db.tracks.length ? "disabled" : ""}>${icon("list-music")}${S.set ? "Rebuild set" : "Build set"}</button>${S.set ? `<div class="sb-row sb-version"><button type="button" class="icon-button sb-small" data-act="version" data-v2="-1" ${r.version === 1 || S.view === "calc" ? "disabled" : ""} title="Back to version ${Math.max(1, r.version - 1)}" aria-label="Previous version">${icon("chevron-left")}</button><span>Version ${r.version}</span><button type="button" data-act="version" data-v2="1" ${S.view === "calc" ? "disabled" : ""} title="Build a different set from the same recipe. Anchors and pinned tracks stay.">${icon("dices")}New version</button></div>` : ""}</div>`;
  tempoLabels();
  $("#recipe .sb-body").scrollTop = scroll;
  $("#demo").onchange = (e) => { S.demo = e.target.value; S.query = ""; setView(e.target.value); };
  // Не заменяем поля и кнопку сборки при потере фокуса, иначе первый клик теряется.
  for (const id of ["bpmFrom", "bpmTo", "count"]) {
    const field = $("#" + id);
    field.oninput = field.onchange = (e) => {
      const value = field.valueAsNumber;
      if (e.type === "input" && (!Number.isFinite(value) || value < +field.min || value > +field.max)) return;
      const next = Number.isFinite(value) ? Engine.clamp(id === "count" ? Math.round(value) : value, +field.min, +field.max) : r[id];
      if (e.type === "change") field.value = next;
      if (r[id] === next) return;
      r[id] = next;
      if (id === "count") r.pins = r.pins.filter((p) => p.slot < next);
      S.stale = !!S.set;
      $(".sb-stale").hidden = !S.stale;
      tempoLabels();
      if ($("#key-plan")) $("#key-plan").outerHTML = keyHint(r);
      hero();
      if (!S.set) detail();
      keep();
    };
  }
  $$("#recipe [data-keyend]").forEach((x) => x.onchange = () => { r.key[x.dataset.keyend] = x.value; changed(); });
  $("#recipe details").ontoggle = (e) => { S.more = e.target.open; };
  $$("#recipe [data-role]").forEach((s) => s.onchange = () => { const x = r.refs[s.dataset.role]; if (["start", "end"].includes(s.value)) r.refs.forEach((y) => { if (y.role === s.value) y.role = "in"; }); x.role = s.value; changed(); });
  $("#recipe [data-key=color]").onchange = (e) => { r.color = e.target.value; changed(); };
}
const browseAnchors = () => !S.set && S.view === "empty" && !S.loading && !S.offline && db.tracks.length > 0;
const searchBox = () => `<div class="sb-find">${icon("search")}<input id="find" type="search" placeholder="Search artist or track" value="${esc(S.query)}" aria-label="Find an anchor track" autocomplete="off" aria-controls="found">${browseAnchors() ? "" : '<ul id="found" hidden></ul>'}</div>`;
function found(offset = 0) {
  const q = S.query.trim().toLowerCase(), ul = $("#found"), browse = browseAnchors(), size = 24;
  ul.hidden = !browse && !q; if (ul.hidden) return;
  const selected = new Set(S.recipe.refs.map((x) => x.id));
  const list = db.tracks.filter((t) => !selected.has(t.id) && t.name.toLowerCase().includes(q));
  ul.innerHTML = list.slice(offset, offset + size).map((t) => `<li>
    ${playButton("b" + t.id, t.name, "Full track", "sb-small")}
    <button type="button" data-act="ref" data-id="${t.id}" title="Add anchor · ${esc(t.name)}" aria-label="Add anchor: ${esc(t.name)}">
      <span><strong>${esc(t.t || "Untitled")}</strong><small>${esc(t.a)}</small></span>
      <span class="sb-num">${t.bpm == null ? "—" : num(t.bpm)} <small>BPM</small></span>
      ${browse ? `<span class="sb-num">${esc(t.key || "—")}</span><span class="sb-num">${t.dur ? mmss(t.dur) : "—"}</span>` : ""}
      ${icon("plus")}
    </button></li>`).join("") || '<li class="sb-hint">No matching tracks</li>';
  if (list.length > size) ul.insertAdjacentHTML("beforeend", `<li class="sb-pages"><button type="button" class="sb-small" data-offset="${offset - size}" aria-label="Previous tracks" ${offset ? "" : "disabled"}>${icon("chevron-left")}</button>
    ${offset + 1}–${Math.min(offset + size, list.length)} of ${list.length}
    <button type="button" class="sb-small" data-offset="${offset + size}" aria-label="Next tracks" ${offset + size >= list.length ? "disabled" : ""}>${icon("chevron-right")}</button></li>`);
}
function bindSearch() {
  const inp = $("#find"), ul = $("#found");
  const update = (offset = 0) => {
    S.query = inp.value; found(offset); Player.sync();
    (browseAnchors() ? ul.parentNode : ul).scrollTop = 0;
  };
  inp.oninput = () => update();
  if (browseAnchors()) found();
  else inp.onfocus = () => update();
  ul.onclick = (e) => {
    const b = e.target.closest("[data-offset]");
    if (b) { update(+b.dataset.offset); $("button", ul)?.focus(); }
  };
  inp.onkeydown = (e) => {
    if (e.key === "Escape") { inp.value = ""; update(); }
    if (e.key === "ArrowDown") { e.preventDefault(); $('[data-act="ref"]', ul)?.focus(); }
  };
}

/* ---------- лента сета ---------- */
/* Где какой трек стоит на времени сета: он звучит от своей точки входа до конца сведения со следующим. */
function timeline() {
  const items = S.set.items, rows = []; let at = 0;
  items.forEach((id, i) => {
    const t = T(id), prev = rows[i - 1], next = i < items.length - 1 ? seamOf(i) : null, into = i ? seamOf(i - 1).into ?? t.start : t.start;
    if (prev) at = prev.at + prev.out - prev.into;
    const out = Math.max(into + 40, next?.from ?? (next ? t.end - 30 : t.end)), tail = next ? next.seconds ?? 30 : 0;
    rows.push({ t, i, at, into, out, tail, head: prev ? prev.tail : 0 });
  });
  const last = rows[rows.length - 1];
  return { rows, total: last.at + last.out - last.into };
}
/* Градиент линии от бирюзы к синему; в тёмной теме его берут styles.css. Координаты свои: у ровной арки нет высоты. */
const neonStroke = (id, x1, x2) => `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" x2="${x2}"><stop style="stop-color:var(--brand-start)"/><stop offset="1" style="stop-color:var(--signal)"/></linearGradient></defs>`;
/* Неон арки: бирюза, синий и фиолетовый медленно текут вдоль линии. Сдвиг начала держит ход при перерисовке. */
const arcStroke = (x, w) => `<defs><linearGradient id="arc-stroke" gradientUnits="userSpaceOnUse" spreadMethod="reflect" x1="${x}" x2="${x + w / 2}"><stop style="stop-color:var(--brand-start)"/><stop offset=".5" style="stop-color:var(--signal)"/><stop offset="1" style="stop-color:var(--arc-violet)"/>${matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : `<animateTransform attributeName="gradientTransform" type="translate" from="0" to="${w}" dur="9s" begin="-${((performance.now() / 1000) % 9).toFixed(2)}s" repeatCount="indefinite"/>`}</linearGradient></defs>`;
function hero() {
  const el = $("#hero"), set = S.set, r = S.recipe, show = set && set.items.length === r.count && S.view !== "calc", n = r.count, line = show ? timeline() : null, tally = { good: 0, ok: 0, unsure: 0, bad: 0 };
  if (show) for (let i = 0; i < n - 1; i++) tally[seamOf(i).verdict]++;
  const known = show ? set.items.map((id) => T(id).bpm).filter(Boolean) : [];
  el.innerHTML = `<div class="sb-hero-head"><div class="sb-stats">
    ${show ? `<span class="sb-stat"><b>${n}</b> tracks</span><span class="sb-stat"><b>${mmss(line.total)}</b> min</span><span class="sb-stat"><b>${known.length ? Math.round(known[0]) + " → " + Math.round(known.at(-1)) : "—"}</b> BPM</span>
    <span class="sb-tally">${Object.entries(tally).filter(([, c]) => c).map(([k, c]) => `<span data-v="${k}" title="${VERDICT[k][1]}" aria-label="${c} · ${VERDICT[k][1]}">${icon(VERDICT[k][0])}${c}</span>`).join("")}</span>` :
    `<span class="sb-stat"><b>${n}</b> tracks</span><span class="sb-stat">${S.loading ? "Reading library…" : S.offline ? "Library unavailable" : `<b>${db.tracks.length.toLocaleString("en")}</b> of ${db.total.toLocaleString("en")} analyzed with SONARA`}</span>`}
    </div><div class="sb-legend">${show ? `<span data-mark="loud" title="How loud each track is within your library, 0 to 100"><svg viewBox="0 0 16 10"><circle class="sb-loud" cx="8" cy="5" r="4.5"/></svg>Loudness</span><span data-mark="ons" title="How often sounds start in each track, 0 to 100 within your library"><svg viewBox="0 0 16 10"><rect class="sb-ons" x="5" y="2" width="6" height="6" transform="rotate(45 8 5)"/></svg>Onset density</span>` : ""}<span data-mark="target" title="Your arc: where loudness and onset density should land. Drag its points to change it"><svg viewBox="0 0 16 10"><path class="sb-target" d="M0,5 H16"/></svg>Target</span><span data-mark="tempo" title="Planned tempo of each slot. Its scale is on the right"><svg viewBox="0 0 16 10"><path class="sb-tempo-line" d="M0,5 H16"/></svg>Tempo, BPM</span>${show && S.models ? '<span><svg viewBox="0 0 16 10"><path class="sb-example-line" d="M0,5 H16"/></svg>Energy · example</span>' : ""}</div>
    <div class="sb-steps" id="steps" role="group" aria-label="Steps to a finished set"></div>${modes()}</div><div id="chart"></div>`;
  steps();
  const compact = matchMedia("(min-width: 1241px) and (max-height: 780px)").matches;
  const box = $("#chart"), W = Math.max(n * 21 + 30, box.clientWidth), H = compact ? 120 : 214, base = H - (compact ? 8 : 11);
  const L = 28, R = 32, w = W - L - R, top = compact ? 12 : 22, tall = compact ? 44 : 84, mid = compact ? 79 : 152, half = compact ? 16 : 29, y = (v) => top + ((100 - v) / 100) * tall;
  const X = show ? (s) => L + (s / line.total) * w : null, cx = Array.from({ length: n }, (_, i) => { if (!show) return L + (w / n) * (i + 0.5); const q = line.rows[i]; return (X(q.at + q.head) + X(q.at + q.out - q.into)) / 2; });
  const at = (f) => { const i = Math.min(n - 2, Math.floor(f)); return cx[i] + (cx[i + 1] - cx[i]) * (f - i); }, tx = (k) => at((k / (r.points.length - 1)) * (n - 1)), slots = Engine.plan(db, r);
  let s = `<svg class="ribbon" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Set timeline: tracks, transitions and the arc curve">${arcStroke(L, w)}`;
  for (const v of [0, 50, 100]) s += `<line class="sb-gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  s += `<path class="sb-band" d="M${r.points.map((v, k) => `${tx(k)},${y(Math.min(100, v + 12))}`).join(" L")} L${r.points.map((v, k) => `${tx(k)},${y(Math.max(0, v - 12))}`).reverse().join(" L")} Z"/>`;
  // Темп по плану на своей шкале справа: внизу наименьший, вверху наибольший.
  const bpms = slots.map((q) => q.bpm), slow = Math.min(...bpms), fast = Math.max(...bpms), beat = (v) => y(fast > slow ? ((v - slow) / (fast - slow)) * 100 : 50);
  for (const v of new Set([slow, fast])) s += `<text x="${W}" y="${beat(v) + 4}" text-anchor="end">${+v.toFixed(1)}</text>`;
  s += `<path class="sb-tempo-line" d="M${slots.map((q, i) => `${cx[i]},${beat(q.bpm)}`).join(" L")}"/>`;
  if (show) {
    for (const q of line.rows) {
      const { t, i } = q, x0 = X(q.at), x1 = X(q.at + q.out - q.into + q.tail), on = S.tab !== "seam" && S.slot === i, name = `${i + 1}. ${esc(t.name)}`;
      s += `<rect class="sb-col ${on ? "on" : ""} ${Player.clip === "b" + t.id && !Player.audio.paused ? "playing" : ""}" x="${X(q.at + q.head)}" y="2" width="${Math.max(4, X(q.at + q.out - q.into) - X(q.at + q.head))}" height="${H - 4}" data-act="track" data-i="${i}" tabindex="0" role="button" aria-label="${name}" aria-pressed="${on}"><title>${name}${t.bpm == null ? "\nNo SONARA data" : `\n${num(t.bpm)} BPM. Louder than ${t.pct.lufs}% of the library, onset density higher than ${t.pct.ons}%`}</title></rect>`;
      if (!t.lc.length) s += `<rect class="empty" x="${x0}" y="${mid - 14}" width="${x1 - x0}" height="28" rx="6"/>`;
      else {
        // Высота: настоящий ход громкости трека. Наложения: первый стихает, второй входит.
        let p = "";
        for (let x = x0; x < x1; x += 3) {
          const sec = ((x - L) / w) * line.total - q.at, level = Engine.clamp((Engine.loud(t, q.into + sec) - t.lufs + 15) / 17, 0.04, 1), fade = Math.min(1, q.head ? (sec / q.head) * 1.4 + 0.12 : 1, q.tail ? ((q.out - q.into + q.tail - sec) / q.tail) * 1.4 + 0.05 : 1), h = Math.max(1, level * Math.max(0.05, fade) * half * (0.62 + 0.38 * (t.pct.lufs / 100)));
          p += `M${x.toFixed(1)},${(mid - h).toFixed(1)}h2v${(h * 2).toFixed(1)}h-2z`;
        }
        s += `<path class="wave-${i % 2 ? "b" : "a"}" d="${p}"/>`;
      }
    }
    line.rows.forEach(({ t, i }) => {
      if (t.bpm == null) s += `<text class="num" x="${cx[i]}" y="${y(slots[i].line) + 4}" text-anchor="middle">?</text>`;
      else { const a = y(t.pct.lufs), b = y(t.pct.ons); s += `<line class="sb-stem" x1="${cx[i]}" x2="${cx[i]}" y1="${a}" y2="${b}"/><circle class="sb-loud" cx="${cx[i]}" cy="${a}" r="8.5"/><rect class="sb-ons" x="${cx[i] - 4.5}" y="${b - 4.5}" width="9" height="9" transform="rotate(45 ${cx[i]} ${b})"/>`; }
      s += `<text x="${cx[i]}" y="${base}" text-anchor="middle"><tspan class="num">${i + 1}</tspan>${w / n > 62 ? `<tspan dx="6">${t.bpm == null ? "—" : Math.round(t.bpm)}${set.keys && t.key ? ` · ${t.key}` : ""}</tspan>` : ""}</text>`;
    });
  } else {
    s += `<text x="${L - 6}" y="${mid + 4}" text-anchor="end">#</text><text x="${L - 3}" y="${base}" text-anchor="end">BPM</text>`;
    slots.forEach((q, i) => {
      s += `<g class="slot ${i % 2 ? "b" : "a"}"><rect x="${cx[i] - w/n/2 + 3}" y="${mid - 17}" width="${w/n - 6}" height="34" rx="5"/>
        <text class="num" x="${cx[i]}" y="${mid + 4}" text-anchor="middle">${i + 1}</text><text x="${cx[i]}" y="${base}" text-anchor="middle">${w / n < 40 ? Math.round(q.bpm) : num(q.bpm)}</text></g>`;
    });
  }
  const arc = () => `M${r.points.map((v, k) => `${tx(k)},${y(v)}`).join(" L")}`;
  s += `<path class="sb-glow" d="${arc()}"/><path class="sb-target" d="${arc()}"/>`;
  if (S.models && show) s += `<path class="sb-example-line" d="M${set.items.map((id, i) => `${cx[i]},${y(Engine.clamp(slots[i].line + fake(id, 1, -16, 16), 4, 96))}`).join(" L")}"/>`;
  r.points.forEach((v, k) => { s += `<circle class="sb-handle" tabindex="0" role="slider" aria-orientation="vertical" aria-label="Curve point ${k + 1}" aria-valuemin="5" aria-valuemax="95" aria-valuenow="${Math.round(v)}" data-h="${k}" cx="${tx(k)}" cy="${y(v)}" r="7"><title>${Math.round(v)}: drag up or down</title></circle>`; });
  if (show) for (let i = 0; i < n - 1; i++) { const q = seamOf(i), on = S.tab === "seam" && S.seam === i, b = line.rows[i + 1]; s += `<g class="sb-seammark ${on ? "on" : ""}" data-v="${q.verdict}" data-act="seam" data-i="${i}" tabindex="0" role="button" aria-pressed="${on}" aria-label="Transition ${i + 1} to ${i + 2}: ${VERDICT[q.verdict][1]}" transform="translate(${X(b.at + b.head / 2)} ${mid})"><title>Transition ${i + 1} → ${i + 2}: ${VERDICT[q.verdict][1]}</title><circle r="10"/><svg x="-6" y="-6" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${window.ICONS[VERDICT[q.verdict][0]]}</svg></g>`; }
  box.innerHTML = s + "</svg>";
  $$(".sb-handle", box).forEach((h) => {
    const k = +h.dataset.h, put = (v) => { r.points[k] = Engine.clamp(Math.round(v), 5, 95); r.shape = "own"; };
    h.onpointerdown = (e) => {
      e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId); const rect = $("svg", box).getBoundingClientRect(), scale = H / rect.height;
      const move = (ev) => { put(100 - (((ev.clientY - rect.top) * scale - top) / tall) * 100); h.setAttribute("cy", y(r.points[k])); $$(".sb-target, .sb-glow", box).forEach((p) => p.setAttribute("d", arc())); };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); changed(); };
      addEventListener("pointermove", move); addEventListener("pointerup", up); h.onpointercancel = up;
    };
    h.onkeydown = (e) => { const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!step) return; e.preventDefault(); put(r.points[k] + step * (e.shiftKey ? 5 : 1)); changed(); $(`[data-h="${k}"]`)?.focus(); };
  });
}
/* ---------- сет ---------- */
/* Название — span, а не button: текст внутри кнопки нельзя выделить мышью. */
function card(id, i) {
  const t = T(id), set = S.set, plan = set.slots[i], fixed = set.fixed.includes(i), taken = S.taken.has(id), on = S.tab !== "seam" && S.slot === i;
  const chips = [];
  if (t.example) chips.push(EX);
  if (fixed) chips.push(`<span class="sb-chip accent">${icon("pin")}${set.recipe.refs.some((x) => x.id === id) ? "anchor" : "pinned"}</span>`);
  if (t.bpm == null) chips.push(`<span class="sb-chip warn">${icon("triangle-alert")}no SONARA analysis</span>`);
  else {
    const off = Math.max(Math.abs(t.pct.lufs - plan.line), Math.abs(t.pct.ons - plan.line));
    chips.push(off <= Engine.T.line ? '<span class="sb-chip">on curve</span>' : `<span class="sb-chip warn">${Math.ceil(off)} off curve</span>`);
    if (t.p05 < 0) chips.push('<span class="sb-chip warn" title="Channel correlation drops below zero in the lowest 5% of frames">check in mono</span>');
  }
  if (S.models && !t.example) chips.push(`<span class="sb-chip example" title="Example, not real data">${fake(id, 2, 0, 1) > 0.6 ? "vocals" : "no vocals"} · example</span>`);
  const cues = []; if (i && t.lc.length) cues.push(seamOf(i - 1).into ?? 0); if (i < set.items.length - 1 && t.lc.length) cues.push(seamOf(i).from ?? t.end);
  return `<div class="sb-card ${i % 2 ? "b" : "a"} ${on ? "on" : ""}" data-act="track" data-i="${i}"><span class="idx">${i + 1}</span>${t.example ? `<button type="button" class="icon-button sb-play" disabled title="Example, no audio file">${icon("play", "fill")}</button>` : playButton(`b${id}`, t.name, "Full track")}
  <span role="button" tabindex="0" class="ttl" data-act="track" data-i="${i}" aria-pressed="${on}" title="${esc(t.name)}"><strong>${esc(t.name)}</strong><span class="sb-chips">${chips.join("")}</span></span>${spark(t, cues)}<span class="sb-bpm">${t.bpm == null ? "—" : t.bpm.toFixed(0)}<small>BPM</small></span>
  <div class="sb-acts"><button type="button" class="icon-button sb-small sb-bare quiet" data-act="pin" data-i="${i}" title="${fixed ? "Unpin this slot" : "Pin the track to this slot"}" aria-label="${fixed ? "Unpin" : "Pin"}: ${esc(t.name)}">${icon(fixed ? "pin-off" : "pin")}</button><button type="button" class="icon-button sb-small sb-bare quiet" data-act="ban" data-i="${i}" title="Exclude from this set" aria-label="Exclude: ${esc(t.name)}">${icon("ban")}</button>
  <button type="button" class="icon-button sb-small ${taken ? "active" : ""}" data-act="take" data-id="${id}" ${t.example || !Host.embedded ? "disabled" : ""} title="${taken ? "Remove from the current set" : "Add to the current set"}" aria-pressed="${taken}" aria-label="Current set: ${esc(t.name)}">${icon(taken ? "check" : "plus")}</button></div></div>`;
}
function link(i) {
  const q = seamOf(i), on = S.tab === "seam" && S.seam === i, v = (k) => q.checks.find((c) => c.key === k)?.value;
  const h = S.heard[markKey(i)];
  return `<button type="button" class="sb-link ${on ? "on" : ""}" data-v="${q.verdict}" aria-pressed="${on}" data-act="seam" data-i="${i}">${icon(VERDICT[q.verdict][0])}<span data-v="${q.verdict}">${VERDICT[q.verdict][1]}</span><span>${q.missing ? "not enough data to judge" : `tempo ${v("tempo")}, loudness ${v("shape")}`}${S.set.keys && T(q.a).key && T(q.b).key ? `, ${T(q.a).key} → ${T(q.b).key}` : ""}</span>${h ? `<span class="sb-chip ${h === "yes" ? "accent" : "warn"}">${h === "yes" ? "approved by ear" : "rejected by ear"}</span>` : ""}</button>`;
}
function progress() { const p = $("#progress"); if (!p) return; $("progress", p).value = S.progress.slot; $("progress", p).max = S.progress.of; $("strong", p).textContent = stage(); }
const stage = () => (S.progress.read ? "Reading tracks from the database" : `Slot ${S.progress.slot} of ${S.progress.of}`);
function setPanel() {
  const el = $("#set"), keep = $("#set .sb-body")?.scrollTop || 0, set = S.set;
  const tracks = inSet(), added = tracks.filter((id) => S.taken.has(id)).length;
  let body = "";
  if (S.view === "error") body += `<div class="sb-alert error" role="alert"><strong>The set was not built</strong>${esc(S.error)}<div class="sb-row"><button type="button" data-act="widen">Try 124–128 BPM</button><button type="button" data-act="reset">Start over</button></div></div>`;
  if (S.offline) body += `<div class="sb-alert error" role="alert"><strong>Could not reach the library</strong>${esc(S.offline)}<div class="sb-row"><button type="button" data-act="retry">Retry</button></div></div>`;
  if (S.unsaved) body += `<div class="sb-alert error" role="alert"><strong>The set or your marks are not saved</strong>${esc(S.unsaved)}</div>`;
  if (S.gone) body += `<div class="sb-alert"><strong>These tracks are no longer in the database</strong>${esc(S.gone)}. They have been removed from the recipe. Rebuild the set.</div>`;
  if (S.view === "nodata") body += `<div class="sb-alert"><strong>One track has no SONARA analysis ${EX}</strong>Slot 7 is pinned, but there is no data to check the curve and two transitions. Run SONARA in LIBRARY, panel 1, or remove the track. The rest of the set works.</div>`;
  if (S.demo === "low" && S.view === "ready") body += `<div class="sb-alert"><strong>Last transition: low confidence</strong>“${esc(T(S.set.items[S.set.items.length - 1]).name)}” has few steady beats at the start. The tempo is known, but there is little to mix by.</div>`;
  if (S.view === "calc") body += `<div class="sb-progress" id="progress" role="status">${icon("loader-circle", "sb-spin")}<strong>${stage()}</strong><progress max="${S.progress.of}" value="${S.progress.slot}"></progress><p class="sb-hint">Checking tempo, curve, character and the transition from the previous track for every slot.</p><div><button type="button" data-act="stop">Stop</button></div></div>`;
  else if (S.loading) body += `<div class="sb-progress" role="status">${icon("loader-circle", "sb-spin")}<strong>Reading the library</strong></div>`;
  else if (!set && !S.offline && !db.tracks.length) body += `<div class="empty-state"><strong>No tracks to choose from yet</strong><span>None of the ${db.total} tracks in this database has a SONARA analysis. Run SONARA in LIBRARY, panel 1, and tracks will appear here as they are analyzed.</span><button type="button" data-act="retry">Check again</button></div>`;
  else if (browseAnchors()) body += '<ul id="found" class="sb-library"></ul>';
  else if (set) {
    body += set.items.map((id, i) => card(id, i) + (i < set.items.length - 1 ? link(i) : "")).join("");
    const todo = set.items.slice(1).map((_, i) => i).filter((i) => seamOf(i).verdict !== "good" && !S.heard[markKey(i)]);
    body += `<div class="sb-done" id="done"><div class="sb-row"><button type="button" class="stage-start-button" data-act="takeall" ${Host.embedded && added < tracks.length ? "" : "disabled"}>${icon(added === tracks.length ? "check" : "plus")}${added === tracks.length ? "All tracks added" : "Add all to the current set"}</button><span class="sb-hint">${added} of ${tracks.length} added. ${Host.embedded ? "To save the set, open LIBRARY and the EXPORT tab." : "To add tracks, open the SET BUILDER tab in DJTS."}</span></div>${todo.length ? `<p class="sb-hint">Listen to these transitions before exporting: ${todo.map((i) => `${i + 1}→${i + 2}`).join(", ")}.</p>` : ""}</div>`;
  }
  el.innerHTML = `<div class="panel-title">${icon("list-music")}<h2>${browseAnchors() ? "Library" : "Tracks and transitions"}</h2>
    ${browseAnchors() ? `<button type="button" class="sb-try" data-act="example">${icon("dices")}Try example</button>` : set && S.view !== "calc" ? `<span class="sb-aside">${added} / ${tracks.length} added</span>` : ""}</div>
    ${browseAnchors() ? `${searchBox()}<p class="sb-hint sb-library-hint" role="status">${S.recipe.refs.length ? `Anchors in recipe · ${S.recipe.refs.length}. ` : ""}Listen first or use + to add an optional anchor.</p>` : ""}
    <div class="sb-body">${body}</div>`;
  bindSearch();
  $("#set .sb-body").scrollTop = S.view === "error" || S.view === "calc" ? 0 : keep;
}

/* ---------- разбор трека ---------- */
const AXES = [["cent", "Brightness", (t) => `${Math.round(t.cent)} Hz`], ["crestF", "Punch", (t) => `${num(t.crestF)} dB`], ["perc", "Percussion", (t) => `${Math.round(t.perc * 100)}%`], ["bass", "Low end", (t) => `${signed(t.bass)} dB`], ["side", "Width", (t) => `${num(t.side * 100)}%`]];
/* Тусклый знак у заголовка схемы: как её читать. Системная подсказка сама узкой не бывает, поэтому строки по 40 знаков переносятся здесь. */
const about = (text) => `<span class="sb-about" role="img" tabindex="0" aria-label="${text}" title="${text.replace(/(.{1,40})(?: |$)/g, "$1\n").trim()}">${icon("circle-alert")}</span>`;
function radar(t, goal) {
  const P = (i, v) => { const a = (i / 5) * 2 * Math.PI - Math.PI / 2, r = 8 + (v / 100) * 62; return `${(105 + Math.cos(a) * r).toFixed(1)},${(88 + Math.sin(a) * r).toFixed(1)}`; }, poly = (f, c) => `<polygon class="${c}" points="${AXES.map(([k], i) => P(i, f(k))).join(" ")}"/>`, full = AXES.every(([k]) => goal[k] != null);
  const complete = AXES.every(([k]) => t.pct[k] != null);
  return `<div class="sb-radar">${complete ? `<svg viewBox="-14 4 238 148" role="img" aria-label="Track character against the target for this slot: ${AXES.map(([, n, f]) => `${n} ${f(t)}`).join(", ")}">${neonStroke("radar-stroke", 20, 190)}${[25, 50, 75, 100].map((v) => poly(() => v, "ring")).join("")}${poly((k) => t.pct[k], "me")}${full ? poly((k) => goal[k], "goal") : ""}${AXES.map(([k, n, f], i) => { const right = i < 3, [x, y] = P(i, i === 1 || i === 4 ? 122 : 100).split(",").map(Number), at = x + (i === 2 ? 10 : i === 3 ? -10 : 0), two = `x="${at}" dy="10.5"`; return `<text text-anchor="${i ? (right ? "start" : "end") : "middle"}"><title>Library position: ${t.pct[k]} of 100</title><tspan x="${at}" y="${i ? (i === 1 || i === 4 ? y : y - 6) : y - 5}">${n}</tspan><tspan class="value" ${i ? two : 'dx="4"'}>${f(t)}</tspan></text>`; }).join("")}</svg>` : `<p class="sb-hint">Some measurements are missing. Only available values are shown.</p><dl>${AXES.map(([k, n, f]) => `<div title="${t.pct[k] == null ? "No data" : `Library position: ${t.pct[k]} of 100`}"><dt>${n}</dt><dd>${t[k] == null ? "—" : f(t)}</dd></div>`).join("")}</dl>`}</div>`;
}
/* Размах, как его считает SONARA: 10–95% трёхсекундных окон, без тех, что тише среднего на 20 LU. */
function loudSpan(t) {
  const v = t.lc.map((x) => x / 10).filter((x) => x > -70); if (!v.length) return null;
  const gate = 10 * Math.log10(v.reduce((s, x) => s + 10 ** (x / 10), 0) / v.length) - 20, kept = v.filter((x) => x >= gate).sort((a, b) => a - b);
  return [0.1, 0.95].map((q) => kept[Math.round(q * (kept.length - 1))]);
}
/* Циферблат громкости, от −24 до +3 дБ. Пиковые LUFS повторяют средний (0,91–0,96), поэтому их здесь нет. */
function loudness(t) {
  const at = (v, r) => { const a = ((Engine.clamp(v, -24, 3) + 24) / 27 * 270 - 225) * Math.PI / 180; return `${(85 + Math.cos(a) * r).toFixed(1)},${(84 + Math.sin(a) * r).toFixed(1)}`; };
  const arc = (c, a, b) => `<path class="${c}" d="M${at(a, 58)} A58,58 0 ${+(b - a > 18)} 1 ${at(b, 58)}"/>`, mark = (c, v, r1, r2) => `<path class="${c}" d="M${at(v, r1)} L${at(v, r2)}"/>`;
  const place = (k) => (t.pct[k] == null ? "" : `. Library position: ${t.pct[k]} of 100`), span = loudSpan(t), lufs = num(t.lufs), range = t.lra == null ? "—" : `${num(t.lra)} LU`, peak = t.tp == null ? "—" : `${signed(t.tp)} dBTP`;
  const label = (x, n, v, hint) => `<text text-anchor="middle"><title>${hint}</title><tspan x="${x}" y="141">${n}</tspan><tspan class="value" x="${x}" dy="10.5">${v}</tspan></text>`;
  return `<div class="sb-radar sb-dial"><svg viewBox="0 4 170 148" role="img" aria-label="Average ${lufs} LUFS, range ${range}, peak ${peak}">${neonStroke("dial-stroke", 20, 150)}${arc("scale", -24, 3)}${arc("over", 0, 3)}${span ? arc("span", ...span) : ""}
    ${[-24, -21, -18, -15, -12, -9, -6, -3, 0, 3].map((v) => mark("tick", v, 48, 51)).join("")}${mark("average", t.lufs, 51, 65)}${t.tp == null ? "" : mark(t.tp > 0 ? "peak hot" : "peak", t.tp, 52, 64)}
    ${[-24, -12, 0].map((v) => { const [x, y] = at(v, 40).split(","); return `<text class="mark" x="${x}" y="${+y + 2.5}" text-anchor="middle">${String(v).replace("-", "−")}</text>`; }).join("")}
    <text text-anchor="middle"><title>Average over the track${place("lufs")}</title><tspan class="value big" x="85" y="88">${lufs}</tspan><tspan x="85" dy="11">LUFS</tspan></text>
    ${label(58, "Range", range, `The colored arc: gap between quiet and loud parts. Short: the track runs evenly. Long: a deep break or a long build-up${place("lra")}`)}${label(114, "Peak", peak, `The highest true peak. Above 0 it may distort on playback: leave headroom${place("tp")}`)}</svg></div>`;
}
/* Тональность стоит рядом с BPM, ходы от соседа и к соседу — в её подсказке. */
function keyChip(t, i) {
  if (!t.key) return "";
  const near = (from, to, word) => (from?.key && to?.key ? `. ${word} ${from.key} → ${to.key}: ${keyMove(from.key, to.key)}` : "");
  return ` <b class="sb-key" data-key="${t.key}" title="Camelot key${near(T(S.set.items[i - 1]), t, "In")}${near(t, T(S.set.items[i + 1]), "Out")}">${t.key}</b>`;
}
/* Жанры MAEST только показываются: в подборе они не участвуют. Пустой ответ не запоминается — анализ могли запустить позже. */
const GENRES = new Map();
const genreBars = (list) => list.map((g) => { const name = esc(g.genre_name.split("---").pop().replace(/_/g, " ").trim()), sure = Math.round(g.score * 100); return `<div title="How sure the model is that this is ${name}. The numbers need not add up to 100"><span>${name}</span><b>${sure}%</b><i aria-hidden="true">${Array.from({ length: 20 }, (_, k) => `<u${k < Math.round(sure / 5) ? ' class="on"' : ""}></u>`).join("")}</i></div>`; }).join("") || '<p class="sb-hint">Not analyzed yet</p>';
function genres(t) {
  const known = GENRES.get(t.uuid);
  if (!known && !t.example) api("/api/set/tracks", { catalog_uuid: Library.catalog, tracks: { [t.id]: t.uuid } }).then((r) => r.json()).then(([row]) => {
    if (row.maest_genres.length) GENRES.set(t.uuid, row.maest_genres);
    return genreBars(row.maest_genres);
  }).catch(() => '<p class="sb-hint">Could not load genres</p>').then((html) => { const el = $("#genres"); if (el?.dataset.uuid === t.uuid) el.innerHTML = html; });
  return `<h3>Genres</h3><div class="sb-genres" id="genres" data-uuid="${esc(t.uuid)}">${known || t.example ? genreBars(known || []) : ""}</div>`;
}
function trackTab() {
  const set = S.set, i = S.slot, id = set.items[i], t = T(id);
  if (t.bpm == null) return `<div class="sb-head"><span></span><strong>${esc(t.name)} ${EX}</strong></div><div class="empty-state" style="margin-top:12px"><strong>Nothing to explain</strong><span>This track has no SONARA data. The builder does not fill in averages.</span></div>`;
  const need = Library.missing(Engine.whyIds(db, set, i));
  if (need.length && S.offline) return '<p class="sb-hint">Retry the library connection to compare tracks.</p>';
  if (need.length) { Library.curves(need).then(() => { if (S.set === set) detail(); }, (e) => { S.offline = e.message; render(); }); return `<div class="sb-progress" role="status">${icon("loader-circle", "sb-spin")}<strong>Comparing with other tracks</strong></div>`; }
  const w = Engine.why(db, set, i), s = w.slot, anchor = set.recipe.refs.find((x) => x.id === id), li = (v, tx) => `<li><span data-v="${v}">${icon(v === "good" ? "check" : "info")}</span><span>${tx}</span></li>`;
  const nb = [i ? i - 1 : null, i < set.items.length - 1 ? i : null].filter((x) => x != null).map((k) => seamOf(k).verdict), clean = nb.every((v) => v === "good");
  const lineOk = w.line <= Engine.T.line;
  const head = `<div class="sb-head">${playButton(`b${id}`, t.name, "Full track")}<strong>${esc(t.name)}<small>Slot ${i + 1} · ${mmss(t.dur)} · ${t.x.toUpperCase()} · ${num(t.bpm)} BPM${keyChip(t, i)}</small></strong></div>`;
  if (S.tab === "alts") return `${head}
  <h3 title="How many library tracks still fit this slot after each condition">Candidates</h3><div class="sb-funnel">${w.funnel.map(([n, c]) => `<div><span>${n}</span><span><i style="width:${Math.max(0.5, (c / w.funnel[0][1]) * 100)}%"></i></span><b>${c}</b></div>`).join("")}</div>
  <h3>Replace with <small>two icons: transition in and transition out</small></h3>${anchor ? '<p class="sb-hint">This track is an anchor, so it keeps its place. Unpin it on its card to let the builder choose.</p>' : w.alternatives.map((a) => `<div class="sb-alt">${playButton(`b${a.id}`, T(a.id).name, "Full track", "sb-small")}<span title="${esc(T(a.id).name)}">${esc(T(a.id).name)}</span><em><b data-v="${a.a}" title="${VERDICT[a.a][1]}">${icon(VERDICT[a.a][0])}</b><b data-v="${a.b}" title="${VERDICT[a.b][1]}">${icon(VERDICT[a.b][0])}</b></em><button type="button" data-act="swap" data-id="${a.id}">Use</button></div>`).join("") || '<p class="sb-hint">No other track fits the tempo here. Raise the tempo tolerance or change BPM.</p>'}`;
  return `<div class="sb-first">${head}
  <h3>Why this track</h3><ul class="sb-why" style="margin-top:0">
  ${anchor ? li("good", `This is your anchor track: “${ROLE[anchor.role].toLowerCase()}”.`) : w.pinned ? li("good", "You pinned it to this slot.") : ""}
  ${li(lineOk ? "good" : "ok", `The curve calls for ${Math.round(s.line)} here. Loudness ${t.pct.lufs}, onset density ${t.pct.ons}: ${lineOk ? "both are on target." : `off by ${Math.ceil(w.line)}.${w.pinned ? "" : ` Nothing closer to the curve had clean transitions${set.keys ? " and a compatible key" : ""}.`}`}`)}
  ${set.recipe.refs.length ? li(w.kin <= Engine.T.kin ? "good" : "ok", anchor && set.recipe.refs.length === 1 ? "It sets the character itself." : `Closer in character to the target for this slot than ${w.kinRank}% of the library.`) : ""}
  ${li(w.tempo <= set.recipe.step ? "good" : "ok", `Tempo ${num(t.bpm)}, planned ${num(s.bpm)}.`)}
  ${set.keys ? li(w.jump == null || w.jump <= 1 ? "good" : "ok", i ? `Key ${w.prevKey} → ${t.key}: ${keyMove(w.prevKey, t.key)}. Planned here: ${w.want}.` : `Key ${t.key}: the whole set starts from it.`) : ""}
  ${li(clean ? "good" : "ok", clean ? "The transitions on both sides are good." : "A transition next to this track needs checking: open the “Transition” tab.")}
  ${t.p05 < 0 ? li("ok", `Out of phase in places (${num(t.p05, 2)}): check it in mono.`) : ""}</ul>
  ${S.models ? `<div class="sb-example" style="margin-top:12px"><div class="sb-row"><b>What models will add</b>${EX}</div><p>Sound: similarity to the anchor ${num(fake(id, 3, 0.62, 0.9), 2)} <small>MuQ</small></p><p>Style: Minimal ${Math.round(fake(id, 4, 40, 80))}%, Tech House ${Math.round(fake(id, 5, 8, 18))}% <small>MAEST</small></p><p>Energy ${num(fake(id, 6, 0.4, 0.9), 2)}, danceability ${num(fake(id, 7, 0.5, 0.95), 2)} <small>Rhythm Lab</small></p><p>This does not change the track order: no models are connected.</p></div>` : ""}
  <div class="sb-figures"><div><h3>Character ${about(`How the track sounds. The farther a corner from the center, the higher the track stands in your library.${AXES.every(([k]) => s.kin[k] != null && t.pct[k] != null) ? " The dashed line is the sound this slot needs, taken from your anchor tracks." : ""}`)}</h3>${radar(t, s.kin)}</div><div><h3>Loudness ${about(`How loud the track is. The number and the light mark are the average. The colored arc runs from quiet to loud parts: a long one means a deep break or a long build-up. The last mark is the peak, amber above 0, where playback may distort.`)}</h3>${loudness(t)}</div></div>
  ${genres(t)}</div>`;
}

/* ---------- разбор стыка ---------- */

const PART = { intro: "Intro", drop: "Drop", breakdown: "Breakdown", outro: "Outro" };
function seamChart(q, a, b) {
  const W = Math.max(270, Math.min(800, $("#detail").clientWidth - 30)), pre = 14, post = 14, L = 34, R = 4, w = W - L - R, X = (s) => L + ((s + pre) / (q.seconds + pre + post)) * w, rate = q.tempo.ratio, lane = 78, own = S.scale === "own";
  const lo = own ? -15 : -30, hi = own ? 4 : -4, y0 = [40, 40 + lane + 46], Y = (v, k) => y0[k] + lane - ((Engine.clamp(v, lo, hi) - lo) / (hi - lo)) * lane;
  const H = y0[1] + lane + 38;
  let s = `<svg class="sb-seamsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="End of the first track and start of the second: sections, loudness, onsets and bars"><rect class="over" x="${X(0)}" y="${y0[0] - 12}" width="${X(q.seconds) - X(0)}" height="${H - y0[0] - 10}"/>`;
  [[a, "var(--deck-a)", (x) => q.from + x, 0], [b, "var(--deck-b)", (x) => q.into + x * rate, 1]].forEach(([t, color, at, k]) => {
    const from = Math.max(-pre, k ? (t.start - q.into) / rate : -pre), to = Math.min(q.seconds + post, k ? q.seconds + post : t.end - q.from), pts = [];
    for (let x = from; x <= to; x += 0.5) pts.push(`${X(x).toFixed(1)},${Y(Engine.loud(t, at(x)) - (own ? t.lufs : 0), k).toFixed(1)}`);
    const zero = own ? 0 : t.lufs, floor = y0[k] + lane;
    t.downs.forEach((d) => { const x = k ? (d - q.into) / rate : d - q.from; if (x >= from && x <= to) s += `<line class="bar" x1="${X(x)}" x2="${X(x)}" y1="${floor}" y2="${floor + 7}"/>`; });
    s += `<path d="M${X(from)},${floor} L${pts.join(" L")} L${X(to)},${floor} Z" fill="${color}" opacity=".18"/><path d="M${pts.join(" L")}" fill="none" stroke="${color}" stroke-width="2"/><line class="zero" x1="${L}" x2="${W - R}" y1="${Y(zero, k)}" y2="${Y(zero, k)}"/>`;
    s += `<text x="${L - 5}" y="${Y(zero, k) + 4}" text-anchor="end">${own ? "0" : Math.round(zero)}</text><text x="${L - 5}" y="${floor}" text-anchor="end">${lo}</text>`;
    let ticks = ""; for (const o of Engine.inside(t.onsets, at(from), at(to))) { const x = X(k ? (o - q.into) / rate : o - q.from).toFixed(1); ticks += `M${x},${floor + 10}v10`; }
    s += `<path d="${ticks}" stroke="${color}" stroke-width="1" opacity=".85"/><text x="${L}" y="${y0[k] - 3}" style="fill:var(--text-strong);font-weight:600"><tspan style="fill:${color}">■ </tspan>${k ? "Start" : "End"}: ${esc((t.t || "Untitled").slice(0, Math.min(38, Math.floor((W - 100) / 7))))}</text>`;
    const yy = k ? y0[1] - 28 : 8;
    for (const [start, stop, name] of t.parts) {
      const p = Math.max(from, k ? (start - q.into) / rate : start - q.from), r = Math.min(to, k ? (stop - q.into) / rate : stop - q.from), wide = X(r) - X(p);
      if (r <= p) continue;
      const n = PART[name] || "Undecided";
      s += `<g><title>${n}, SONARA</title><rect class="part" x="${X(p) + 1}" y="${yy}" width="${Math.max(2, wide - 2)}" height="15" rx="3"/>${wide > n.length * 7 + 10 ? `<text x="${X(p) + 6}" y="${yy + 11}">${n}</text>` : ""}</g>`;
    }
  });
  s += `<text x="${X(0)}" y="${H - 4}" text-anchor="middle">mix in</text><text x="${X(q.seconds)}" y="${H - 4}" text-anchor="middle">${q.bars} bars, ${Math.round(q.seconds)} s</text></svg>`;
  return s;
}
function gauges(q) {
  const E = Engine.T, g = "var(--seam-good)", o = "var(--seam-ok)", b = "var(--seam-bad)", u = "var(--seam-unsure)", state = (k) => q.checks.find((c) => c.key === k);
  const two = (lim, a, c) => [[-lim, -c, b], [-c, -a, o], [-a, a, g], [a, c, o], [c, lim, b]];
  const rows = [["tempo", "Tempo", q.tempo.percent, two(6, E.tempoGood, E.tempoOk)], ["shape", "Loudness after", Math.abs(q.hole) > Math.abs(q.step) && q.hole < E.holeOk ? q.hole : q.step, two(8, E.stepGood, E.stepOk)], ["onsets", "Combined onsets", q.union, [[0, E.denseOk, g], [E.denseOk, E.dense, o], [E.dense, 12, b]]], ["grid", "Steady beat", Math.min(q.gridA ?? 0, q.gridB ?? 0) * 100, [[0, E.grid * 100, u], [E.grid * 100, E.gridOk * 100, o], [E.gridOk * 100, 100, g]]]];
  return rows.map(([k, name, v, z]) => { const lo = z[0][0], hi = z[z.length - 1][1], p = (x) => ((Engine.clamp(x, lo, hi) - lo) / (hi - lo)) * 100, c = state(k); return `<div class="sb-gauge" title="${esc(c.text)}"><header><span>${name}</span><b data-v="${c.state}">${c.value}</b></header><div class="zone" style="background:linear-gradient(90deg,${z.map(([a, e, col]) => `${col} ${p(a)}% ${p(e)}%`).join(",")})"><i style="left:${p(v)}%"></i></div></div>`; }).join("");
}
/* Обмен басами в середине наложения: это всегда начало фразы. */
function bassNote(q) {
  if (q.bass == null) return "";
  const swap = q.bars / 2;
  return `<div class="sb-note"><b>Bass:</b> ${q.bass >= q.bars * Engine.T.bassShare ? `both basses play together for ${q.bass} of ${q.bars} bars. Keep the second one cut and swap them at bar ${swap + 1}, ${mmss(q.seconds / 2)} into the transition.` : q.bass ? `the basses meet for only ${q.bass} of ${q.bars} bars.` : "the basses do not meet."} This does not affect the verdict.</div>`;
}
function seamTab() {
  const i = S.seam, q = seamOf(i), a = T(q.a), b = T(q.b), clip = q.missing ? null : `s${q.a}-${q.b}-${q.bars}-${q.option}`, auto = S.shift[seamKey(i)] == null, h = S.heard[markKey(i)];
  const lead = { good: "Ready to mix as is.", ok: "It will mix, with one weak spot.", unsure: "There is too little data for a confident verdict.", bad: "Better to swap one of the tracks." }[q.verdict];
  let out = `<div class="sb-row"><button type="button" class="icon-button sb-small" data-act="seam" data-i="${i - 1}" ${i ? "" : "disabled"} title="Previous transition" aria-label="Previous transition">${icon("chevron-left")}</button><b class="sb-num">Transition ${i + 1} → ${i + 2}</b><button type="button" class="icon-button sb-small" data-act="seam" data-i="${i + 1}" ${i < S.set.items.length - 2 ? "" : "disabled"} title="Next transition" aria-label="Next transition">${icon("chevron-right")}</button>${clip ? `${playButton(clip, `Transition ${i + 1} → ${i + 2}`, "Tempo matched, loudness leveled, no EQ", "sb-small")}<span class="sb-hint">Listen to the transition</span>` : ""}</div>
  <div class="sb-verdict" data-v="${q.verdict}">${icon(VERDICT[q.verdict][0])}<div><strong>${VERDICT[q.verdict][1]}</strong><p>${lead} ${esc(q.checks[0].state === "good" ? "Tempo, loudness, onsets and beatgrid are all fine." : q.checks[0].text)}</p></div></div>`;
  if (q.missing) return out + '<div class="empty-state"><strong>No curves to compare</strong><span>Both tracks need a loudness curve, onsets and a beatgrid.</span></div>';
  out += `<div class="sb-row" style="justify-content:space-between"><div class="segmented" style="grid-template-columns:auto auto" role="group" aria-label="Loudness scale"><button type="button" data-act="scale" data-v2="own" class="${S.scale === "own" ? "active" : ""}" aria-pressed="${S.scale === "own"}" title="0 is the usual loudness of each track. The verdict uses this scale.">Relative to track</button><button type="button" data-act="scale" data-v2="lufs" class="${S.scale === "lufs" ? "active" : ""}" aria-pressed="${S.scale === "lufs"}" title="As recorded in the file, with no gain adjustment">File LUFS</button></div></div>${seamChart(q, a, b)}
  <div class="sb-row"><span class="sb-hint">Second track comes in ${mmss(a.end - q.from)} before the first one ends</span><button type="button" data-act="shift" data-v2="-1" ${q.option > 0 ? "" : "disabled"} title="Start the transition 4 bars earlier">− 4 bars</button><button type="button" data-act="shift" data-v2="1" ${q.option < q.options - 1 ? "" : "disabled"} title="Start the transition 4 bars later">+ 4 bars</button>${auto ? "" : `<button type="button" data-act="shift" data-v2="auto">Back to best point</button>`}</div>
  ${S.models ? `<div class="sb-example" style="margin-top:10px"><div class="sb-row"><b>With models</b>${EX}</div><p>SheetSage2 marks where the melody and the vocals play. The sections above come from SONARA.</p><p>The vocals of the first track end before the second comes in.</p></div>` : ""}
  <h3>Four checks <small>the worst one decides</small></h3><div class="sb-gauges">${gauges(q)}</div>
  ${S.set.keys && a.key && b.key ? `<div class="sb-note"><b>Key:</b> ${a.key} → ${b.key}, ${keyMove(a.key, b.key)}. This does not affect the verdict.</div>` : ""}
  ${bassNote(q)}
  <div class="sb-note"><b>Gain:</b> ${Math.abs(q.gain) < 0.5 ? "the files are equally loud, no adjustment needed." : `turn the second track ${q.gain > 0 ? "up" : "down"} ${num(Math.abs(q.gain))} dB.`} This does not affect the verdict: “Loudness after” above already leaves this difference out.</div>
  ${q.whole.length ? `<div class="sb-note"><b>Across the whole tracks.</b> These are whole-track values, so they say nothing about the transition itself.<ul>${q.whole.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
  <h3>Your verdict by ear</h3><div class="sb-row"><button type="button" data-act="heard" data-v2="yes" class="${h === "yes" ? "active" : ""}" aria-pressed="${h === "yes"}">Works</button><button type="button" data-act="heard" data-v2="no" class="${h === "no" ? "intent-remove" : ""}" aria-pressed="${h === "no"}">Does not work</button><span class="sb-hint">Saved for these two tracks in this order. The program does not learn from the answers yet.</span></div>${S.unsaved ? `<div class="sb-alert error" role="alert"><strong>Not saved</strong>${esc(S.unsaved)}</div>` : ""}`;
  return out;
}
function planPreview() {
  const r = S.recipe, slots = Engine.plan(db, r);
  return `<div class="panel-title">${icon("activity")}<h2>Set plan</h2><span class="sb-aside">${r.count} tracks</span></div>
    <div class="sb-body"><div class="sb-plan-head"><b>${SHAPES[r.shape]?.name || "Custom arc"}</b><span>${r.bars} bars per transition</span></div>
    <p class="sb-hint">Drag the points above to set targets for loudness and onset density. Each uses a 0–100 scale within your library.</p>
    <table class="sb-plan"><thead><tr><th>Slot</th><th>Arc target</th><th>BPM</th></tr></thead><tbody>
    ${slots.map((slot, i) => `<tr class="${i % 2 ? "b" : "a"}"><td>${i + 1}</td><td><span><i style="width:${slot.line}%"></i></span>${Math.round(slot.line)}</td><td>${num(slot.bpm)}</td></tr>`).join("")}
    </tbody></table>
    <p class="sb-note">Build the set to compare tracks and listen to transitions. ${r.step}% tempo tolerance · ${r.key.mode === "off" ? "Key off" : "Camelot " + r.key.mode}</p></div>`;
}
function detail() {
  const el = $("#detail"), key = `${S.tab}${S.slot}${S.seam}`, keep = el.dataset.key === key ? $("#detail .sb-body")?.scrollTop || 0 : 0; el.dataset.key = key;
  const has = S.set && S.view !== "calc";
  if (!has) { el.innerHTML = planPreview(); return; }
  el.innerHTML = `<div class="panel-title">${icon("activity")}<h2>Details</h2><button type="button" class="sb-back" data-act="back">${icon("chevron-up")}Back to tracks</button></div><div class="sb-tabs" role="group" aria-label="What to show">${[["track", "Track"], ["seam", "Transition"], ["alts", "Alternatives"]].map(([k, n]) => `<button type="button" class="model-search-tab ${S.tab === k ? "active" : ""}" aria-pressed="${S.tab === k}" data-act="tab" data-v2="${k}">${n}</button>`).join("")}</div><div class="sb-body">${S.tab === "seam" ? seamTab() : trackTab()}</div>`;
  $("#detail .sb-body").scrollTop = keep;
}

/* ---------- дека ---------- */
const inSet = () => (S.set ? S.set.items.filter((x) => x > 0) : []);
Deck.bpm = (clip) => T(parseInt(clip.slice(1)))?.bpm;
Deck.key = (clip) => T(parseInt(clip.slice(1)))?.key;
if (Host.embedded) Deck.like = (track) => Host.send("like", { track }); // лайк ставит приложение, оттуда же обновляются его списки
if (Host.embedded) {
  Deck.details = (track) => Host.send("details", { track });
  document.addEventListener("playersync", () => Host.send("playback", { id: Player.clip?.[0] === "b" && !Player.audio.paused ? +Player.clip.slice(1) : null }));
}
Deck.neighbours = () => { const l = inSet(), i = l.indexOf(+(Player.clip || "").slice(1)), go = (j) => (i >= 0 && l[j] ? [`b${l[j]}`, T(l[j]).name, `Slot ${S.set.items.indexOf(l[j]) + 1} in the set`] : null); return [go(i - 1), go(i + 1)]; };
let followed = null;
document.addEventListener("click", (e) => { if (e.target.closest("[data-clip]")) followed = null; }, true); // нажатый «плей» всегда ведёт разбор за собой
document.addEventListener("playersync", () => {
  if (Player.clip === followed || Player.audio.paused || !S.set || S.view === "calc") return;
  followed = Player.clip;
  const i = S.set.items.indexOf(+Player.clip.slice(1)), k = S.set.items.findIndex((id, j) => Player.clip.startsWith(`s${id}-${S.set.items[j + 1]}-`));
  if (i < 0 && k < 0) return; // трек не из этого сета, например вариант на замену
  if (i >= 0) act.track({ i }); else act.seam({ i: k });
  render(); $(".sb-card.on, .sb-link.on")?.scrollIntoView({ block: "nearest" });
});
document.addEventListener("playersync", () => { $$(".ribbon .sb-col").forEach((c) => c.classList.toggle("playing", !Player.audio.paused && S.set && Player.clip === `b${S.set.items[c.dataset.i]}`)); });

/* ---------- действия ---------- */
const act = {
  key: (d) => {
    const r = S.recipe, end = (role) => { const x = r.refs.find((y) => y.role === role); return x && T(x.id).key; };
    if (d.v2 === "range" && r.key.mode !== "range") Object.assign(r.key, { from: end("start") || r.key.from, to: end("end") || end("start") || r.key.to });
    r.key.mode = d.v2; S.stale = !!S.set;
  },
  models: (d) => { S.models = d.v2 === "1"; }, build: () => { build(); return true; }, version: (d) => { S.recipe.version += +d.v2; build(); return true; }, stop: () => { stop(); return true; },
  reset: () => { S.demo = "empty"; setView("empty"); return true; }, example: () => { S.demo = "ready"; setView("ready"); return true; }, widen: () => { Object.assign(S.recipe, { bpmFrom: 124, bpmTo: 128, step: 3 }); S.demo = "empty"; build(); return true; },
  back: () => {
    const selected = $(".sb-card.on .ttl, .sb-link.on");
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: "center" });
    return true;
  },
  track: (d) => { S.slot = +d.i; S.seam = Math.min(S.slot, S.set.items.length - 2); if (S.tab === "seam") S.tab = "track"; }, seam: (d) => { S.seam = +d.i; S.slot = S.seam; S.tab = "seam"; }, tab: (d) => { S.tab = d.v2; }, scale: (d) => { S.scale = d.v2; },
  shape: (d) => { S.recipe.shape = d.v2; S.recipe.points = [...SHAPES[d.v2].points]; S.stale = !!S.set; }, opt: (d) => { S.recipe[d.key] = Number.isNaN(+d.v2) ? d.v2 : +d.v2; S.stale = !!S.set; },
  count: (d) => { S.recipe.count = Engine.clamp(S.recipe.count + +d.v2, 4, 24); S.recipe.pins = S.recipe.pins.filter((p) => p.slot < S.recipe.count); S.stale = !!S.set; },
  ref: (d) => {
    const t = T(+d.id), r = S.recipe;
    if (!r.refs.length && t.bpm != null) {
      r.bpmFrom = Engine.clamp(Math.round(t.bpm * 2) / 2, 60, 200);
      r.bpmTo = Math.min(200, r.bpmFrom + 3);
    }
    r.refs.push({ id: t.id, role: r.refs.some((x) => x.role === "start") ? "in" : "start" });
    S.query = ""; S.stale = !!S.set;
  },
  unref: (d) => { S.recipe.refs.splice(+d.i, 1); S.stale = !!S.set; },
  pin: (d) => { const i = +d.i, id = S.set.items[i], r = S.recipe, was = S.set.fixed.includes(i); r.pins = r.pins.filter((p) => p.slot !== i && p.id !== id); r.refs = was ? r.refs.filter((x) => x.id !== id) : r.refs; S.set.fixed = S.set.fixed.filter((x) => x !== i); if (!was) { r.pins.push({ slot: i, id }); S.set.fixed.push(i); } },
  ban: (d) => { const id = S.set.items[+d.i], r = S.recipe; r.pins = r.pins.filter((p) => p.id !== id); r.refs = r.refs.filter((x) => x.id !== id); if (id > 0) r.banned.push(id); build(); return true; },
  swap: (d) => { const r = S.recipe, i = S.slot; r.pins = r.pins.filter((p) => p.slot !== i && p.id !== +d.id); r.pins.push({ slot: i, id: +d.id }); build(); return true; },
  take: (d) => { const id = +d.id; if (S.taken.has(id)) Host.send("remove", { ids: [id] }); else give([id]); }, takeall: () => { give(S.set.items.filter((id) => id > 0 && !S.taken.has(id))); },
  retry: () => { load(); return true; },
  heard: (d) => { mark(S.set.items[S.seam], S.set.items[S.seam + 1], d.v2); },
  shift: (d) => { const k = seamKey(S.seam); if (d.v2 === "auto") delete S.shift[k]; else S.shift[k] = seamOf(S.seam).option + +d.v2; saveSet(); },

  step: (d) => {
    if (d.go === "recipe") $("#find").focus(); else if (d.go === "line") ($("#line-field button.active") || $("#line-field button")).focus(); else if (d.go === "build") { if (!S.set || S.stale) build(); else { $("#set .sb-body").scrollTop = 0; $("#set").scrollIntoView({ block: "nearest" }); } }
    else if (!S.set) return true; else if (d.go === "seams") { const k = S.set.items.slice(1).findIndex((_, i) => seamOf(i).verdict !== "good" && !S.heard[markKey(i)]); act.seam({ i: Math.max(0, k) }); return false; } else $("#done")?.scrollIntoView({ block: "end" });
    return true;
  },
};
document.addEventListener("click", (e) => {
  if (e.target.closest(".deck")) return;
  const b = e.target.closest("[data-act]");
  if (!e.target.closest(".sb-find") && !browseAnchors()) $("#found").hidden = true;
  if (!b || b.disabled) return;
  // Мышью выделили текст карточки: перерисовка сбросила бы выделение.
  const picked = getSelection(); if (e.detail && b.dataset.act === "track" && b.closest(".sb-card") && picked.type === "Range" && picked.containsNode(b, true)) return;
  e.stopPropagation();
  const d = b.dataset, withinDetail = !!b.closest("#detail");
  if (act[d.act](d)) return;
  render();
  if (d.act === "ref") $("#find").focus({ preventScroll: true });
  if (["track", "seam"].includes(d.act) || d.go === "seams") {
    if (!withinDetail) $(".sb-card.on, .sb-link.on")?.scrollIntoView({ block: "nearest" });
    if (matchMedia("(max-width: 1240px)").matches && !withinDetail) {
      $(".sb-back").focus({ preventScroll: true });
      $("#detail").scrollIntoView({ block: "start" });
    }
  }
});
document.addEventListener("keydown", (e) => {
  const target = e.target.closest?.(".ribbon [role=button], .sb-card [role=button]");
  if (target && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
});
function render() {
  const focused = document.activeElement, d = focused.dataset;
  let selector;
  if (focused.id) selector = "#" + focused.id;
  else if (focused.closest(".ribbon")) selector = d.h ? `[data-h="${d.h}"]` : `.ribbon [data-act="${d.act}"][data-i="${d.i}"]`;
  else if (focused.closest("#detail") && d.act === "seam") selector = `#detail [aria-label="${focused.ariaLabel}"]`;
  else if (d.act || d.role || d.keyend || d.clip || d.key) {
    const scope = focused.closest(".panel")?.id;
    selector = `#${scope} ${focused.localName}` + Object.entries(d).filter(([k]) => !["name", "kind", "v"].includes(k)).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join("");
  }
  const scroll = $("#chart")?.scrollLeft || 0;
  hero(); recipe(); setPanel(); detail(); Player.sync(); keep();
  $("#chart").scrollLeft = scroll;
  if (selector) $(selector)?.focus({ preventScroll: true });
}
/* Текущий сет живёт в приложении: туда уходят строки библиотеки, обратно приходит его состав. */
async function give(ids) {
  if (!ids.length) return;
  try { Host.send("add", { tracks: await (await api("/api/set/tracks", { catalog_uuid: Library.catalog, tracks: Object.fromEntries(ids.map((id) => [id, T(id).uuid])) })).json(), order: ids }); }
  catch (e) { S.view = "error"; S.error = e.message; render(); }
}
/* Вкладка помнит своё состояние до закрытия, а последний собранный сет и отметки на слух лежат в файле рядом с базой. */
const KEEP = "djts-set";
let restored = "", restoring = null, writing = Promise.resolve();
let old = {}; // отметки, которые прежняя версия держала только во вкладке: ждут записи в файл
function snapshot() {
  const { recipe, set, stale, shift, tab, slot, seam, demo } = S, uuids = [...(set?.items || []), ...recipe.refs.map((x) => x.id)].map((id) => [id, T(id)?.uuid]);
  return { catalog: Library.catalog, uuids, state: { recipe, set, stale, heard: old, shift, tab, slot, seam, demo } };
}
function keep() {
  // Пока прошлое состояние не прочитано, его нельзя затереть пустым.
  if (S.view === "calc" || !Library.catalog || restored !== Library.catalog || S.set?.items.includes(-1)) return;
  try { sessionStorage.setItem(KEEP, JSON.stringify(snapshot())); } catch { /* без хранилища просто не запомним */ }
}
/* Записи идут по одной, иначе быстрые нажатия легли бы в файл не в том порядке. */
function write(job) {
  writing = writing.then(job).then(() => { S.unsaved = ""; }, (e) => { S.unsaved = e.message; });
  return writing.then(render);
}
function saveSet() {
  if (S.set.items.includes(-1)) return;
  const body = JSON.parse(JSON.stringify({ catalog_uuid: Library.catalog, set: snapshot() })); // к моменту записи S уже может измениться
  write(() => api("/api/set/last", body));
}
async function sendMark(a, b, answer) {
  const q = Engine.seam(db, a, b, (S.set || S).recipe.bars, S.shift[`${a.id}>${b.id}`] ?? null);
  await api("/api/set/mark", { catalog_uuid: Library.catalog, first_uuid: a.uuid, second_uuid: b.uuid, answer, measures: {
    verdict: q.verdict, checks: Object.fromEntries(q.checks.map((c) => [c.key, c.state])), bars: q.bars, option: q.option, leave: q.from, enter: q.into, seconds: q.seconds,
    tempo_percent: q.tempo?.percent, step: q.step, hole: q.hole, onsets: q.union, grid_first: q.gridA, grid_second: q.gridB } });
  const k = `${a.uuid}>${b.uuid}`; if (answer) S.heard[k] = answer; else delete S.heard[k];
}
/* Кнопка меняется после записи: что на экране, то и в файле. Повторное нажатие снимает отметку. */
function mark(first, second, answer) {
  const a = T(first), b = T(second), catalog = Library.catalog;
  write(() => catalog === Library.catalog && sendMark(a, b, S.heard[`${a.uuid}>${b.uuid}`] === answer ? null : answer));
}
async function restore() {
  const catalog = Library.catalog, fits = (x) => x?.catalog === catalog && x.uuids.every(([id, uuid]) => T(id)?.uuid === uuid);
  let was = null, disk = null; try { was = JSON.parse(sessionStorage.getItem(KEEP)); } catch { /* нечего вспоминать */ }
  old = was?.catalog === catalog && was.state.heard || {};
  try { disk = await (await api(`/api/set/saved?catalog_uuid=${encodeURIComponent(catalog)}`)).json(); } catch (e) { S.unsaved = e.message; }
  const own = fits(was), state = own ? was.state : fits(disk?.set) ? disk.set.state : null;
  if (state?.set) await Library.curves(state.set.items);
  if (catalog !== Library.catalog) return;
  if (state) {
    for (const x of [state.recipe, state.set?.recipe]) if (x) x.version ??= 1; // сет, сохранённый до появления версий
    Object.assign(S, state, { view: state.set ? "ready" : "empty" });
  }
  S.heard = disk?.marks || {}; restored = catalog;
  if (!disk) return;
  if (own && state.set && !disk.set) saveSet();
  for (const [pair, answer] of Object.entries(old)) {
    const [a, b] = pair.split(">").map((id) => T(+id));
    if (a && b && !S.heard[`${a.uuid}>${b.uuid}`]) write(async () => { await Library.curves([a.id, b.id]); await sendMark(a, b, answer); delete old[pair]; });
    else delete old[pair];
  }
}
async function load() {
  S.loading = !db.tracks.length; S.offline = ""; render();
  try { await sync(); } catch (e) { S.offline = e.message; }
  S.loading = false; render();
}
let wait; addEventListener("resize", () => { clearTimeout(wait); wait = setTimeout(() => { if (S.set || S.view !== "calc") { hero(); detail(); } }, 120); });
Host.on({
  playlist: (m) => { S.taken = new Set(m.ids); render(); },
  liked: (m) => { Deck.rows.set(m.track.track_uuid, m.track); Deck.sync(); },
  shown: () => { Deck.reread(); if (S.view !== "calc") load(); },
  hidden: () => Player.audio.pause(),
  /* Play и строки структуры в окне метаданных. */
  play: (m) => {
    const t = T(m.id), clip = `b${m.id}`; if (!t) return;
    if (m.seconds == null) { Player.toggle(clip, t.name); return; }
    Object.assign(Player, { clip, name: t.name }); Player.open(m.seconds);
  },
});
load();
