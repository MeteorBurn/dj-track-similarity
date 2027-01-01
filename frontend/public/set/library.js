/* Связь страниц SET BUILDER с сервером: треки всегда из выбранной базы, звук прямо из файлов.
   Своих копий у страниц нет: перед каждой сборкой библиотека сверяется заново. */
"use strict";
async function api(path, body) {
  let r;
  try { r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("The DJTS server is not responding."); }
  if (r.ok) return r;
  const detail = await r.json().then((x) => x.detail, () => "");
  if (r.status === 405 || r.status === 404 && detail === "Not Found") throw new Error("The DJTS server is older than this page. Restart it.");
  if (r.status === 400) throw new Error("No database selected. Choose one in LIBRARY, panel 1.");
  if (r.status === 502 || r.status === 500 && !detail) throw new Error("The DJTS server is not responding.");
  throw new Error(typeof detail === "string" && detail ? detail : `Server error ${r.status}`);
}
const Library = {
  db: Engine.load({ tracks: [], total: 0 }), stamp: "", catalog: "",
  /* true, если состав базы изменился с прошлого раза. */
  refresh() { return this.reading ??= this.read().finally(() => { this.reading = null; }); },
  async read() {
    const p = await (await api(`/api/set/library?known=${encodeURIComponent(this.stamp)}`)).json();
    if (p.unchanged) return false;
    const old = this.db, same = this.catalog === p.catalog_uuid;
    this.db = Engine.load({ tracks: Engine.fromLibrary(p), total: p.total });
    this.stamp = p.stamp; this.catalog = p.catalog_uuid;
    // Кривые неизменившихся треков уже загружены.
    if (same) for (const t of this.db.tracks) { const was = old.byId.get(t.id); if (was?.ready && was.uuid === t.uuid && was.at === t.at) for (const k of ["lc", "onsets", "beats", "downs", "phrases", "bars", "parts", "ready"]) t[k] = was[k]; }
    return true;
  },
  missing(ids) { return [...new Set(ids)].filter((id) => { const t = this.db.byId.get(id); return t && !t.ready && !t.example; }); },
  /* Кривые, которые уже в пути, второй раз не запрашиваются: их ждут все, кому они нужны. */
  loading: new Map(), queue: [], busy: 0,
  async curves(ids, step = () => {}) {
    const need = this.missing(ids).map((id) => this.db.byId.get(id)), fresh = need.filter((t) => !this.loading.has(t)), jobs = new Map(); let done = 0;
    while (fresh.length) {
      const part = fresh.splice(0, 120), job = new Promise((ok, fail) => { this.queue.push(() => this.ask(part).then(ok, fail)); }).finally(() => part.forEach((t) => this.loading.delete(t)));
      for (const t of part) this.loading.set(t, job);
    }
    for (const t of need) jobs.set(this.loading.get(t), (jobs.get(this.loading.get(t)) || 0) + 1);
    this.pump();
    await Promise.all([...jobs].map(([job, n]) => job.then(() => step((done += n), need.length))));
  },
  /* Не больше двух запросов сразу: соединений у браузера шесть, и звук ждал бы в той же очереди. Последний выбранный трек идёт первым. */
  pump() { while (this.busy < 2 && this.queue.length) { this.busy++; this.queue.pop()().finally(() => { this.busy--; this.pump(); }); } },
  async ask(part) {
    const got = await (await api("/api/set/curves", { catalog_uuid: this.catalog, tracks: Object.fromEntries(part.map((t) => [t.id, t.uuid])) })).json();
    for (const t of part) Engine.attach(t, got[t.id]);
  },
};
/* Откуда берётся звук: b — трек целиком, s — стык двух треков, x — отрывок для сравнения. */
function clipSource(clip) {
  const db = Library.db;
  if (clip[0] === "b") { const t = db.byId.get(+clip.slice(1)); return { stream: t.id, seconds: t.dur }; }
  if (clip[0] === "x") { const [kind, id] = clip.slice(1).split("-"); return { url: `/api/set/compare/${id}?kind=${kind}` }; }
  const [a, b, bars, option] = clip.slice(1).split("-").map(Number), x = db.byId.get(a), y = db.byId.get(b), q = Engine.seam(db, x, y, bars, option);
  return { url: `/api/set/seam?${new URLSearchParams({ first: a, second: b, leave: q.from, enter: q.into, seconds: q.seconds, ratio: q.tempo.ratio, first_lufs: x.lufs, second_lufs: y.lufs })}` };
}
/* Вкладка SET BUILDER в приложении: текущий сет и плеер живут там. */
const Host = {
  embedded: parent !== window,
  send(type, data = {}) { if (this.embedded) parent.postMessage({ source: "djts-set", type, ...data }, location.origin); },
  on(handlers) {
    addEventListener("message", (e) => { if (e.origin === location.origin && e.source === parent && e.data?.source === "djts") handlers[e.data.type]?.(e.data); });
    this.send("ready");
  },
};
