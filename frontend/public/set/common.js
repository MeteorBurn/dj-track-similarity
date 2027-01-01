/* Общее для всех страниц: тема, иконки, навигация справки, проигрыватель, мелкие графики. */
"use strict";
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const icon = (n, c = "") => `<svg class="sb-icon ${c}" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[n] || ""}</svg>`;
const VERDICT = { good: ["check", "Good"], ok: ["info", "Workable"], unsure: ["headphones", "Check by ear"], bad: ["x", "Poor fit"] };
const mmss = (s) => `${s < 0 ? "−" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, "0")}`;
const num = (v, d = 1) => v.toFixed(d).replace("-", "−");
const signed = (v, d = 1) => `${v < -0.04 ? "−" : v > 0.04 ? "+" : ""}${num(Math.abs(v), d)}`;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } } };
document.documentElement.dataset.theme = store.get("dj-track-similarity-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
const GUIDE = [
  ["Start", [["overview.html", "Overview"]]],
  ["Library", [["import.html", "Database and import"], ["analysis.html", "Analysis"], ["library.html", "Library and player"], ["track.html", "Track details"]]],
  ["Search", [["reference.html", "REFERENCE"], ["map.html", "Results map"], ["prompt.html", "PROMPT"], ["classifier.html", "CLASSIFIER"]]],
  ["Set", [["build.html", "Build a set"], ["fields.html", "SONARA fields"], ["export.html", "EXPORT"]]],
  ["Maintenance", [["tools.html", "Tools"], ["dedup.html", "Audio Dedup"], ["safety.html", "Safety and fixes"]]],
  ["How SET works", [["design.html", "Design system"], ["models.html", "Model integration"], ["plan.html", "Rollout plan"]]],
];

/* Страница справки: слева список страниц, под открытой — её разделы. */
function docHeader() {
  const markIcon = $(".doc-intro [data-icon]");
  markIcon.innerHTML = icon(markIcon.dataset.icon);
  const toc = $(".toc"), links = $$("a", toc), here = location.pathname.split("/").pop();
  const pagePicker = document.createElement("select");
  pagePicker.setAttribute("aria-label", "Guide page");
  const list = [];
  for (const [group, pages] of GUIDE) {
    list.push(Object.assign(document.createElement("b"), { className: "toc-group", textContent: group }));
    const options = Object.assign(document.createElement("optgroup"), { label: group });
    for (const [href, name] of pages) {
      list.push(Object.assign(document.createElement("a"), { className: "toc-page", href, textContent: name }));
      options.append(new Option(name, href, href === here, href === here));
    }
    pagePicker.append(options);
  }
  const open = list.findIndex((item) => item.getAttribute("href") === here);
  list[open].setAttribute("aria-current", "page");
  toc.prepend(...list.slice(0, open + 1));
  toc.append(...list.slice(open + 1));
  pagePicker.onchange = () => { location.href = pagePicker.value; };
  const picker = document.createElement("select");
  picker.setAttribute("aria-label", "Go to section");
  picker.add(new Option("Page sections", ""));
  for (const link of links) picker.add(new Option(link.textContent, link.hash));
  picker.onchange = () => { location.hash = picker.value; };
  toc.append(pagePicker, picker);
  toc.scrollTop = list[open].offsetTop - 48;
  let active;
  const mark = () => {
    const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const next = links.findLast((link) => {
      const section = document.getElementById(link.hash.slice(1));
      return section?.getClientRects().length && (end || section.getBoundingClientRect().top <= 160);
    });
    if (next === active) return;
    active?.removeAttribute("aria-current");
    next?.setAttribute("aria-current", "location");
    picker.value = next?.hash || "";
    active = next;
  };
  addEventListener("scroll", mark, { passive: true });
  addEventListener("resize", mark);
  mark();
  if (!Host.embedded) return;
  // Из окна справки ссылка на построитель открывает вид SET в самом приложении.
  document.addEventListener("click", (e) => { if (e.target.closest?.('a[href="index.html"]')) { e.preventDefault(); Host.send("set"); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented) Host.send("close"); });
}

// На узком экране каждая строка читается как список пар «заголовок — значение».
function labelTables() {
  for (const table of $$(".doc table")) {
    const labels = $$("thead th", table).map((h) => h.textContent);
    for (const row of $$("tbody tr", table)) {
      [...row.cells].forEach((td, i) => { if (i) td.dataset.label = labels[i]; });
    }
  }
}
document.addEventListener("DOMContentLoaded", labelTables);

// Тему меняет приложение, страница внутри него подхватывает.
addEventListener("storage", (e) => { if (e.key === "dj-track-similarity-theme" && e.newValue) { document.documentElement.dataset.theme = e.newValue; document.dispatchEvent(new Event("themechange")); } });

/* Один проигрыватель на страницу. Кнопка: data-clip="что играть" data-name="подпись".
   Трек сервер отдаёт потоком с нужной секунды, поэтому перемотка начинает новый поток. */
const Player = {
  audio: Object.assign(new Audio(), { preload: "none" }), clip: null, name: "", kind: "", error: false, loading: false, base: 0, long: 0, stream: false, turn: 0, blob: null, waveTimer: 0, waveStop: null,
  from: () => 0,
  now() { return this.base + (this.audio.currentTime || 0); },
  length() { return this.long; },
  async toggle(clip, name, kind = "") {
    if (this.clip === clip && !this.error) {
      if (this.loading) return;
      if (!this.audio.paused) this.audio.pause(); else if (this.audio.ended) this.open(0); else this.play();
      return;
    }
    Object.assign(this, { clip, name, kind });
    await this.open(this.from(clip));
  },
  async open(at) {
    const turn = ++this.turn, clip = this.clip; this.error = false; this.loading = true; this.audio.pause(); clearTimeout(this.waveTimer); this.waveStop?.abort(); this.waveStop = null; this.sync();
    try {
      const s = clipSource(clip); this.stream = !!s.stream;
      if (s.stream) {
        this.long = s.seconds; this.base = Math.min(at, Math.max(0, s.seconds - 1)); this.audio.src = `/media/${s.stream}?start=${this.base.toFixed(3)}`;
      } else {
        if (this.blob?.clip !== clip) {
          this.long = 0; this.base = 0;
          const r = await api(s.url), data = await r.blob(); if (turn !== this.turn) return;
          if (this.blob) URL.revokeObjectURL(this.blob.url);
          WAVES[clip] = { rate: 40.09, data: r.headers.get("X-Set-Wave") || "" }; this.blob = { clip, url: URL.createObjectURL(data), long: (data.size - 44) / 176400 };
        }
        this.base = 0; this.long = this.blob.long; this.audio.src = this.blob.url; this.audio.currentTime = at;
      }
      this.play();
    } catch (e) { if (turn === this.turn) { this.error = true; this.kind = e.message; } }
    if (turn === this.turn) { this.loading = false; this.sync(); }
  },
  /* Волну сервер считает секунды, а соединений у браузера шесть. Поэтому сначала звук, и запрос прошлого трека отменяется. */
  askWave() {
    const clip = this.clip; if (!this.stream || WAVES[clip] || this.waveStop) return;
    const stop = this.waveStop = new AbortController();
    this.waveTimer = setTimeout(() => fetch(`/api/set/wave/${clipSource(clip).stream}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() : Promise.reject())).then((w) => { WAVES[clip] = { rate: w.rate, data: w.wave }; Deck.draw(); }).catch(() => {}), 500);
  },
  play() { this.audio.play().catch((e) => { if (e.name !== "AbortError") { this.error = true; this.sync(); } }); },
  seek(t) {
    const at = Math.max(0, Math.min(t, this.long - 0.5));
    if (!this.stream) { this.audio.currentTime = at; return; }
    const playing = !this.audio.paused; this.base = at; this.audio.src = `/media/${clipSource(this.clip).stream}?start=${at.toFixed(3)}`;
    if (playing) this.play(); else this.sync();
  },
  sync() {
    for (const b of $$("[data-clip]")) {
      const on = b.dataset.clip === this.clip && !this.audio.paused;
      b.setAttribute("aria-pressed", on);
      b.setAttribute("aria-label", `${on ? "Pause" : "Play"}: ${b.dataset.name}`);
      const s = b.querySelector("svg"); if (s) s.innerHTML = window.ICONS[on ? "pause" : "play"];
    }
    document.dispatchEvent(new Event("playersync"));
  },
};
const WAVES = {};
for (const e of ["play", "pause", "ended", "error", "loadedmetadata"]) Player.audio.addEventListener(e, () => { if (e === "error" && Player.clip) Player.error = true; if (e === "play") Host.send("playing"); Player.sync(); });
Player.audio.addEventListener("playing", () => Player.askWave());
document.addEventListener("click", (e) => { const b = e.target.closest("[data-clip]"); if (b && !b.disabled) { e.stopPropagation(); Player.toggle(b.dataset.clip, b.dataset.name, b.dataset.kind || ""); } }, true);
const playButton = (clip, name, kind, cls = "sb-play") => `<button type="button" class="icon-button ${cls}" data-clip="${clip}" data-name="${esc(name)}" data-kind="${esc(kind)}" aria-label="Play: ${esc(name)}" title="${esc(kind)}" aria-pressed="false">${icon("play", "fill")}</button>`;

/* Кривая громкости всего трека; 0 = обычный уровень трека (LUFS). */
function curvePath(t, w, h, lo = -14, hi = 4) {
  const n = Math.max(24, Math.min(t.lc.length, Math.round(w / 1.5))), y = (v) => h - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * h;
  let d = `M0,${h}`;
  for (let i = 0; i < n; i++) d += ` L${((i / (n - 1)) * w).toFixed(1)},${y(Engine.loud(t, (i / (n - 1)) * t.dur) - t.lufs).toFixed(1)}`;
  return `${d} L${w},${h} Z`;
}
const spark = (t, cues = []) => `<svg class="sb-spark" viewBox="0 0 92 30" role="img" aria-label="Track loudness over time">${t.lc.length ? `<path d="${curvePath(t, 92, 30)}"/>${cues.map((c) => { const x = ((c / t.dur) * 92).toFixed(1); return `<line class="cue" x1="${x}" x2="${x}" y1="0" y2="30"/>`; }).join("")}` : ""}</svg>`;
