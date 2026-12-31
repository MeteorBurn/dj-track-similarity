"use strict";
docHeader();
let db = Library.db; const n1 = (v, d = 1) => v.toFixed(d).replace(".", ",").replace("-", "−");
const F = {
  lufs: ["LUFS", (v) => n1(v)], stm: ["LUFS", (v) => n1(v)], mom: ["LUFS", (v) => n1(v)], tp: ["dBTP", (v) => n1(v)], crest: ["дБ", (v) => n1(v)], crestF: ["дБ", (v) => n1(v)], lra: ["LU", (v) => n1(v)],
  side: ["%", (v) => n1(v * 100)], sideLow: ["%", (v) => n1(v * 100, 2)], corr: ["", (v) => n1(v, 2)], p05: ["", (v) => n1(v, 2)], cent: ["Гц", (v) => Math.round(v)], flat: ["", (v) => n1(v, 3)], bass: ["дБ", (v) => n1(v)], high: ["дБ", (v) => n1(v)], ons: ["в с", (v) => n1(v)], perc: ["%", (v) => Math.round(v * 100)], front: ["%", (v) => n1(v * 100)], bpm: ["BPM", (v) => n1(v)],
};
const q = (k, p) => { const a = db.sorted[k]; return a[Math.round(p * (a.length - 1))]; };
const TEXT = { conf: "не читаем", key: "1A … 12A, 1B … 12B", kn: "слово", kc: "0 … 1, список", pc: "слово", cc: "1,2 … <b>1,7</b> … 2,0 в с", ds: "0,05 … <b>0,16</b> … 0,34" };
function scaleText(k) {
  if (k in TEXT) return TEXT[k];
  if (!(k in F)) return "по времени";
  if (!db.sorted[k].length) return "—";
  const [unit, format] = F[k];
  return `${format(q(k, 0.05))} … <b>${format(q(k, 0.5))}</b> … ${format(q(k, 0.95))} ${unit}`;
}
// [ключ, поле, на слух, роль, влияет, пусто / слабый темп]
// заголовок блока и что слышно на низком, среднем и высоком
const LISTEN = {
  lufs: ["Громкость трека","Низкое: звук мягче и дальше, хочется прибавить. Среднее: обычная громкость. Высокое: звук стоит вплотную и давит. Ручку громкости не трогай."],
  crestF: ["Пики над фоном","Низкое: ровная плотная стена, бочка не выделяется. Среднее: удары слышны отдельно. Высокое: удары торчат и щёлкают, между ними воздух."],
  lra: ["Перепад тихих и громких частей","Сначала 10 с тихого места, потом 10 с громкого. Низкое: сила звука почти не меняется. Среднее: заметно прибавляет. Высокое: резкий скачок."],
  side: ["Ширина","Слушай в наушниках. Низкое: всё в середине головы, как из одной колонки. Среднее: хэты и эхо немного по бокам. Высокое: эффекты и пэды явно слева и справа."],
  sideLow: ["Ширина низа","Сначала 10 с стерео, потом тот же кусок в моно. Низкое и среднее: бас в моно не меняется. Высокое: бас в моно слабеет или меняет окраску."],
  p05: ["Риск провала в моно","Сначала 10 с стерео, потом тот же кусок в моно. Здесь наоборот, низкое хуже: в моно часть звука пропадает. Среднее: чуть тише. Высокое: ничего не пропадает."],
  cent: ["Яркость","Низкое: темно и глухо, как за дверью. Среднее: верх и низ в равновесии. Высокое: звонко, хэты и шипящие впереди."],
  bass: ["Сколько низа относительно середины","Низкое: впереди синты, аккорды, голос. Среднее: бас и середина на равных. Высокое: ведут бас и бочка."],
  flat: ["Шумность","Низкое: чистые тоны, шипения почти нет. Среднее: ноты и шорох вместе. Высокое: много шипения или перегруза."],
  ons: ["Частота атак","Низкое: просторно, каждый звук отдельно. Среднее: обычный танцевальный рисунок. Высокое: суетно, мелкая перкуссия заполняет паузы."],
  perc: ["Доля ударного","Сравнивай не число ударных, а какие они: хвост гулкой бочки считается тянущимся звуком. Низкое: гулко и слитно, бочка и бас тянутся. Среднее: поровну. Высокое: сухо, впереди короткие удары, щелчки и хэты."],
  front: ["Меняющийся передний план","Слушай всё, что выше баса. Низкое: одна и та же петля крутится почти без изменений. Среднее: петля и редкие вставки. Высокое: голос, соло или партия, которая всё время идёт по-новому."],
  bpm: ["Темп","Низкое: шаг спокойнее. Среднее: привычный клубный шаг. Высокое: шаг заметно торопит. Постучи в такт и сверь число."],
};
const G = [
  ["g1", "1. Громкость", "Насколько громким трек кажется целиком и как эта громкость идёт по времени.", [
    ["lufs", "integrated_loudness_lufs", "Тише и мягче или громче и напористее, трек целиком", "Настройка: ось линии развития. Ещё подсказка по гейну", "Развитие сета, гейн на стыке", "Пусто: трек сам не предлагается"],
    ["lc", "loudness_curve", "Где трек дышит: вступление, брейк, спад в конце", "Переход", "Точка вывода, ступенька и провал на стыке, график в карточке", "Пусто: стык получает «нет данных»"],
    ["stm", "loudness_short_term_max_db", "Самое громкое место за 3 с", "Справка. Повторяет LUFS (0,96)", "Ни на что", "Не показываем"],
    ["mom", "max_momentary_loudness_lufs", "Самый громкий миг за 0,4 с", "Справка. Повторяет LUFS (0,91)", "Ни на что", "Не показываем"],
    ["tp", "true_peak_dbtp", "На слух не определить", "Справка: у 56 % треков выше 0", "Ни на что", "Не показываем"]],
    ["lufs"]],
  ["g2", "2. Динамика", "Есть ли у ударов место, чтобы выстрелить, и сильно ли отличаются тихие и громкие части.", [
    ["crestF", "crest_factor_frame_mean_db", "Низкое: плотная стена. Высокое: щелчки и бочка выпирают из фона", "Скрытый расчёт: ось характера «Пики»", "Выбор трека", "Пусто: ось пропускаем, решают остальные четыре"],
    ["lra", "loudness_range_lu", "Низкое: трек идёт ровно. Высокое: есть глубокий брейк или долгий разгон", "Признак для Rhythm Lab и строка в справке о треке", "Не выбирает трек. Где перепад, видно на кривой", "Пусто: строки нет"],
    ["crest", "crest_factor_db", "То же, что громкость, только наоборот", "Не используем: повторяет LUFS (−0,91)", "Ни на что", "Не показываем"]],
    ["crestF","lra"]],
  ["g3", "3. Стерео", "Насколько звук раскрыт в стороны и что с ним станет в моно.", [
    ["side", "stereo_side_ratio", "0: всё в центре. Больше: пэды и эффекты расходятся в стороны", "Скрытый расчёт: ось характера «Ширина»", "Выбор трека", "Пусто: ось пропускаем"],
    ["sideLow", "stereo_side_ratio_low", "Бас стоит в центре или расползается. В моно широкий бас слабеет", "Предупреждение выше 5 %", "Подсказка у стыка: «по треку в целом»", "Пусто: «моно не проверено»"],
    ["p05", "stereo_correlation_p05", "Ниже нуля: в отдельные моменты часть звука исчезает в моно", "Предупреждение ниже 0", "Значок в карточке, подсказка у стыка", "Пусто: «моно не проверено»"],
    ["corr", "stereo_correlation_mean", "То же, что ширина, только наоборот", "Не используем: повторяет ширину (−0,81)", "Ни на что", "Не показываем"]],
    ["side","sideLow","p05"]],
  ["g4", "4. Тембр", "Тёмный или яркий, чистый или шумный, сколько низа относительно середины.", [
    ["cent", "spectral_centroid_hz", "Низкое: глухо и темно. Высокое: много верха, хэтов, воздуха", "Скрытый расчёт: ось характера «Яркость». Настройка в расширенных: «ярче» или «темнее» к концу", "Выбор трека", "Пусто: ось пропускаем"],
    ["bass", "mel_bands_mean_blob: низ минус середина", "Высокое: бас и бочка впереди. Низкое: впереди голос, синты, аккорды", "Скрытый расчёт: ось характера «Низ»", "Выбор трека", "Пусто: ось пропускаем"],
    ["high", "mel_bands_mean_blob: верх минус среднее", "Почти то же, что яркость (0,93)", "Признак для Rhythm Lab", "Ни на что", "Не показываем"],
    ["flat", "spectral_flatness", "Низкое: слышны ноты. Высокое: шорох, шипение, перегруз", "Признак для Rhythm Lab. Повторяет яркость (0,84)", "Ни на что", "Не показываем"]],
    ["cent","bass","flat"]],
  ["g5", "5. Атаки и ударные", "Как часто что-то начинается и сколько в звуке ударного.", [
    ["ons", "onset_density_per_second", "Низкое: редкие события, много воздуха. Высокое: суета, дробь, мелкая перкуссия", "Настройка: вторая ось линии развития", "Развитие сета", "Пусто: трек сам не предлагается"],
    ["onsets", "onsets", "Где именно стоят удары и ноты", "Переход", "«Атаки вместе» и проверка сетки на стыке", "Пусто: проверку пропускаем и пишем об этом"],
    ["front", "repet_foreground_ratio", "Низкое: петли. Высокое: голос, соло, меняющаяся партия", "Настройка в расширенных: «More changing foreground» или «More loop-based». В характер войдёт, только если разницу слышно", "Выбор трека, если включить настройку", "Пусто: ось пропускаем"],
    ["perc", "hpss_percussive_ratio", "Низкое: тянется, поёт, гудит. Высокое: стучит и щёлкает", "Скрытый расчёт: ось характера «Ударность». Настройка в расширенных", "Выбор трека", "Пусто: ось пропускаем"]],
    ["ons","perc","front"]],
  ["g6", "6. Темп и сетка", "С какой скоростью идёт трек и где стоят удары.", [
    ["bpm", "detected_bpm", "Скорость. Проверено тобой: число практически точное", "Настройка: темп в начале и в конце. По умолчанию растёт", "Выбор трека, подстройка на стыке", "Пусто: трек сам не предлагается, стык «нет данных»"],
    ["conf", "bpm_confidence", "На слух ничему не соответствует", "Не используем: по твоей проверке не отражает действительность", "Ни на что", "Не показываем"],
    ["beats", "beat_times_sec", "Удары, под которые кивает голова", "Переход", "Проверка сетки на стыке", "Пусто: «Проверь на слух»"],
    ["downs", "downbeats", "«Раз» в каждом такте", "Переход", "Метки тактов на графике. Точки входа и вывода, если нет фраз", "Пусто: вход с начала звука, без привязки к такту"],
    ["phrases", "four_bar_starts", "Где начинается каждая фраза из 4 тактов", "Переход", "Точка вывода и точка входа, шаг кнопок ± 4 такта", "Пусто: считаем такты от конца трека"],
    ["parts", "segments", "Вступление, дроп, брейк, концовка", "Переход", "Полоска разделов на графике стыка. Точку вывода не выбирает: концовка короче 16 тактов у половины треков", "Пусто: полоски нет"],
    ["bars", "bar_low_db", "В каких тактах играет бас", "Переход", "Строка «Bass» у стыка: сколько тактов басы звучат вместе и где их менять. На вывод не влияет", "Пусто: строки нет"]],
    ["bpm"]],
  ["g7", "7. Тональность", "В какой тональности трек. Участвует, только если включить настройку.", [
    ["key", "detected_key_camelot", "Соседние коды Camelot, например 8A и 9A, звучат вместе без спора нот", "Настройка: выключить, авто или задать самому", "Выбор трека. В авто идёт за линией сета. Подпись на стыке", "Пусто: трек не отсеивается, но уступает тем, кто рядом"],
    ["kn", "detected_key_name", "То же самое словами: A minor вместо 8A", "Справка. Повторяет Camelot", "Ни на что", "Не показываем"],
    ["kc", "key_confidence, key_candidates_json", "На слух не определить", "Не используем: число говорит, насколько трек похож на профиль тональности, а не верна ли она", "Ни на что", "Не показываем"],
    ["pc", "predominant_chord", "Самый частый аккорд", "Не используем: звучит в среднем 24 % времени (старый замер, 1000 треков), тональность трека не описывает", "Ни на что", "Не показываем"],
    ["cc", "chord_changes_per_second", "Как часто меняется гармония", "Не используем: у большинства 0,6–0,9 смены на удар, различать почти нечего", "Ни на что", "Не показываем"],
    ["ds", "dissonance_score", "Резкость созвучий", "Не используем: почти повторяет «Низ» (−0,79)", "Ни на что", "Не показываем"]],
    []],
];
const ROLECLS = { Настройка: "accent", Предупреждение: "warn" };
/* В этих блоках трек сравнивается сам с собой: тихое место с громким или стерео с моно. */
const HALVES = new Set(["lra", "p05", "sideLow"]);
/* Места в библиотеке для низкого, среднего и высокого. Самые края не берём: там странные файлы.
   Исключение: широкий низ и провал в моно слышны только у края. */
const GOALS = { sideLow: [10, 50, 100], p05: [1, 50, 90] };
/* Ближайшие к месту goal треки. Остальные качества ближе к середине, LUFS почти одинаковый. */
function nearest(k, goal, used, count) {
  const other = ["lufs", "ons", "cent", "bass", "crestF", "perc", "side"].filter((x) => x !== k), mid = db.sorted.lufs[db.sorted.lufs.length >> 1];
  const cost = (t) => (used.has(t.id) || t.pct[k] == null || !Engine.usable(t) ? 1e9 : Math.abs(t.pct[k] - goal) * 6 + (k === "lufs" || HALVES.has(k) ? 0 : Math.abs(t.lufs - mid) * 25) + other.reduce((s, x) => s + Math.abs((t.pct[x] ?? 50) - 50), 0) * 0.35);
  return db.tracks.map((t) => [cost(t), t]).sort((a, b) => a[0] - b[0]).slice(0, count).map((x) => x[1]);
}
const windows = (a, size) => Array.from({ length: Math.max(0, a.length - size + 1) }, (_, i) => a.slice(i, i + size).reduce((s, v) => s + v, 0) / size / 10);
/* Разница громкого и тихого места, которые сервер ставит рядом в отрывке. */
function leap(t) { const v = windows(t.lc, 8).slice(10, -20); return v.length ? Math.max(...v) - Math.min(...v) : 0; }
/* Где слушать трек: 20 секунд с обычной для него громкостью, чтобы не попасть в брейк. */
function mainPlace(t) {
  const from = Math.floor(t.dur * 0.25), v = windows(t.lc, 18).slice(from, Math.max(from + 1, Math.floor(t.dur * 0.8) - 20)).map((x) => Math.abs(x - t.lufs));
  return v.length ? from + v.indexOf(Math.min(...v)) : t.dur * 0.4;
}
async function pick(k, used) {
  const ids = [];
  for (const [i, goal] of (GOALS[k] || [3, 50, 97]).entries()) {
    const list = nearest(k, goal, used, k === "lra" ? 12 : 1);
    if (k === "lra") {
      // Одно число перепада обманывает, поэтому решает кривая. Два самых больших скачка пропускаем: это тишина внутри файла.
      await Library.curves(list.map((t) => t.id));
      list.sort((a, b) => leap(a) - leap(b));
    }
    const track = list[Math.floor((list.length - 1) * [0, 0.5, 0.82][i])];
    if (track && !used.has(track.id) && track.pct[k] != null) { used.add(track.id); ids.push(track.id); }
    else ids.push(null);
  }
  return ids;
}
/* Ещё по два трека на каждое место. На маленькой базе их может не хватить, тогда список короче. */
async function pickMore(k, used) {
  const levels = [];
  for (const [i, goal] of (GOALS[k] || [3, 50, 97]).entries()) {
    let list = nearest(k, goal, used, k === "lra" ? 12 : 2).filter((t) => !used.has(t.id) && t.pct[k] != null);
    if (k === "lra") {
      await Library.curves(list.map((t) => t.id));
      const from = Math.floor(list.length * [0, 0.45, 0.7][i]);
      list = list.sort((a, b) => leap(a) - leap(b)).slice(from, from + 2);
    }
    list.forEach((t) => used.add(t.id)); levels.push(list.map((t) => t.id));
  }
  return levels;
}
const names = ["Низкое", "Среднее", "Высокое"];
const row = (k, id, i, label) => {
  const r = db.byId.get(id), clip = HALVES.has(k) ? `x${{ lra: "loudness", sideLow: "bass" }[k] || "mono"}-${id}` : `b${id}`, name = esc(r.name);
  return `<div class="trk" data-row="${clip}">${playButton(clip, r.name, HALVES.has(k) ? (k === "lra" ? "10 с тихо, 10 с громко" : "10 с стерео, 10 с моно") : `${LISTEN[k][0]}: ${names[i].toLowerCase()}`)}${label}<span title="${name}">${name}</span><div class="bar" title="${r.pct[k]} из 100"><i style="left:${r.pct[k]}%"></i></div><b>${F[k][1](r[k])} ${F[k][0]}</b></div>`;
};
/* levels: по списку треков на низкое, среднее и высокое. Виден первый, остальные раскрывает кнопка. */
const listen = (k, levels) => `<div class="demo" data-listen="${k}"><h3>${icon("headphones")}${LISTEN[k][0]}</h3><p>${LISTEN[k][1]}</p>${levels.map(([first, ...rest], i) => {
  if (!first) return "";
  const more = `more-${k}-${i}`;
  return row(k, first, i, rest.length ? `<button type="button" class="trk-more" data-more="${more}" aria-expanded="false" aria-controls="${more}" aria-label="${names[i]}: ещё примеры" title="Показать ещё ${rest.length}">${names[i]}${icon("chevron-down")}</button>` : `<span class="sb-hint">${names[i]}</span>`)
    + (rest.length ? `<div id="${more}" hidden>${rest.map((id) => row(k, id, i, "<span></span>")).join("")}</div>` : "");
}).join("")}</div>`;
/* Блоки зависят от базы, поэтому рисуются после ответа сервера. */
async function show() {
  await Library.refresh();
  db = Library.db;
  $("#stamp").textContent = `Анализ SONARA есть у ${db.tracks.length.toLocaleString("ru")} из ${db.total.toLocaleString("ru")} треков.`;
  const chosen = {}, used = new Set();
  if (db.tracks.length < 40) {
    $("#stamp").append(" Для прослушивания примеров нужно хотя бы 40 треков с анализом.");
  } else {
    const keys = G.flatMap((g) => g[4]);
    for (const k of keys) chosen[k] = (await pick(k, used)).map((id) => [id]);
    for (const k of keys) (await pickMore(k, used)).forEach((ids, i) => chosen[k][i].push(...ids));
    await Library.curves([...used]);
  }
  renderGroups(chosen);
}

function renderGroups(chosen = {}) {
  $("#groups").innerHTML = G.map(([id, title, lead, rows, ex]) => `<section>
    <h2 id="${id}">${title}</h2><p>${lead}</p>
    <div class="tw"><table><thead><tr><th>Поле и роль</th><th>На слух</th><th>На что влияет</th><th>Шкала · 5 / 50 / 95 %</th></tr></thead>
    <tbody>${rows.map(([k, f, ear, role, on, none]) => `<tr data-field="${k}">
      <td><code>${f}</code><br><span class="sb-chip ${ROLECLS[role.split(/[ :]/)[0]] || ""}">${role.split(/[:.]/)[0].replace(/ (выше|ниже|для).*/, "")}</span></td>
      <td>${ear}</td>
      <td><b>${on}</b><div>${role.replace(/^(Настройка|Справка|Скрытый расчёт|Не используем)[:.]\s*|^Переход$/, "")}</div><small>${none}</small></td>
      <td class="sb-num">${scaleText(k)}</td></tr>`).join("")}</tbody></table></div>
    ${ex.filter((k) => chosen[k]?.some(([first]) => first)).map((k) => listen(k, chosen[k])).join("")}
    </section>`).join("");
  labelTables();
  filterFields();
  if (location.hash && !$("#field-query").value) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

function filterFields() {
  const query = $("#field-query").value.trim().toLowerCase();
  let count = 0;
  for (const group of $$("#groups section")) {
    const all = $("h2", group).textContent.toLowerCase().includes(query);
    const visible = new Set();
    for (const tr of $$("[data-field]", group)) {
      tr.hidden = !all && !tr.textContent.toLowerCase().includes(query);
      if (!tr.hidden) visible.add(tr.dataset.field);
    }
    for (const example of $$("[data-listen]", group)) example.hidden = !visible.has(example.dataset.listen);
    group.hidden = !visible.size;
    count += visible.size;
  }
  $("#field-count").textContent = count ? `Полей · ${count}` : "Совпадений нет";
}
$("#field-query").oninput = filterFields;
function clearFilter() {
  if (!$("#field-query").value) return;
  $("#field-query").value = "";
  filterFields();
}
$(".toc").addEventListener("click", (e) => { if (e.target.closest("a")) clearFilter(); });
$(".toc select").addEventListener("change", clearFilter, true);

/* Строка нажимается целиком, играет общая дека внизу. */
Deck.bpm = (clip) => db.byId.get(+clip.match(/\d+$/)[0])?.bpm;
Player.from = (clip) => (clip[0] === "b" ? mainPlace(db.byId.get(+clip.slice(1))) : 0);
Deck.neighbours = () => { const l = $$(".trk [data-clip]").filter((b) => b.offsetParent || b.dataset.clip === Player.clip), i = l.findIndex((b) => b.dataset.clip === Player.clip), go = (b) => (i >= 0 && b ? [b.dataset.clip, b.dataset.name, b.dataset.kind] : null); return [go(l[i - 1]), go(l[i + 1])]; };
document.addEventListener("click", (e) => {
  const more = e.target.closest("[data-more]");
  if (more) { const list = $("#" + more.dataset.more); list.hidden = !list.hidden; more.setAttribute("aria-expanded", !list.hidden); return; }
  const row = e.target.closest(".trk"); if (row) $("[data-clip]", row).click();
});
document.addEventListener("playersync", () => $$(".trk").forEach((row) => row.classList.toggle("on", row.dataset.row === Player.clip)));
Host.on({ hidden: () => Player.audio.pause(), shown: () => {} });
renderGroups();
show().catch((e) => {
  $("#stamp").innerHTML = `<span class="guess">Примеры недоступны. ${esc(e.message)}</span>`;
  renderGroups();
});
