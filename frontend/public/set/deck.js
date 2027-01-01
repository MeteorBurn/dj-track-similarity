/* Дека: один плеер на все страницы. Снизу, появляется после первого нажатия на трек. */
"use strict";
const Deck = {
  SPEED: 120, root: null, frame: 0, drag: null, neighbours: () => [null, null], bpm: () => null, key: () => null, like: null, details: null,
  open() {
    if (!this.root) this.build();
    document.body.classList.add("has-deck");
    this.root.hidden = false;
  },
  close() {
    Player.audio.pause();
    document.body.classList.remove("has-deck");
    this.root.hidden = true;
  },
  build() {
    this.root = document.createElement("footer");
    this.root.className = "deck"; this.root.hidden = true; this.root.setAttribute("aria-label", "Player");
    this.root.innerHTML = `<div class="deck-in">
      <div class="deck-left"><div class="platter" aria-hidden="true"><svg viewBox="0 0 80 80"><circle class="disc" cx="40" cy="40" r="38"/><g class="spin"><circle class="groove" cx="40" cy="40" r="32"/><circle class="groove" cx="40" cy="40" r="26"/><path class="mark" d="M40 3v13"/></g><circle class="hub" cx="40" cy="40" r="19"/><circle class="hole" cx="40" cy="40" r="3.5"/></svg></div>
      <div class="player-track-info"><strong data-k="name"></strong><div class="player-detail"><span class="player-state" data-k="state" role="status"></span><span class="player-file" data-k="file"></span></div></div><div class="deck-keys"><button type="button" class="icon-button" data-deck="prev" title="Previous track" aria-label="Previous track">${icon("skip-back", "fill")}</button><button type="button" class="player-play" data-deck="play" title="Space: play or pause · ← and →: 5 s" aria-label="Play"></button><button type="button" class="icon-button" data-deck="next" title="Next track" aria-label="Next track">${icon("skip-forward", "fill")}</button></div></div>
      <div class="deck-wave"><canvas class="big" aria-hidden="true"></canvas><div class="deck-over"><canvas class="small" aria-hidden="true"></canvas><input type="range" min="0" max="20" step="0.05" value="0" aria-label="Position"></div></div>
      <div class="deck-right"><span class="deck-time" data-k="time">0:00 / —</span>
      <button type="button" class="icon-button deck-close" data-deck="close" title="Close player" aria-label="Close player">${icon("x")}</button>
      ${this.like ? '<button type="button" class="icon-button track-liked-button" data-deck="like" aria-keyshortcuts="L"></button>' : ""}
      ${this.details ? `<button type="button" class="icon-button track-metadata-button" data-deck="details" aria-label="Tags and genres of the current track">${icon("tags")}</button>` : ""}
      <div class="player-bpm"><strong data-k="bpm">—</strong><span>BPM</span></div>
      <div class="player-key"><strong data-k="key">—</strong><span>KEY</span></div>
      <label class="deck-vol" title="Volume">${icon("volume-2")}<input type="range" min="0" max="1" step="0.02" value="1" style="--fill:1" aria-label="Volume"></label></div></div>`;
    document.body.append(this.root);
    this.root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-deck]"); if (!b || b.disabled) return;
      e.stopPropagation(); const [prev, next] = this.neighbours();
      ({ play: () => Player.toggle(Player.clip, Player.name, Player.kind), close: () => this.close(), like: () => this.like(this.row(Player.clip)), details: () => this.details(this.row(Player.clip)), prev: () => prev && Player.toggle(...prev), next: () => next && Player.toggle(...next) })[b.dataset.deck]();
    });
    $(".deck-over input", this.root).addEventListener("input", (e) => { this.drag = e.target.valueAsNumber; this.draw(); });
    $(".deck-over input", this.root).addEventListener("change", (e) => { this.drag = null; Player.seek(e.target.valueAsNumber); this.draw(); });
    $(".deck-vol input", this.root).addEventListener("input", (e) => { Player.audio.volume = e.target.valueAsNumber; e.target.style.setProperty("--fill", e.target.valueAsNumber); });
    addEventListener("resize", () => this.draw());
    document.addEventListener("themechange", () => this.draw());
  },
  bins() { return WAVES[Player.clip] || { rate: 40, data: "" }; },
  /* Строки библиотеки: формат файла и лайк. undefined — ещё не пришла, null — взять неоткуда. */
  rows: new Map(),
  track: (clip) => (clip?.[0] === "b" && Library.db.byId.get(+clip.slice(1))) || null,
  row(clip) {
    const t = this.track(clip); if (!t) return null;
    if (!this.rows.has(t.uuid)) this.ask(t);
    return this.rows.get(t.uuid);
  },
  ask(t) {
    this.rows.set(t.uuid, this.rows.get(t.uuid));
    api("/api/set/tracks", { catalog_uuid: Library.catalog, tracks: { [t.id]: t.uuid } }).then((r) => r.json()).then(([f]) => this.rows.set(t.uuid, f), () => this.rows.set(t.uuid, this.rows.get(t.uuid) ?? null)).then(() => this.sync());
  },
  /* Лайк могли поменять в LIBRARY. Строка на экране остаётся до ответа, чтобы кнопка не мигала. */
  reread() {
    const t = this.track(Player.clip);
    for (const uuid of this.rows.keys()) if (uuid !== t?.uuid) this.rows.delete(uuid);
    if (t) this.ask(t);
  },
  /* Формат файла словами плеера библиотеки (trackDisplay.ts). */
  file(clip) {
    const f = this.row(clip); if (!f) return f === null ? null : "";
    return [f.audio_format || "—", f.sample_rate_hz == null ? "—" : `${f.sample_rate_hz / 1000} kHz`, f.bit_rate_bps == null ? "—" : `${Math.round(f.bit_rate_bps / 1000)} kbps`, ...(f.bit_depth == null ? [] : [`${f.bit_depth}-bit`])].join(" · ");
  },
  sync() {
    // Закрытую деку открывает только новое воспроизведение, а не перерисовка экрана.
    if (!Player.clip || (Player.audio.paused && !Player.error && !Player.loading && (!this.root || this.root.hidden))) return;
    this.open();
    const on = !Player.audio.paused, put = (k, v) => { $(`[data-k=${k}]`, this.root).textContent = v; }, bpm = this.bpm(Player.clip), key = this.key(Player.clip), [prev, next] = this.neighbours();
    this.root.classList.toggle("playing", on);
    put("name", Player.name); put("file", this.file(Player.clip) ?? Player.kind);
    const state = Player.loading ? "loading" : Player.error ? "error" : on ? "playing" : Player.audio.ended ? "ended" : "paused";
    put("state", { loading: "Loading…", error: "Playback error", playing: "Playing", ended: "Finished", paused: "Paused" }[state]); $(".player-state", this.root).dataset.state = state;
    $(".player-track-info strong", this.root).title = Player.name; put("bpm", bpm ? num(bpm, 2) : "—"); put("key", key || "—");
    const chip = $(".player-key strong", this.root); if (key) chip.dataset.key = key; else delete chip.dataset.key;
    const play = $(".player-play", this.root); play.innerHTML = icon(on ? "pause" : "play", "fill"); play.setAttribute("aria-label", on ? "Pause" : "Play");
    $("[data-deck=prev]", this.root).disabled = !prev; $("[data-deck=next]", this.root).disabled = !next;
    if (this.like) {
      const heart = $("[data-deck=like]", this.root), row = this.row(Player.clip), liked = !!row?.liked;
      heart.disabled = !row; heart.classList.toggle("active", liked); heart.innerHTML = icon("heart", liked ? "fill" : "");
      heart.title = this.track(Player.clip) ? (liked ? "Remove like (L)" : "Like (L)") : "A transition is two tracks. Play one of them to like it";
      heart.setAttribute("aria-label", liked ? "Remove the like from the current track" : "Like the current track"); heart.setAttribute("aria-pressed", liked);
    }
    if (this.details) {
      const tags = $("[data-deck=details]", this.root); tags.disabled = !this.row(Player.clip);
      tags.title = this.track(Player.clip) ? "Tags and genres" : "A transition is two tracks. Play one of them to see its tags";
    }
    cancelAnimationFrame(this.frame); this.draw(); if (on) this.loop();
  },
  loop() { this.frame = requestAnimationFrame(() => { this.draw(); if (!Player.audio.paused) this.loop(); }); },
  canvas(c) {
    const r = c.getBoundingClientRect(), s = devicePixelRatio || 1, w = Math.round(r.width * s), h = Math.round(r.height * s);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext("2d"); g.setTransform(s, 0, 0, s, 0, 0); g.clearRect(0, 0, r.width, r.height);
    return [g, r.width, r.height];
  },
  draw() {
    if (!this.root || this.root.hidden) return;
    const css = getComputedStyle(document.documentElement), color = (k) => css.getPropertyValue(k).trim(), bands = [color("--wave-low"), color("--wave-mid"), color("--wave-high")], signal = color("--signal");
    const { rate, data } = this.bins(), n = data.length / 3, now = this.drag ?? (Player.length() ? Player.now() : 0), long = Player.length() || 1;
    const v = (i, b) => (data.charCodeAt(i * 3 + b) - 48) / 63;
    const [g, W, H] = this.canvas($(".big", this.root)), head = Math.round(W * 0.38), step = this.SPEED / rate;
    // Для стыка: где входит второй трек и где уходит первый (12 с до и 12 с после наложения).
    const seam = Player.clip?.[0] === "s" ? [12, long - 12] : null, X = (t) => head + (t - now) * this.SPEED;
    if (seam) { g.globalAlpha = 0.14; g.fillStyle = signal || color("--accent"); g.fillRect(X(seam[0]), 0, X(seam[1]) - X(seam[0]), H); g.globalAlpha = 1; }
    const from = Math.max(0, Math.floor((now - head / this.SPEED) * rate)), to = Math.min(n, Math.ceil((now + (W - head) / this.SPEED) * rate));
    for (let b = 0; b < 3; b++) {
      g.fillStyle = bands[b]; g.globalAlpha = b ? 0.92 : 0.8;
      for (let i = from; i < to; i++) { const h = Math.max(1, v(i, b) * (H - 6) * [1, 0.74, 0.46][b]); g.fillRect(X(i / rate), (H - h) / 2, step - 0.8, h); }
    }
    g.globalAlpha = 1;
    if (seam) { g.fillStyle = color("--text-strong"); g.font = "600 11px system-ui, sans-serif"; g.fillRect(X(seam[0]), 0, 1, H); g.fillText("mix in", X(seam[0]) + 6, 12); g.fillRect(X(seam[1]), 0, 1, H); g.fillText("first track out", X(seam[1]) + 6, 12); }
    g.fillStyle = color("--danger-text"); g.fillRect(head - 1, 0, 2, H);
    const [s, w, h] = this.canvas($(".small", this.root));
    // Тёмная тема: пройденная часть от бирюзы к синему, как у плеера библиотеки. В светлой --signal нет.
    const played = signal && s.createLinearGradient(0, 0, Math.max(1, (now / long) * w), 0);
    if (played) { played.addColorStop(0, color("--brand-start")); played.addColorStop(1, signal); }
    for (let x = 0; x < w; x += 2) { const i = Math.min(n - 1, Math.floor((x / w) * n)); if (i < 0) break; const a = Math.max(1, Math.max(v(i, 0), v(i, 1)) * h); const past = x / w <= now / long; s.globalAlpha = past ? 1 : played ? 0.38 : 0.65; s.fillStyle = played ? (past ? played : color("--text-muted")) : bands[v(i, 0) >= v(i, 1) ? 0 : 1]; s.fillRect(x, h - a, 1.4, a); }
    s.globalAlpha = 1; s.fillStyle = color(signal ? "--text-strong" : "--danger-text"); s.shadowColor = signal; s.shadowBlur = signal ? 6 : 0; s.fillRect((now / long) * w - 1, 0, 2, h); s.shadowBlur = 0;
    const bar = $(".deck-over input", this.root); bar.max = long; if (this.drag == null) bar.value = now;
    // Длина перехода неизвестна, пока он готовится. Добор до ширины длины: иначе на 10:00 волна сжимается.
    const total = Player.length() ? mmss(long) : "—"; $("[data-k=time]", this.root).textContent = `${mmss(now).padEnd(total.length, "\u2007")} / ${total}`;
    $(".spin", this.root).style.transform = matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : `rotate(${(now * 200) % 360}deg)`;
  },
};
document.addEventListener("playersync", () => Deck.sync());
Player.audio.addEventListener("seeked", () => Deck.draw());
// Строка не пришла из-за сбоя: следующий запуск трека спросит её снова.
Player.audio.addEventListener("play", () => { const t = Deck.track(Player.clip); if (t && Deck.rows.get(t.uuid) === null) { Deck.rows.delete(t.uuid); Deck.sync(); } });
/* Как в плеере библиотеки, L работает и при фокусе на кнопке. */
document.addEventListener("keydown", (e) => {
  if (e.code !== "KeyL" || e.repeat || !document.body.classList.contains("has-deck") || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.target.closest?.("input, select, textarea, [role=slider]")) return;
  const row = Deck.like && Deck.row(Player.clip); if (row) { e.preventDefault(); Deck.like(row); }
});
document.addEventListener("keydown", (e) => {
  if (!Player.clip || !document.body.classList.contains("has-deck") || e.ctrlKey || e.altKey || e.metaKey || e.target.closest?.("input, select, textarea, button, a, summary, [role=slider], [role=button]")) return;
  if (e.key === " ") { e.preventDefault(); Player.toggle(Player.clip, Player.name, Player.kind); }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); Player.seek(Player.now() + (e.key === "ArrowRight" ? 5 : -5)); }
});
