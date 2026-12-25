"use strict";
docHeader();
let t = null;
const bar = (n, k, v, ref) => t.pct[k] == null ? `<div>${n} · нет данных</div>` : `<div class="sb-scale"><span>${n}</span><div class="bar">${ref != null ? `<u style="left:${ref}%"></u>` : ""}<i style="left:${t.pct[k]}%"></i></div><span class="val">${v}</span></div>`;
$("#d-line").innerHTML = `<div class="diagram-key"><span class="sb-chip example">Пример</span><b>● Громкость</b><b>◇ Частота атак</b><b>┄ Цель</b></div><svg viewBox="0 0 700 120" width="100%" height="120" role="img" aria-label="Линия сета: полоса допуска и пары отметок">
<path class="sb-band" d="M20,70 L240,28 L460,20 L680,62 L680,98 L460,56 L240,64 L20,106 Z"/><path class="sb-target" d="M20,88 L240,46 L460,38 L680,80"/>${[[60, 82, 76], [200, 50, 58], [340, 44, 38], [480, 30, 78], [620, 72, 66]].map(([x, a, b]) => `<line class="sb-stem" x1="${x}" x2="${x}" y1="${a}" y2="${b}"/><circle class="sb-loud" cx="${x}" cy="${a}" r="4.5"/><rect class="sb-ons" x="${x - 4}" y="${b - 4}" width="8" height="8" transform="rotate(45 ${x} ${b})"/>`).join("")}</svg>
<p class="sb-hint">Полоса вокруг цели показывает допустимое отклонение. У четвёртого трека громкость в пределах полосы, а атаки заметно реже, чем нужно.</p>`;
/* Живой пример: любой трек текущей базы. */
async function kinds() {
  await Library.refresh(); t = Library.db.tracks.find((x) => Engine.usable(x)); if (!t) {
    $("#kinds").innerHTML = '<tr><td colspan="4">Для живого примера нужен трек с анализом SONARA.</td></tr>'; return;
  }
  await Library.curves([t.id]);
  $("#kinds").innerHTML = [
  ["Громкость", "Точка на линии и кривая", `${spark(t, [t.start, t.end - 40])}`, "Место в библиотеке на линии, ход в карточке. Черты: где трек входит и уходит. LUFS числом только в гейне: «подними второй на 2,1 дБ»."],
  ["Динамика", "Угол фигуры характера", bar("Пики", "crestF", t.crestF == null ? "" : `${num(t.crestF)} дБ`, 40), "Только в разборе трека, один из пяти углов фигуры: закрашено трек, пунктиром цель. Шкала здесь показывает то же место в библиотеке."],
  ["Стерео", "Шкала и значок", bar("Ширина", "side", `${num(t.side * 100)} %`) + (t.p05 < 0 ? '<span class="sb-chip warn" style="margin-top:6px">проверь моно</span>' : ""), "Ширина на шкале. Риск моно значком, и только когда он есть. «Всё хорошо» не пишем."],
  ["Тембр", "Шкала", bar("Яркость", "cent", `${Math.round(t.cent)} Гц`, 45) + bar("Низ", "bass", t.bass == null ? "" : `${signed(t.bass)} дБ`, 60), "Две шкалы. На стыке только словами: «Второй трек заметно ярче» под заголовком «По трекам в целом»."],
  ["Атаки и ударные", "Точка на линии, штрихи, шкала", `<svg width="220" height="16" aria-hidden="true"><path d="${t.onsets.slice(20, 120).map((o) => `M${((o - t.onsets[20]) * 11).toFixed(1)},2v12`).join("")}" stroke="var(--deck-a)"/></svg>${bar("Ударность", "perc", `${Math.round(t.perc * 100)} %`)}`, "Один штрих: одна атака. Штрихи только в окне стыка, на весь трек они сливаются."],
  ["Темп и сетка", "Число, метки, значок", `<span class="sb-bpm" style="display:inline-block;padding:4px 10px">${t.bpm.toFixed(0)}</span> <span class="sb-chip example">${icon("headphones")}Проверь на слух · пример</span>`, "BPM целым в карточке, с десятой в разборе. Такты короткими метками под кривой. Когда ровных ударов мало, об этом говорит вывод о стыке."],
].map(([a, b, c, d]) => `<tr><td><b>${a}</b></td><td>${b}</td><td>${c}</td><td>${d}</td></tr>`).join("");
  labelTables();
}
$("#comps").innerHTML = `<p><b>Дека.</b> Один плеер на всё, появляется снизу после нажатия на трек и закрывается крестиком. Диск включает и ставит на паузу. Большая волна бежит под красной иглой, под ней весь отрывок для перемотки. Цвета волны: синий низ, оранжевая середина, светлый верх. На стыке видно, где входит второй трек и где ушёл первый. Клавиши: пробел и стрелки. Попробуй в <a href="index.html">SET</a>.</p><p><b>Лента сета.</b> Высота волны взята из хода громкости трека, ширина из его длины. Нажимаются и треки, и значки стыков.</p><p><b>Четыре прибора.</b> Каждая проверка стыка: число и шкала с зонами, засечка показывает место. Пояснение появляется при наведении.</p><div class="grid2">
<div class="demo"><h3 style="margin-top:0">Вывод о стыке</h3>${Object.entries(VERDICT).map(([k, [i, n]]) => `<div class="sb-verdict" data-v="${k}" style="margin:8px 0">${icon(i)}<div><strong>${n}</strong><p>${{ good: "Можно сводить как есть.", ok: "Сведётся, но есть слабое место.", unsure: "Чисел мало для уверенного вывода.", bad: "Лучше поменять один из треков." }[k]}</p></div></div>`).join("")}</div>
<div class="demo"><h3 style="margin-top:0">Связка между карточками</h3>${Object.entries(VERDICT).map(([k, [i, n]]) => `<div class="sb-link" data-v="${k}" style="margin:6px 0">${icon(i)}<span data-v="${k}">${n}</span><span>темп +0,8 %, громкость −1,0 LU</span></div>`).join("")}<p class="sb-hint">Вся строка нажимается. Два числа: темп и ступенька громкости. Остальное в разборе.</p>
<h3>Значки карточки</h3><div class="sb-chips"><span class="sb-chip accent">${icon("pin")}опора</span><span class="sb-chip">в линии</span><span class="sb-chip warn">мимо линии на 27</span><span class="sb-chip warn">проверь моно</span><span class="sb-chip example">вокал · пример</span></div><p class="sb-hint" style="margin-top:8px">Цвет акцента: твоё решение. Нейтральный: факт. Жёлтый: проверь. Пунктир: данных ещё нет.</p></div>
<div class="demo"><h3 style="margin-top:0">Отсев кандидатов</h3><div class="sb-funnel">${[["Готовы к подбору", 989], ["Темп подходит", 734], ["Попадают в линию", 50], ["Близки по характеру", 15]].map(([n, c]) => `<div><span>${n}</span><span><i style="width:${(c / 989) * 100}%"></i></span><b>${c}</b></div>`).join("")}</div><p class="sb-hint" style="margin-top:8px">Показывает, что ослабить, если выбора мало. Числа условные.</p></div>
<div class="demo"><h3 style="margin-top:0">Место для модели</h3><div class="sb-example"><div class="sb-row"><b>С моделями</b><span class="sb-chip example">пример</span></div><p>Пунктирная рамка и слово «пример» стоят у каждого значения, которого в базе нет.</p></div><p class="sb-hint" style="margin-top:8px">Когда модель подключена, рамка и слово исчезают, место остаётся тем же.</p></div></div>
<p>Чтобы увидеть график стыка, <a href="index.html">собери сет</a> и открой вкладку Transition. Синяя дорожка показывает первый трек, оранжевая — второй. На относительной шкале ноль соответствует обычной громкости каждого трека.</p>`;
const tokens = [["--seam-good", "Подходит", "--preset-percussion-text"], ["--seam-ok", "С оговоркой", "--warning-text"], ["--seam-unsure", "Проверь на слух", "--blue-text"], ["--seam-bad", "Не подходит", "--danger-text"], ["--deck-a", "Дека A", "--cluster-f0"], ["--deck-b", "Дека B", "--cluster-f1"], ["--accent", "Линия, выбор, действие", "без изменений"], ["--preset-texture-text", "Место для модели", "без изменений"]];
$("#sw").innerHTML = tokens.map(([k, n, from]) => `<div><i style="background:var(${k})"></i><span><strong>${n}</strong><code>${k}</code><small class="sb-hint">${from}</small></span><b></b></div>`).join("");
function contrast() {
  const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  for (const swatch of $$("#sw > div")) {
    const a = lum(getComputedStyle($("i", swatch)).backgroundColor), bg = lum(getComputedStyle(swatch).backgroundColor);
    const r = (Math.max(a, bg) + 0.05) / (Math.min(a, bg) + 0.05);
    $("b", swatch).textContent = r.toFixed(1).replace(".", ",") + " ∶ 1";
  }
}
addEventListener("load", contrast); document.addEventListener("themechange", contrast);
kinds().catch((e) => { $("#kinds").innerHTML = `<tr><td colspan="4">${esc(e.message)}</td></tr>`; });
