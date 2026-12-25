/* Вкладка SET. Треки берутся из выбранной базы (library.js), сет считает engine.js; всё от моделей помечено «пример». */
"use strict";
let db = Library.db;
const { SHAPES, COLORS } = Engine;
const blank = () => ({ refs: [], shape: "arc", points: [...SHAPES.arc.points], count: 12, bpmFrom: 125, bpmTo: 128, bpmMode: "even", step: 3, kinship: "mid", color: "none", bars: 16, strict: 1, banned: [], pins: [], key: { mode: "off", from: "8A", to: "8A" } });
/* Пример строится из того, что есть в базе: спокойное начало и конец почти без ровных ударов. */
function example() {
  const pool = db.tracks.filter((t) => Engine.usable(t) && t.dur > 180), best = (f) => pool.reduce((a, t) => (!a || f(t) < f(a) ? t : a), null), start = best((t) => Math.abs(t.pct.lufs - 30) + Math.abs(t.pct.ons - 30) + Math.abs(t.bpm - 125) * 12);
  const end = best((t) => (t === start ? 1e9 : t.pct.ons + Math.abs(t.bpm - 128) * 12));
  return { ...blank(), refs: [[start, "start"], [end, "end"]].filter(([t]) => t).map(([t, role]) => ({ id: t.id, role })) };
}
const S = { recipe: blank(), set: null, stale: false, view: "empty", demo: "empty", loading: true, offline: "", gone: "", models: false, tab: "track", slot: 4, seam: 0, shift: {}, scale: "own", heard: {}, taken: new Set(), progress: null, error: "", query: "", more: false, run: 0 };
const T = (id) => db.byId.get(id);
const EX = '<span class="sb-chip example">пример</span>';
const fake = (id, k, lo, hi) => lo + ((Math.abs(id * 7919 + k * 104729) % 1000) / 1000) * (hi - lo);

function seamOf(i) { const a = T(S.set.items[i]), b = T(S.set.items[i + 1]); return Engine.seam(db, a, b, S.set.recipe.bars, S.shift[`${a.id}>${b.id}`] ?? null); }
const seamKey = (i) => `${S.set.items[i]}>${S.set.items[i + 1]}`;
function changed() { if (S.set) S.stale = true; render(); }

/* ---------- запуск ---------- */
/* Сверка с базой: удалённые треки уходят из рецепта и сета, другая база начинает с чистого листа. */
async function sync() {
  const catalog = Library.catalog, names = new Map([...(S.set?.items || []), ...S.recipe.refs.map((x) => x.id)].map((id) => [id, T(id)?.name]));
  if (!(await Library.refresh())) return;
  db = Library.db;
  if (catalog && catalog !== Library.catalog) { Object.assign(S, { recipe: blank(), set: null, stale: false, view: "empty", demo: "empty", gone: "", shift: {}, heard: {} }); return; }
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
  const step = (slot, of, placed) => { if (run === S.run) { S.progress = { slot, of, read: !placed }; progress(); } }; step.stopped = () => run !== S.run;
  try {
    await sync(); if (run !== S.run) return;
    const set = await make(S.recipe, step); if (run !== S.run) return;
    S.set = set; S.stale = false; S.shift = {}; S.view = "ready"; S.slot = Math.min(S.slot, set.items.length - 1); S.seam = Math.min(S.seam, set.items.length - 2);
  } catch (e) { if (run !== S.run) return; S.set = before?.items.every((id) => T(id)) ? before : null; S.view = "error"; S.error = e.message; }
  render();
}
function stop() { S.run++; S.view = S.set ? "ready" : "empty"; render(); }
async function setView(v) {
  const run = ++S.run; S.error = ""; S.gone = ""; S.heard = {}; if (T(-1)) { S.set = null; db.byId.delete(-1); }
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
    db.byId.set(-1, { id: -1, name: "Новый трек без анализа", dur: 372, x: "flac", ready: true, lc: [], onsets: [], beats: [], downs: [], start: 0, end: 372, s0: 0, s1: 0, pct: {}, bpm: null, lufs: null, ons: null, conf: null, example: true });
    S.set.items[6] = -1; S.set.fixed.push(6); S.slot = 6; S.tab = "track"; S.view = "nodata";
  }
  S.demo = v; render();
}

/* ---------- полоса макета, шаги ---------- */
function mockbar() {
  const v = { empty: "Чистый лист", ready: "Пример: готовый сет", calc: "Пример: идёт расчёт", nodata: "Пример: данных не хватает", low: "Пример: низкая уверенность", error: "Пример: ошибка" };
  $("#mockbar").innerHTML = pageBar(`<label>Показать <select id="demo">${Object.entries(v).map(([k, n]) => `<option value="${k}" ${k === S.demo ? "selected" : ""}>${n}</option>`).join("")}</select></label>
  <div class="segmented" role="group" aria-label="Источник данных"><button type="button" data-act="models" data-v2="0" class="${S.models ? "" : "active"}" aria-pressed="${!S.models}">Только SONARA</button><button type="button" data-act="models" data-v2="1" class="${S.models ? "active" : ""}" aria-pressed="${S.models}">С моделями</button></div>`);
  $("#demo").onchange = (e) => { S.demo = e.target.value; setView(e.target.value); };
}
function steps() {
  const r = S.recipe, n = S.set ? S.set.items.length - 1 : 0, open = S.set ? Array.from({ length: n }, (_, i) => i).filter((i) => seamOf(i).verdict !== "good" && !S.heard[seamKey(i)]).length : 0;
  const taken = S.set ? S.set.items.filter((id) => S.taken.has(id)).length : 0, all = S.set && taken === S.set.items.length;
  const list = [["Арка", SHAPES[r.shape]?.name || "Своя", true, "line"], ["Опора", r.refs.length ? `${r.refs.length} в рецепте` : S.set ? "без опоры" : "по желанию", r.refs.length > 0 || !!S.set, "recipe"], ["Сборка", S.set ? (S.stale ? "устарела" : `${S.set.items.length} треков`) : "", !!S.set && !S.stale, "build"], ["Стыки", S.set ? (open ? `проверить: ${open}` : "проверены") : "", !!S.set && !open && !S.stale, "seams"], ["Готово", S.set ? `добавлено ${taken} из ${S.set.items.length}` : "", !!all, "done"]];
  const now = list.findIndex((x) => !x[2]);
  $("#steps").innerHTML = list.map(([n1, d, ok, go], i) => `<button type="button" data-act="step" data-go="${go}" data-state="${ok ? "done" : i === now ? "now" : "next"}" ${i === now ? 'aria-current="step"' : ""}><b>${i + 1}</b><span>${n1}</span><small>${d}</small></button>`).join("");
}

/* ---------- рецепт ---------- */
const KEYS = ["A", "B"].flatMap((l) => Array.from({ length: 12 }, (_, i) => `${i + 1}${l}`));
/* План тональности словами: повторы подряд сливаются. */
function keyHint(r) {
  if (r.key.mode === "off") return "";
  const places = new Map(); if (S.set && !S.stale) S.set.fixed.forEach((i) => places.set(i, S.set.items[i]));
  else { const a = r.refs.find((x) => x.role === "start"), b = r.refs.find((x) => x.role === "end"); if (a) places.set(0, a.id); if (b) places.set(r.count - 1, b.id); }
  const p = S.set?.keys && !S.stale ? S.set.keys : Engine.keyPlan(db, r, places).keys;
  return `<p class="sb-hint">${p && !(S.set?.keys && !S.stale) ? "Примерно: " : ""}${p ? p.filter((k, i) => k !== p[i - 1]).join(" → ") : "Отсчёт пойдёт от первого трека, которого выберет сборка."}</p>`;
}
/* Что даёт переход: принятые у диджеев значения шагов по кругу. */
function keyMove(a, b) {
  const far = Engine.keyDistance(a, b); if (far == null) return "";
  if (!far) return "та же, держит настроение";
  if (far > 1) return `далеко, на ${far}: своди на ударных`;
  if (a.slice(-1) !== b.slice(-1)) return b.endsWith("B") ? "минор в мажор, светлее" : "мажор в минор, темнее";
  return (parseInt(b) - parseInt(a) + 12) % 12 === 1 ? "шаг вверх, подъём" : "шаг вниз, спокойнее";
}
const ROLE = { start: "Открывает сет", in: "Есть в сете", end: "Закрывает сет", guide: "Только ориентир" };
const outline = (p) => { const l = p.map((v, i) => `${(i / (p.length - 1)) * 96 + 2},${100 - v}`).join(" L"); return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="M2,100 L${l} L98,100 Z"/><path d="M${l}"/></svg>`; };
const seg = (key, options, cur) => `<div class="segmented" role="group">${options.map(([v, n, t]) => `<button type="button" data-act="opt" data-key="${key}" data-v2="${v}" class="${String(cur) === String(v) ? "active" : ""}" aria-pressed="${String(cur) === String(v)}" title="${t || ""}">${n}</button>`).join("")}</div>`;
function recipe() {
  const r = S.recipe, keep = $("#recipe .sb-body")?.scrollTop || 0;
  $("#recipe").innerHTML = `<div class="panel-title">${icon("sliders-horizontal")}<h2>Рецепт</h2></div><div class="sb-body">
  <section class="sb-field" id="line-field"><header><b>Арка сета</b><span>${SHAPES[r.shape]?.hint || "Своя форма"}</span></header>
    <div class="sb-shapes" role="group" aria-label="Форма сета">${Object.entries(SHAPES).map(([k, s]) => `<button type="button" data-act="shape" data-v2="${k}" class="${r.shape === k ? "active" : ""}" aria-pressed="${r.shape === k}" title="${s.hint}">${outline(s.points)}<span>${s.name}</span></button>`).join("")}</div>
    <div class="sb-tempo"><span>BPM</span><input id="bpmFrom" type="number" min="60" max="200" step="0.5" value="${r.bpmFrom}" aria-label="${r.bpmMode === "line" ? "Темп внизу линии" : "Темп в начале"}">${icon("arrow-right")}<input id="bpmTo" type="number" min="60" max="200" step="0.5" value="${r.bpmTo}" aria-label="${r.bpmMode === "line" ? "Темп на пике" : "Темп в конце"}"></div>
    ${seg("bpmMode", [["even", "Ровно", "Темп идёт от первого числа к последнему равномерно, форма арки на него не влияет"], ["line", "За аркой", "Темп повторяет арку: внизу линии первое число, на пике второе, на спаде возвращается"]], r.bpmMode)}</section>
  <section class="sb-field"><header><b>Тональность</b><span>Camelot</span></header><div class="segmented" role="group" aria-label="Тональность">${[["off", "Выкл", "Тональность не участвует в подборе"], ["auto", "Авто", "Тональность идёт за линией: подъём ведёт вверх по кругу, спад обратно, ровная линия держит одну. Опорные треки остаются на своих"], ["range", "Задать", "Выбери первую и последнюю. Одинаковые: весь сет в одной тональности"]].map(([v, n, h]) => `<button type="button" data-act="key" data-v2="${v}" class="${r.key.mode === v ? "active" : ""}" aria-pressed="${r.key.mode === v}" title="${h}">${n}</button>`).join("")}</div>
    ${r.key.mode === "range" ? `<div class="sb-pair">${["from", "to"].map((k) => `<select data-keyend="${k}" aria-label="Тональность ${k === "from" ? "в начале" : "в конце"}">${KEYS.map((x) => `<option ${x === r.key[k] ? "selected" : ""}>${x}</option>`).join("")}</select>`).join(icon("arrow-right"))}</div>` : ""}${keyHint(r)}</section>
  <section class="sb-field"><header><b>Опорные треки</b></header>
    ${r.refs.map((x, i) => { const t = T(x.id); return `<div class="sb-anchor">${playButton(`b${t.id}`, t.name, "Трек целиком", "sb-small")}<strong title="${esc(t.name)}">${esc(t.name)}</strong><button type="button" class="icon-button sb-small sb-bare" data-act="unref" data-i="${i}" title="Убрать из опоры" aria-label="Убрать из опоры: ${esc(t.name)}">${icon("x")}</button><select data-role="${i}" aria-label="Роль трека ${esc(t.name)}" title="Выбери, что трек делает в сете. «Только ориентир» задаёт характер, но сам в сет не входит.">${Object.entries(ROLE).map(([k, n]) => `<option value="${k}" ${k === x.role ? "selected" : ""}>${n}</option>`).join("")}</select></div>`; }).join("") || '<p class="sb-hint">Выбери трек, от которого пойдёт сет. Он задаст темп и характер.</p>'}
    <div class="sb-find"><input id="find" type="search" placeholder="Добавить трек из библиотеки" value="${esc(S.query)}" aria-label="Найти опорный трек" autocomplete="off"><ul id="found" hidden></ul></div></section>
  <section class="sb-field"><header><b>Длина</b><span>треков</span></header><div class="stepper"><button type="button" data-act="count" data-v2="-1" aria-label="Меньше треков">−</button><input id="count" type="number" min="4" max="24" value="${r.count}" aria-label="Число треков"><button type="button" data-act="count" data-v2="1" aria-label="Больше треков">+</button></div></section>
  <section class="sb-field"><header><b>Держаться опоры</b></header>${seg("kinship", [["free", "Свободно", "Характер может уходить далеко от опоры"], ["mid", "Средне", "Характер близок, но не одинаков"], ["tight", "Крепко", "Выбирай, если важен один характер на весь сет. Выбор треков сузится"]], r.kinship)}<p class="sb-hint">Насколько близки яркость, низ, пики, ударность и ширина. Между опорами характер меняется плавно.</p></section>
  <details class="sb-more" ${S.more ? "open" : ""}><summary>Расширенные ${icon("chevron-down")}</summary>
    <section class="sb-field"><header><b>Что ещё меняется к концу</b></header><select data-key="color" aria-label="Что ещё меняется к концу">${Object.entries(COLORS).map(([k, c]) => `<option value="${k}" ${k === r.color ? "selected" : ""}>${c.name}</option>`).join("")}</select></section>
    <section class="sb-field"><header><b>Длина сведения</b><span>тактов</span></header>${seg("bars", [[8, "8"], [16, "16"], [32, "32"]], r.bars)}</section>
    <section class="sb-field"><header><b>Отход от темпа линии</b><span>не больше</span></header>${seg("step", [[2, "2 %"], [3, "3 %"], [5, "5 %"]], r.step)}</section>
    <section class="sb-field"><header><b>Что важнее</b></header>${seg("strict", [[0.5, "Линия", "Точнее держит форму, допускает больше стыков с оговоркой"], [1, "Поровну"], [2, "Стыки", "Сначала чистые стыки, форма может отклониться"]], r.strict)}</section>
  </details>
  ${S.models ? `<section class="sb-example"><div class="sb-row"><b>Появится с моделями</b>${EX}</div><p>Тема словами: «сухой минимал, без вокала» <br><small>CLAP и MuLan</small></p><p>Опора по звучанию, а не по пяти числам <br><small>MuQ и MERT</small></p><p>Вторая линия: энергия или настроение <br><small>классификаторы Rhythm Lab</small></p></section>` : ""}
  </div><div class="sb-foot">${S.stale ? '<span class="sb-stale" role="status">Рецепт изменился, сет собран по старому.</span>' : ""}<button type="button" class="stage-start-button" data-act="build" ${S.view === "calc" || S.loading || (!db.tracks.length && !S.offline) ? "disabled" : ""}>${icon("list-music")}${S.set ? "Собрать заново" : "Собрать сет"}</button></div>`;
  $("#recipe .sb-body").scrollTop = keep;
  const inp = $("#find"); inp.oninput = () => { S.query = inp.value; found(); }; inp.onfocus = found;
  inp.onkeydown = (e) => { if (e.key === "Escape") { S.query = inp.value = ""; found(); } };
  for (const id of ["bpmFrom", "bpmTo", "count"]) $("#" + id).onchange = (e) => { const [lo, hi] = id === "count" ? [4, 24] : [60, 200], v = e.target.valueAsNumber; if (Number.isFinite(v)) r[id] = Engine.clamp(id === "count" ? Math.round(v) : v, lo, hi); if (id === "count") r.pins = r.pins.filter((p) => p.slot < r.count); changed(); };
  $$("#recipe [data-keyend]").forEach((x) => x.onchange = () => { r.key[x.dataset.keyend] = x.value; changed(); });
  $("#recipe details").ontoggle = (e) => { S.more = e.target.open; };
  $$("#recipe [data-role]").forEach((s) => s.onchange = () => { const x = r.refs[s.dataset.role]; if (["start", "end"].includes(s.value)) r.refs.forEach((y) => { if (y.role === s.value) y.role = "in"; }); x.role = s.value; changed(); });
  $("#recipe [data-key=color]").onchange = (e) => { r.color = e.target.value; changed(); };
}
function found() {
  const q = S.query.trim().toLowerCase(), ul = $("#found"); ul.hidden = q.length < 2; if (ul.hidden) return;
  const list = db.tracks.filter((t) => t.name.toLowerCase().includes(q) && !S.recipe.refs.some((x) => x.id === t.id)).slice(0, 12);
  ul.innerHTML = list.map((t) => `<li><button type="button" data-act="ref" data-id="${t.id}" title="${esc(t.name)}"><span>${esc(t.name)}</span></button></li>`).join("") || '<li class="sb-hint" style="padding:8px">Ничего не нашлось</li>';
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
function hero() {
  const el = $("#hero"), set = S.set, r = S.recipe, show = set && set.items.length === r.count && S.view !== "calc", n = r.count, line = show ? timeline() : null, tally = { good: 0, ok: 0, unsure: 0, bad: 0 };
  if (show) for (let i = 0; i < n - 1; i++) tally[seamOf(i).verdict]++;
  const known = show ? set.items.map((id) => T(id).bpm).filter(Boolean) : [];
  el.innerHTML = `<div class="sb-hero-head"><h2>Сет</h2>${show ? `<span class="sb-stat"><b>${n}</b>треков</span><span class="sb-stat"><b>${Math.floor(line.total / 3600) ? `${Math.floor(line.total / 3600)}:${String(Math.round((line.total % 3600) / 60)).padStart(2, "0")}` : mmss(line.total)}</b>${line.total >= 3600 ? "часа" : "мин"}</span><span class="sb-stat"><b>${Math.round(known[0])} → ${Math.round(known[known.length - 1])}</b>BPM</span><span class="sb-stat">${Object.entries(tally).filter(([, c]) => c).map(([k, c]) => `<b data-v="${k}" title="${VERDICT[k][1]}">${c}</b>`).join(" ")} стыки</span>` : `<span class="sb-stat"><b>${db.tracks.length}</b>из ${db.total} треков с анализом SONARA</span>`}
    <div class="sb-legend"><span><svg viewBox="0 0 16 10"><circle class="sb-loud" cx="8" cy="5" r="4"/></svg>громкость</span><span><svg viewBox="0 0 16 10"><rect class="sb-ons" x="5" y="2" width="6" height="6" transform="rotate(45 8 5)"/></svg>атаки</span><span><svg viewBox="0 0 16 10"><path class="sb-target" d="M0,5 H16"/></svg>линия</span>${S.models ? '<span><svg viewBox="0 0 16 10"><path class="sb-example-line" d="M0,5 H16"/></svg>энергия, пример</span>' : ""}</div><div class="sb-steps" id="steps" role="group" aria-label="Путь к готовому сету"></div></div><div id="chart"></div>`;
  const box = $("#chart"), W = Math.max(340, box.clientWidth), H = 148, L = 26, R = 6, w = W - L - R, top = 8, tall = 58, mid = 100, half = 25, y = (v) => top + ((100 - v) / 100) * tall;
  const X = show ? (s) => L + (s / line.total) * w : null, cx = Array.from({ length: n }, (_, i) => { if (!show) return L + (w / n) * (i + 0.5); const q = line.rows[i]; return (X(q.at + q.head) + X(q.at + q.out - q.into)) / 2; });
  const at = (f) => { const i = Math.min(n - 2, Math.floor(f)); return cx[i] + (cx[i + 1] - cx[i]) * (f - i); }, tx = (k) => at((k / (r.points.length - 1)) * (n - 1)), slots = Engine.plan(db, r);
  let s = `<svg class="ribbon" viewBox="0 0 ${W} ${H}" height="${H}" role="group" aria-label="Лента сета: треки, стыки и линия развития">`;
  for (const v of [0, 100]) s += `<line class="sb-gridline" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  s += `<path class="sb-band" d="M${r.points.map((v, k) => `${tx(k)},${y(Math.min(100, v + 12))}`).join(" L")} L${r.points.map((v, k) => `${tx(k)},${y(Math.max(0, v - 12))}`).reverse().join(" L")} Z"/>`;
  if (show) {
    for (const q of line.rows) {
      const { t, i } = q, x0 = X(q.at), x1 = X(q.at + q.out - q.into + q.tail), on = S.tab === "track" && S.slot === i, name = `${i + 1}. ${esc(t.name)}`;
      s += `<rect class="sb-col ${on ? "on" : ""} ${Player.clip === "b" + t.id && !Player.audio.paused ? "playing" : ""}" x="${X(q.at + q.head)}" y="2" width="${Math.max(4, X(q.at + q.out - q.into) - X(q.at + q.head))}" height="${H - 4}" data-act="track" data-i="${i}"><title>${name}${t.bpm == null ? "\nНет данных SONARA" : `\n${num(t.bpm)} BPM. Громче ${t.pct.lufs} % библиотеки, атаки чаще, чем у ${t.pct.ons} %`}</title></rect>`;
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
      else { const a = y(t.pct.lufs), b = y(t.pct.ons); s += `<line class="sb-stem" x1="${cx[i]}" x2="${cx[i]}" y1="${a}" y2="${b}"/><circle class="sb-loud" cx="${cx[i]}" cy="${a}" r="5.5"/><rect class="sb-ons" x="${cx[i] - 4.5}" y="${b - 4.5}" width="9" height="9" transform="rotate(45 ${cx[i]} ${b})"/>`; }
      s += `<text x="${cx[i]}" y="${H - 4}" text-anchor="middle"><tspan class="num">${i + 1}</tspan>${w / n > 62 ? `<tspan dx="6">${t.bpm == null ? "—" : Math.round(t.bpm)}${set.keys && t.key ? ` · ${t.key}` : ""}</tspan>` : ""}</text>`;
    });
  } else slots.forEach((q, i) => { s += `<rect class="empty" x="${cx[i] - (w / n) * 0.44}" y="${mid - 20}" width="${(w / n) * 0.88}" height="40" rx="8"/><text class="num" x="${cx[i]}" y="${mid + 5}" text-anchor="middle">${i + 1}</text><text x="${cx[i]}" y="${H - 4}" text-anchor="middle">${Math.round(q.bpm)}</text>`; });
  s += `<path class="sb-target" d="M${r.points.map((v, k) => `${tx(k)},${y(v)}`).join(" L")}"/>`;
  if (S.models && show) s += `<path class="sb-example-line" d="M${set.items.map((id, i) => `${cx[i]},${y(Engine.clamp(slots[i].line + fake(id, 1, -16, 16), 4, 96))}`).join(" L")}"/>`;
  r.points.forEach((v, k) => { s += `<circle class="sb-handle" tabindex="0" role="slider" aria-orientation="vertical" aria-label="Точка линии ${k + 1}" aria-valuemin="5" aria-valuemax="95" aria-valuenow="${Math.round(v)}" data-h="${k}" cx="${tx(k)}" cy="${y(v)}" r="7"><title>${Math.round(v)}: потяни вверх или вниз</title></circle>`; });
  if (show) for (let i = 0; i < n - 1; i++) { const q = seamOf(i), on = S.tab === "seam" && S.seam === i, b = line.rows[i + 1]; s += `<g class="sb-seammark ${on ? "on" : ""}" data-v="${q.verdict}" data-act="seam" data-i="${i}" tabindex="0" role="button" aria-label="Стык ${i + 1} и ${i + 2}: ${VERDICT[q.verdict][1]}" transform="translate(${X(b.at + b.head / 2)} ${mid})"><title>Стык ${i + 1} → ${i + 2}: ${VERDICT[q.verdict][1]}</title><circle r="10"/><svg x="-6" y="-6" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${window.ICONS[VERDICT[q.verdict][0]]}</svg></g>`; }
  box.innerHTML = s + "</svg>";
  $$(".sb-handle", box).forEach((h) => {
    const k = +h.dataset.h, put = (v) => { r.points[k] = Engine.clamp(Math.round(v), 5, 95); r.shape = "own"; };
    h.onpointerdown = (e) => {
      e.preventDefault(); e.stopPropagation(); const rect = $("svg", box).getBoundingClientRect(), scale = H / rect.height;
      const move = (ev) => { put(100 - (((ev.clientY - rect.top) * scale - top) / tall) * 100); h.setAttribute("cy", y(r.points[k])); $(".sb-target", box).setAttribute("d", `M${r.points.map((v, q) => `${tx(q)},${y(v)}`).join(" L")}`); };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); changed(); };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    };
    h.onkeydown = (e) => { const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]; if (!step) return; e.preventDefault(); put(r.points[k] + step * (e.shiftKey ? 5 : 1)); changed(); $(`[data-h="${k}"]`)?.focus(); };
  });
}
/* ---------- сет ---------- */
function card(id, i) {
  const t = T(id), set = S.set, plan = set.slots[i], fixed = set.fixed.includes(i), taken = S.taken.has(id), on = S.tab === "track" && S.slot === i;
  const chips = [];
  if (t.example) chips.push(EX);
  if (fixed) chips.push(`<span class="sb-chip accent">${icon("pin")}${set.recipe.refs.some((x) => x.id === id) ? "опора" : "закреплён"}</span>`);
  if (t.bpm == null) chips.push(`<span class="sb-chip warn">${icon("triangle-alert")}нет анализа SONARA</span>`);
  else {
    const off = Math.max(Math.abs(t.pct.lufs - plan.line), Math.abs(t.pct.ons - plan.line));
    chips.push(off <= Engine.T.line ? '<span class="sb-chip">в линии</span>' : `<span class="sb-chip warn">мимо линии на ${Math.ceil(off)}</span>`);
    if (t.p05 < 0) chips.push('<span class="sb-chip warn" title="Нижние 5 % кадров: корреляция каналов ниже нуля">проверь моно</span>');
  }
  if (S.models && !t.example) chips.push(`<span class="sb-chip example" title="Пример, не данные">${fake(id, 2, 0, 1) > 0.6 ? "вокал" : "без вокала"} · пример</span>`);
  const cues = []; if (i && t.lc.length) cues.push(seamOf(i - 1).into ?? 0); if (i < set.items.length - 1 && t.lc.length) cues.push(seamOf(i).from ?? t.end);
  return `<div class="sb-card ${i % 2 ? "b" : "a"} ${on ? "on" : ""}" data-act="track" data-i="${i}"><span class="idx">${i + 1}</span>${t.example ? `<button type="button" class="icon-button sb-play" disabled title="Пример, файла нет">${icon("play", "fill")}</button>` : playButton(`b${id}`, t.name, "Трек целиком")}
  <button type="button" class="ttl" data-act="track" data-i="${i}" title="${esc(t.name)}"><strong>${esc(t.name)}</strong><span class="sb-chips">${chips.join("")}</span></button>${spark(t, cues)}<span class="sb-bpm">${t.bpm == null ? "—" : t.bpm.toFixed(0)}</span>
  <div class="sb-acts"><button type="button" class="icon-button sb-small sb-bare quiet" data-act="pin" data-i="${i}" title="${fixed ? "Открепить место" : "Закрепить трек на этом месте"}" aria-label="${fixed ? "Открепить" : "Закрепить"}: ${esc(t.name)}">${icon(fixed ? "pin-off" : "pin")}</button><button type="button" class="icon-button sb-small sb-bare quiet" data-act="ban" data-i="${i}" title="Не брать в этот сет" aria-label="Не брать: ${esc(t.name)}">${icon("ban")}</button>
  <button type="button" class="icon-button sb-small ${taken ? "active" : ""}" data-act="take" data-id="${id}" ${t.example || !Host.embedded ? "disabled" : ""} title="${taken ? "Убрать из текущего сета" : "Добавить в текущий сет"}" aria-pressed="${taken}" aria-label="Текущий сет: ${esc(t.name)}">${icon(taken ? "check" : "plus")}</button></div></div>`;
}
function link(i) {
  const q = seamOf(i), on = S.tab === "seam" && S.seam === i, v = (k) => q.checks.find((c) => c.key === k)?.value;
  const h = S.heard[seamKey(i)];
  return `<button type="button" class="sb-link ${on ? "on" : ""}" data-v="${q.verdict}" data-act="seam" data-i="${i}">${icon(VERDICT[q.verdict][0])}<span data-v="${q.verdict}">${VERDICT[q.verdict][1]}</span><span>${q.missing ? "нет данных для вывода" : `темп ${v("tempo")}, громкость ${v("shape")}`}${S.set.keys && T(q.a).key && T(q.b).key ? `, ${T(q.a).key} → ${T(q.b).key}` : ""}</span>${h ? `<span class="sb-chip ${h === "yes" ? "accent" : "warn"}">${h === "yes" ? "годится на слух" : "не годится на слух"}</span>` : ""}</button>`;
}
function progress() { const p = $("#progress"); if (!p) return; $("progress", p).value = S.progress.slot; $("progress", p).max = S.progress.of; $("strong", p).textContent = stage(); }
const stage = () => (S.progress.read ? "Читаю треки из базы" : `Место ${S.progress.slot} из ${S.progress.of}`);
function setPanel() {
  const el = $("#set"), keep = $("#set .sb-body")?.scrollTop || 0, set = S.set;
  let body = "";
  if (S.view === "error") body += `<div class="sb-alert error" role="alert"><strong>Сет не собран</strong>${esc(S.error)}<div class="sb-row"><button type="button" data-act="widen">Темп как у библиотеки: 124–128</button><button type="button" data-act="reset">Начать с чистого листа</button></div></div>`;
  if (S.offline) body += `<div class="sb-alert error" role="alert"><strong>Нет связи с библиотекой</strong>${esc(S.offline)}<div class="sb-row"><button type="button" data-act="retry">Повторить</button></div></div>`;
  if (S.gone) body += `<div class="sb-alert"><strong>Этих треков больше нет в базе</strong>${esc(S.gone)}. Они убраны из рецепта, собери сет заново.</div>`;
  if (S.view === "nodata") body += `<div class="sb-alert"><strong>У одного трека нет анализа SONARA ${EX}</strong>Место 7 закреплено, но проверить линию и два стыка нечем. Запусти SONARA в ANALYZE или убери трек. Остальной сет рабочий.</div>`;
  if (S.demo === "low" && S.view === "ready") body += `<div class="sb-alert"><strong>Последний стык: низкая уверенность</strong>У трека «${esc(T(S.set.items[S.set.items.length - 1]).name)}» в начале мало ровных ударов. Темп известен, но опереться при сведении не на что.</div>`;
  if (S.view === "calc") body += `<div class="sb-progress" id="progress" role="status">${icon("loader-circle", "sb-spin")}<strong>${stage()}</strong><progress max="${S.progress.of}" value="${S.progress.slot}"></progress><p class="sb-hint">Для каждого места проверяю темп, линию, характер и стык с соседом.</p><div><button type="button" data-act="stop">Остановить</button></div></div>`;
  else if (S.loading) body += `<div class="sb-progress" role="status">${icon("loader-circle", "sb-spin")}<strong>Читаю библиотеку</strong></div>`;
  else if (!set && !S.offline && !db.tracks.length) body += `<div class="empty-state"><strong>Подбирать пока не из чего</strong><span>В этой базе ${db.total} треков, но ни у одного нет анализа SONARA. Запусти SONARA в ANALYZE: треки появятся здесь по мере анализа.</span><button type="button" data-act="retry">Проверить снова</button></div>`;
  else if (!set) body += S.view === "error" || S.offline ? "" : `<div class="empty-state"><strong>Сета пока нет</strong><span>Выбери арку и темп, добавь опорный трек, если он есть, и нажми «Собрать сет». Без опоры характер будет свободным.</span><button type="button" data-act="example">Показать готовый пример</button></div>`;
  else {
    body += set.items.map((id, i) => card(id, i) + (i < set.items.length - 1 ? link(i) : "")).join("");
    const todo = set.items.slice(1).map((_, i) => i).filter((i) => seamOf(i).verdict !== "good" && !S.heard[seamKey(i)]);
    body += `<div class="sb-done" id="done"><div class="sb-row"><button type="button" class="stage-start-button" data-act="takeall" ${Host.embedded ? "" : "disabled"}>${icon("plus")}Добавить все в текущий сет</button><span class="sb-hint">Добавлено ${set.items.filter((id) => S.taken.has(id)).length} из ${set.items.length}. ${Host.embedded ? "Дальше обычный экспорт в SEARCH." : "Чтобы добавлять, открой вкладку SET в DJTS."}</span></div>${todo.length ? `<p class="sb-hint">Перед экспортом послушай стыки: ${todo.map((i) => `${i + 1}→${i + 2}`).join(", ")}.</p>` : ""}</div>`;
  }
  el.innerHTML = `<div class="panel-title">${icon("list-music")}<h2>Треки и стыки</h2></div><div class="sb-body">${body}</div>`;
  $("#set .sb-body").scrollTop = keep;
}

/* ---------- разбор трека ---------- */
const AXES = [["cent", "Яркость", (t) => `${Math.round(t.cent)} Гц`], ["crestF", "Пики", (t) => `${num(t.crestF)} дБ`], ["perc", "Ударность", (t) => `${Math.round(t.perc * 100)} %`], ["bass", "Низ", (t) => `${signed(t.bass)} дБ`], ["side", "Ширина", (t) => `${num(t.side * 100)} %`]];
function radar(t, goal) {
  const P = (i, v) => { const a = (i / 5) * 2 * Math.PI - Math.PI / 2, r = 8 + (v / 100) * 62; return `${(105 + Math.cos(a) * r).toFixed(1)},${(88 + Math.sin(a) * r).toFixed(1)}`; }, poly = (f, c) => `<polygon class="${c}" points="${AXES.map(([k], i) => P(i, f(k))).join(" ")}"/>`, full = AXES.every(([k]) => goal[k] != null);
  return `<div class="sb-radar"><svg viewBox="0 0 210 172" role="img" aria-label="Характер трека против цели этого места">${[25, 50, 75, 100].map((v) => poly(() => v, "ring")).join("")}${poly((k) => t.pct[k] ?? 0, "me")}${full ? poly((k) => goal[k], "goal") : ""}${AXES.map(([, n], i) => { const [x, y] = P(i, 122).split(","); return `<text x="${x}" y="${+y + 4}" text-anchor="${i === 0 ? "middle" : i < 3 ? "start" : "end"}" ${i && i < 3 ? 'dx="-14"' : i > 2 ? 'dx="14"' : ""}>${n}</text>`; }).join("")}</svg><dl>${AXES.map(([k, n, f]) => `<div title="Место в библиотеке: ${t.pct[k]} из 100"><dt>${n}</dt><dd>${f(t)}</dd></div>`).join("")}</dl></div>`;
}
function trackTab() {
  const set = S.set, i = S.slot, id = set.items[i], t = T(id);
  if (t.bpm == null) return `<div class="sb-head"><span></span><strong>${esc(t.name)} ${EX}</strong></div><div class="empty-state" style="margin-top:12px"><strong>Объяснить нечем</strong><span>Для этого трека нет ни одного поля SONARA. Построитель не подставляет средние значения.</span></div>`;
  const need = Library.missing(Engine.whyIds(db, set, i));
  if (need.length) { Library.curves(need).then(() => { if (S.set === set) detail(); }, (e) => { S.offline = e.message; render(); }); return `<div class="sb-progress" role="status">${icon("loader-circle", "sb-spin")}<strong>Сравниваю с другими треками</strong></div>`; }
  const w = Engine.why(db, set, i), s = w.slot, anchor = set.recipe.refs.find((x) => x.id === id), li = (v, tx) => `<li><span data-v="${v}">${icon(v === "good" ? "check" : "info")}</span><span>${tx}</span></li>`;
  const nb = [i ? i - 1 : null, i < set.items.length - 1 ? i : null].filter((x) => x != null).map((k) => seamOf(k).verdict), clean = nb.every((v) => v === "good");
  const lineOk = w.line <= Engine.T.line;
  return `<div class="sb-head">${playButton(`b${id}`, t.name, "Трек целиком")}<strong>${esc(t.name)}<small>Место ${i + 1} · ${mmss(t.dur)} · ${t.x.toUpperCase()} · ${num(t.bpm)} BPM</small></strong></div>
  <h3>Почему он здесь</h3><ul class="sb-why" style="margin-top:0">
  ${anchor ? li("good", `Это твоя опора: «${ROLE[anchor.role].toLowerCase()}».`) : w.pinned ? li("good", "Ты закрепил его на этом месте.") : ""}
  ${li(lineOk ? "good" : "ok", `Линия здесь просит ${Math.round(s.line)}. Громкость ${t.pct.lufs}, частота атак ${t.pct.ons}: ${lineOk ? "попадает по обеим." : `мимо на ${Math.ceil(w.line)}.${w.pinned ? "" : ` Ближе к линии с чистыми стыками${set.keys ? " и близкой тональностью" : ""} не нашлось.`}`}`)}
  ${set.recipe.refs.length ? li(w.kin <= Engine.T.kin ? "good" : "ok", anchor && set.recipe.refs.length === 1 ? "Характер задаёт он сам." : `По характеру ближе к цели этого места, чем ${w.kinRank} % библиотеки.`) : ""}
  ${li(w.tempo <= set.recipe.step ? "good" : "ok", `Темп ${num(t.bpm)} при плане ${num(s.bpm)}.`)}
  ${set.keys ? li(w.jump == null || w.jump <= 1 ? "good" : "ok", i ? `Тональность ${w.prevKey} → ${t.key}: ${keyMove(w.prevKey, t.key)}. План здесь ${w.want}.` : `Тональность ${t.key}: от неё идёт весь сет.`) : ""}
  ${li(clean ? "good" : "ok", clean ? "Стыки с соседями подходят." : "Стык с соседом требует проверки: открой вкладку «Стык».")}
  ${t.p05 < 0 ? li("ok", `Местами противофаза (${num(t.p05, 2)}): проверь в моно.`) : ""}</ul>
  ${S.models ? `<div class="sb-example" style="margin-top:12px"><div class="sb-row"><b>Что добавят модели</b>${EX}</div><p>Звучание: сходство с опорой ${num(fake(id, 3, 0.62, 0.9), 2)} <small>MuQ</small></p><p>Стиль: Minimal ${Math.round(fake(id, 4, 40, 80))} %, Tech House ${Math.round(fake(id, 5, 8, 18))} % <small>MAEST</small></p><p>Энергия ${num(fake(id, 6, 0.4, 0.9), 2)}, танцевальность ${num(fake(id, 7, 0.5, 0.95), 2)} <small>Rhythm Lab</small></p><p>Порядок треков от этого не изменился: модели не подключены.</p></div>` : ""}
  <h3>Характер <small>закрашено: трек, пунктир: цель этого места</small></h3>${radar(t, s.kin)}
  <h3>Как отсеивались кандидаты</h3><div class="sb-funnel">${w.funnel.map(([n, c]) => `<div><span>${n}</span><span><i style="width:${Math.max(0.5, (c / w.funnel[0][1]) * 100)}%"></i></span><b>${c}</b></div>`).join("")}</div>
  ${anchor || !w.alternatives.length ? "" : `<h3>Другие на это место <small>два значка: стык слева и справа</small></h3>${w.alternatives.map((a) => `<div class="sb-alt">${playButton(`b${a.id}`, T(a.id).name, "Трек целиком", "sb-small")}<span title="${esc(T(a.id).name)}">${esc(T(a.id).name)}</span><em><b data-v="${a.a}" title="${VERDICT[a.a][1]}">${icon(VERDICT[a.a][0])}</b><b data-v="${a.b}" title="${VERDICT[a.b][1]}">${icon(VERDICT[a.b][0])}</b></em><button type="button" data-act="swap" data-id="${a.id}">Поставить</button></div>`).join("")}`}`;
}

/* ---------- разбор стыка ---------- */

function seamChart(q, a, b) {
  const W = Math.max(340, $("#detail").clientWidth - 30), pre = 14, post = 14, L = 34, R = 4, w = W - L - R, X = (s) => L + ((s + pre) / (q.seconds + pre + post)) * w, rate = q.tempo.ratio, lane = 78, own = S.scale === "own";
  const lo = own ? -15 : -30, hi = own ? 4 : -4, y0 = [S.models ? 40 : 16, (S.models ? 40 : 16) + lane + 46], Y = (v, k) => y0[k] + lane - ((Engine.clamp(v, lo, hi) - lo) / (hi - lo)) * lane;
  const H = y0[1] + lane + 38;
  let s = `<svg class="sb-seamsvg" viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Конец первого и начало второго трека: громкость, атаки и такты"><rect class="over" x="${X(0)}" y="${y0[0] - 12}" width="${X(q.seconds) - X(0)}" height="${H - y0[0] - 10}"/>`;
  [[a, "var(--deck-a)", (x) => q.from + x, 0], [b, "var(--deck-b)", (x) => q.into + x * rate, 1]].forEach(([t, color, at, k]) => {
    const from = Math.max(-pre, k ? (t.start - q.into) / rate : -pre), to = Math.min(q.seconds + post, k ? q.seconds + post : t.end - q.from), pts = [];
    for (let x = from; x <= to; x += 0.5) pts.push(`${X(x).toFixed(1)},${Y(Engine.loud(t, at(x)) - (own ? t.lufs : 0), k).toFixed(1)}`);
    const zero = own ? 0 : t.lufs, floor = y0[k] + lane;
    t.downs.forEach((d) => { const x = k ? (d - q.into) / rate : d - q.from; if (x >= from && x <= to) s += `<line class="bar" x1="${X(x)}" x2="${X(x)}" y1="${floor}" y2="${floor + 7}"/>`; });
    s += `<path d="M${X(from)},${floor} L${pts.join(" L")} L${X(to)},${floor} Z" fill="${color}" opacity=".18"/><path d="M${pts.join(" L")}" fill="none" stroke="${color}" stroke-width="2"/><line class="zero" x1="${L}" x2="${W - R}" y1="${Y(zero, k)}" y2="${Y(zero, k)}"/>`;
    s += `<text x="${L - 5}" y="${Y(zero, k) + 4}" text-anchor="end">${own ? "0" : Math.round(zero)}</text><text x="${L - 5}" y="${floor}" text-anchor="end">${lo}</text>`;
    let ticks = ""; for (const o of Engine.inside(t.onsets, at(from), at(to))) { const x = X(k ? (o - q.into) / rate : o - q.from).toFixed(1); ticks += `M${x},${floor + 10}v10`; }
    s += `<path d="${ticks}" stroke="${color}" stroke-width="1" opacity=".85"/><text x="${L}" y="${y0[k] - 3}" style="fill:var(--text-strong);font-weight:600"><tspan style="fill:${color}">■ </tspan>${k ? "Начало" : "Конец"}: ${esc(t.t.slice(0, 38))}</text>`;
    if (S.models) { const yy = k ? y0[1] - 28 : 8, parts = k ? [["Вступление", 0, q.seconds * 0.8], ["Основная часть", q.seconds * 0.8, q.seconds + post]] : [["Основная часть", -pre, -4], ["Концовка", -4, to]]; for (const [n, p, r] of parts) s += `<rect x="${X(p) + 1}" y="${yy}" width="${Math.max(2, X(r) - X(p) - 2)}" height="15" rx="3" style="fill:var(--preset-texture-bg);stroke:var(--preset-texture-border);stroke-dasharray:3 2"/><text x="${X(p) + 6}" y="${yy + 11}" style="fill:var(--preset-texture-text)">${X(r) - X(p) > 105 ? `${n} · пример` : ""}</text>`; }
  });
  s += `<text x="${X(0)}" y="${H - 4}" text-anchor="middle">вход</text><text x="${X(q.seconds)}" y="${H - 4}" text-anchor="middle">${q.bars} тактов, ${Math.round(q.seconds)} с</text></svg>`;
  return s;
}
function gauges(q) {
  const E = Engine.T, g = "var(--seam-good)", o = "var(--seam-ok)", b = "var(--seam-bad)", u = "var(--seam-unsure)", state = (k) => q.checks.find((c) => c.key === k);
  const two = (lim, a, c) => [[-lim, -c, b], [-c, -a, o], [-a, a, g], [a, c, o], [c, lim, b]];
  const rows = [["tempo", "Темп", q.tempo.percent, two(6, E.tempoGood, E.tempoOk)], ["shape", "Громкость после", Math.abs(q.hole) > Math.abs(q.step) && q.hole < E.holeOk ? q.hole : q.step, two(8, E.stepGood, E.stepOk)], ["onsets", "Атаки вместе", q.union, [[0, E.denseOk, g], [E.denseOk, E.dense, o], [E.dense, 12, b]]], ["grid", "Ровные удары", Math.min(q.gridA ?? 0, q.gridB ?? 0) * 100, [[0, E.grid * 100, u], [E.grid * 100, E.gridOk * 100, o], [E.gridOk * 100, 100, g]]]];
  return rows.map(([k, name, v, z]) => { const lo = z[0][0], hi = z[z.length - 1][1], p = (x) => ((Engine.clamp(x, lo, hi) - lo) / (hi - lo)) * 100, c = state(k); return `<div class="sb-gauge" title="${esc(c.text)}"><header><span>${name}</span><b data-v="${c.state}">${c.value}</b></header><div class="zone" style="background:linear-gradient(90deg,${z.map(([a, e, col]) => `${col} ${p(a)}% ${p(e)}%`).join(",")})"><i style="left:${p(v)}%"></i></div></div>`; }).join("");
}
function seamTab() {
  const i = S.seam, q = seamOf(i), a = T(q.a), b = T(q.b), clip = q.missing ? null : `s${q.a}-${q.b}-${q.bars}-${q.option}`, auto = S.shift[seamKey(i)] == null, h = S.heard[seamKey(i)];
  const lead = { good: "Можно сводить как есть.", ok: "Сведётся, но есть слабое место.", unsure: "Чисел мало для уверенного вывода.", bad: "Лучше поменять один из треков." }[q.verdict];
  let out = `<div class="sb-row"><button type="button" class="icon-button sb-small" data-act="seam" data-i="${i - 1}" ${i ? "" : "disabled"} title="Предыдущий стык" aria-label="Предыдущий стык">${icon("chevron-left")}</button><b class="sb-num">Стык ${i + 1} → ${i + 2}</b><button type="button" class="icon-button sb-small" data-act="seam" data-i="${i + 1}" ${i < S.set.items.length - 2 ? "" : "disabled"} title="Следующий стык" aria-label="Следующий стык">${icon("chevron-right")}</button>${clip ? `${playButton(clip, `Стык ${i + 1} → ${i + 2}`, "Темп подогнан, громкость уравнена, эквалайзера нет", "sb-small")}<span class="sb-hint">Послушать стык</span>` : ""}</div>
  <div class="sb-verdict" data-v="${q.verdict}">${icon(VERDICT[q.verdict][0])}<div><strong>${VERDICT[q.verdict][1]}</strong><p>${lead} ${esc(q.checks[0].state === "good" ? "Темп, громкость, атаки и сетка в порядке." : q.checks[0].text)}</p></div></div>`;
  if (q.missing) return out + '<div class="empty-state"><strong>Нет кривых для сравнения</strong><span>Нужны ход громкости, атаки и сетка обоих треков.</span></div>';
  out += `<div class="sb-row" style="justify-content:space-between"><div class="segmented" style="grid-template-columns:auto auto" role="group" aria-label="Шкала громкости"><button type="button" data-act="scale" data-v2="own" class="${S.scale === "own" ? "active" : ""}" aria-pressed="${S.scale === "own"}" title="0 — обычный уровень самого трека. По этой шкале делается вывод.">К своему уровню</button><button type="button" data-act="scale" data-v2="lufs" class="${S.scale === "lufs" ? "active" : ""}" aria-pressed="${S.scale === "lufs"}" title="Как записано в файле, без подстройки гейна">LUFS файла</button></div></div>${seamChart(q, a, b)}
  <div class="sb-row"><span class="sb-hint">Вход второго за ${mmss(a.end - q.from)} до конца первого</span><button type="button" data-act="shift" data-v2="-1" ${q.option > 0 ? "" : "disabled"} title="Начать сведение на 4 такта раньше">− 4 такта</button><button type="button" data-act="shift" data-v2="1" ${q.option < q.options - 1 ? "" : "disabled"} title="Начать сведение на 4 такта позже">+ 4 такта</button>${auto ? "" : `<button type="button" data-act="shift" data-v2="auto">Вернуть лучшую точку</button>`}</div>
  ${S.models ? `<div class="sb-example" style="margin-top:10px"><div class="sb-row"><b>С моделями</b>${EX}</div><p>SheetSage2 ставит начало концовки за 4 с до точки входа. Граница берётся у модели, громкость и атаки в ней у SONARA.</p><p>Вокал первого заканчивается до входа второго.</p></div>` : ""}
  <h3>Четыре проверки <small>решает худшая</small></h3><div class="sb-gauges">${gauges(q)}</div>
  ${S.set.keys && a.key && b.key ? `<div class="sb-note"><b>Тональность:</b> ${a.key} → ${b.key}, ${keyMove(a.key, b.key)}. На вывод о стыке не влияет.</div>` : ""}
  <div class="sb-note"><b>Гейн:</b> ${Math.abs(q.gain) < 0.5 ? "файлы одинаковой громкости, крутить не нужно." : `${q.gain > 0 ? "подними" : "убавь"} второй на ${num(Math.abs(q.gain))} дБ.`} На вывод это не влияет: «Громкость после» выше уже без этой разницы.</div>
  ${q.whole.length ? `<div class="sb-note"><b>По трекам в целом.</b> Хода по времени у этих полей нет, про сам стык они не говорят.<ul>${q.whole.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
  <h3>Твоё решение на слух</h3><div class="sb-row"><button type="button" data-act="heard" data-v2="yes" class="${h === "yes" ? "active" : ""}" aria-pressed="${h === "yes"}">Годится</button><button type="button" data-act="heard" data-v2="no" class="${h === "no" ? "intent-remove" : ""}" aria-pressed="${h === "no"}">Не годится</button><span class="sb-hint">По этим ответам потом уточним пороги.</span></div>`;
  return out;
}
function detail() {
  const el = $("#detail"), key = `${S.tab}${S.slot}${S.seam}`, keep = el.dataset.key === key ? $("#detail .sb-body")?.scrollTop || 0 : 0; el.dataset.key = key;
  const has = S.set && S.view !== "calc";
  el.innerHTML = `<div class="panel-title">${icon("activity")}<h2>Разбор</h2></div><div class="sb-tabs" role="group" aria-label="Что разбираем"><button type="button" class="model-search-tab ${S.tab === "track" ? "active" : ""}" aria-pressed="${S.tab === "track"}" data-act="tab" data-v2="track">Трек</button><button type="button" class="model-search-tab ${S.tab === "seam" ? "active" : ""}" aria-pressed="${S.tab === "seam"}" data-act="tab" data-v2="seam">Стык</button></div><div class="sb-body">${has ? (S.tab === "track" ? trackTab() : seamTab()) : `<div class="empty-state"><span>${S.view === "calc" ? "Разбор появится, когда сет будет собран." : "Собери сет, и здесь будет видно, почему выбран каждый трек и как сводятся соседи."}</span></div>`}</div>`;
  $("#detail .sb-body").scrollTop = keep;
}

/* ---------- дека ---------- */
const inSet = () => (S.set ? S.set.items.filter((x) => x > 0) : []);
Deck.bpm = (clip) => T(parseInt(clip.slice(1)))?.bpm;
Deck.neighbours = () => { const l = inSet(), i = l.indexOf(+(Player.clip || "").slice(1)), go = (j) => (i >= 0 && l[j] ? [`b${l[j]}`, T(l[j]).name, `Место ${S.set.items.indexOf(l[j]) + 1} в сете`] : null); return [go(i - 1), go(i + 1)]; };
let followed = null;
document.addEventListener("click", (e) => { if (e.target.closest("[data-clip]")) followed = null; }, true); // нажатый «плей» всегда ведёт разбор за собой
document.addEventListener("playersync", () => {
  if (Player.clip === followed || Player.audio.paused || !S.set || S.view === "calc") return;
  followed = Player.clip;
  const i = S.set.items.indexOf(+Player.clip.slice(1)), k = S.set.items.findIndex((id, j) => Player.clip.startsWith(`s${id}-${S.set.items[j + 1]}-`));
  if (i < 0 && k < 0) return; // трек не из этого сета, например вариант на замену
  if (i >= 0) { S.slot = i; S.tab = "track"; } else { S.seam = k; S.tab = "seam"; }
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
  models: (d) => { S.models = d.v2 === "1"; }, build: () => { build(); return true; }, stop: () => { stop(); return true; },
  reset: () => { S.demo = "empty"; setView("empty"); return true; }, example: () => { S.demo = "ready"; setView("ready"); return true; }, widen: () => { Object.assign(S.recipe, { bpmFrom: 124, bpmTo: 128, step: 3 }); S.demo = "empty"; build(); return true; },
  track: (d) => { S.slot = +d.i; S.tab = "track"; }, seam: (d) => { S.seam = +d.i; S.tab = "seam"; }, tab: (d) => { S.tab = d.v2; }, scale: (d) => { S.scale = d.v2; },
  shape: (d) => { S.recipe.shape = d.v2; S.recipe.points = [...SHAPES[d.v2].points]; S.stale = !!S.set; }, opt: (d) => { S.recipe[d.key] = Number.isNaN(+d.v2) ? d.v2 : +d.v2; S.stale = !!S.set; },
  count: (d) => { S.recipe.count = Engine.clamp(S.recipe.count + +d.v2, 4, 24); S.recipe.pins = S.recipe.pins.filter((p) => p.slot < S.recipe.count); S.stale = !!S.set; },
  ref: (d) => { const t = T(+d.id), r = S.recipe; if (!r.refs.length) { r.bpmFrom = Math.round(t.bpm * 2) / 2; r.bpmTo = r.bpmFrom + 3; } r.refs.push({ id: t.id, role: r.refs.some((x) => x.role === "start") ? "in" : "start" }); S.query = ""; S.stale = !!S.set; },
  unref: (d) => { S.recipe.refs.splice(+d.i, 1); S.stale = !!S.set; },
  pin: (d) => { const i = +d.i, id = S.set.items[i], r = S.recipe, was = S.set.fixed.includes(i); r.pins = r.pins.filter((p) => p.slot !== i && p.id !== id); r.refs = was ? r.refs.filter((x) => x.id !== id) : r.refs; S.set.fixed = S.set.fixed.filter((x) => x !== i); if (!was) { r.pins.push({ slot: i, id }); S.set.fixed.push(i); } },
  ban: (d) => { const id = S.set.items[+d.i], r = S.recipe; r.pins = r.pins.filter((p) => p.id !== id); r.refs = r.refs.filter((x) => x.id !== id); if (id > 0) r.banned.push(id); build(); return true; },
  swap: (d) => { const r = S.recipe, i = S.slot; r.pins = r.pins.filter((p) => p.slot !== i && p.id !== +d.id); r.pins.push({ slot: i, id: +d.id }); build(); return true; },
  take: (d) => { const id = +d.id; if (S.taken.has(id)) Host.send("remove", { ids: [id] }); else give([id]); }, takeall: () => { give(S.set.items.filter((id) => id > 0 && !S.taken.has(id))); },
  retry: () => { load(); return true; },
  heard: (d) => { const k = seamKey(S.seam); S.heard[k] === d.v2 ? delete S.heard[k] : (S.heard[k] = d.v2); },
  shift: (d) => { const k = seamKey(S.seam); if (d.v2 === "auto") delete S.shift[k]; else S.shift[k] = seamOf(S.seam).option + +d.v2; },

  step: (d) => {
    if (d.go === "recipe") $("#find").focus(); else if (d.go === "line") $("#line-field button.active, #line-field button").focus(); else if (d.go === "build") { if (!S.set || S.stale) build(); else $("#set .sb-body").scrollTop = 0; }
    else if (!S.set) return true; else if (d.go === "seams") { const k = S.set.items.slice(1).findIndex((_, i) => seamOf(i).verdict !== "good" && !S.heard[seamKey(i)]); S.seam = k < 0 ? 0 : k; S.tab = "seam"; return false; } else $("#done").scrollIntoView({ block: "end" });
    return true;
  },
};
document.addEventListener("click", (e) => {
  if (e.target.closest(".deck")) return;
  const b = e.target.closest("[data-act]"); if (!e.target.closest(".sb-find") && $("#found")) $("#found").hidden = true;
  if (!b || b.disabled) return; e.stopPropagation(); if (!act[b.dataset.act](b.dataset)) render();
});
document.addEventListener("keydown", (e) => { const g = e.target.closest?.(".sb-seammark"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); act.seam(g.dataset); render(); $(`.sb-seammark[data-i="${g.dataset.i}"]`)?.focus(); } });
function render() { mockbar(); hero(); steps(); recipe(); setPanel(); detail(); Player.sync(); keep(); }
/* Текущий сет живёт в приложении: туда уходят строки библиотеки, обратно приходит его состав. */
async function give(ids) {
  if (!ids.length) return;
  try { Host.send("add", { tracks: await (await api("/api/set/tracks", { catalog_uuid: Library.catalog, tracks: Object.fromEntries(ids.map((id) => [id, T(id).uuid])) })).json(), order: ids }); }
  catch (e) { S.view = "error"; S.error = e.message; render(); }
}
/* Собранный сет переживает переход на соседние страницы: он хранится до закрытия вкладки браузера. */
const KEEP = "djts-set";
function keep() {
  if (S.view === "calc" || !Library.catalog || S.set?.items.includes(-1)) return;
  const { recipe, set, stale, heard, shift, tab, slot, seam, demo } = S, uuids = [...(set?.items || []), ...recipe.refs.map((x) => x.id)].map((id) => [id, T(id)?.uuid]);
  try { sessionStorage.setItem(KEEP, JSON.stringify({ catalog: Library.catalog, uuids, state: { recipe, set, stale, heard, shift, tab, slot, seam, demo } })); } catch { /* без хранилища просто не запомним */ }
}
async function restore() {
  let was; try { was = JSON.parse(sessionStorage.getItem(KEEP)); } catch { return; }
  if (!was || was.catalog !== Library.catalog || was.uuids.some(([id, uuid]) => T(id)?.uuid !== uuid)) return;
  if (was.state.set) await Library.curves(was.state.set.items);
  Object.assign(S, was.state, { view: was.state.set ? "ready" : "empty" });
}
async function load() {
  S.loading = !db.tracks.length; S.offline = ""; render();
  try { const first = !Library.catalog; await sync(); if (first) await restore(); } catch (e) { S.offline = e.message; }
  S.loading = false; render();
}
let wait; addEventListener("resize", () => { clearTimeout(wait); wait = setTimeout(() => { if (S.set || S.view !== "calc") { hero(); detail(); } }, 120); });
Host.on({
  playlist: (m) => { S.taken = new Set(m.ids); render(); },
  shown: () => { if (S.view !== "calc") load(); },
  hidden: () => Player.audio.pause(),
});
load();
