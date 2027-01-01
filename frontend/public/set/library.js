/* Связь страниц SET BUILDER с сервером: треки всегда из выбранной базы, звук прямо из файлов.
   Своих копий у страниц нет: перед каждой сборкой библиотека сверяется заново. */
"use strict";
async function api(path, body) {
  let r;
  try { r = await fetch(path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { throw new Error("The DJTS server is not responding."); }
  if (r.ok) return r;
  const detail = await r.json().then((x) => x.detail, () => "");
  if (r.status === 404 && detail === "Not Found") throw new Error("The DJTS server was started before SET BUILDER was added. Restart it.");
  if (r.status === 400) throw new Error("No database selected. Choose one in LIBRARY, panel 1.");
  if (r.status === 502 || r.status === 500 && !detail) throw new Error("The DJTS server is not responding.");
  throw new Error(typeof detail === "string" && detail ? detail : `Server error ${r.status}`);
}
const Library = {
  db: Engine.load({ tracks: [], total: 0 }), stamp: "", catalog: "",
  /* true, если состав базы изменился с прошлого раза. */
  async refresh() {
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
  async curves(ids, step = () => {}) {
    const need = this.missing(ids), db = this.db, all = need.length; let done = 0;
    const next = async () => {
      while (need.length) {
        const part = need.splice(0, 120), tracks = Object.fromEntries(part.map((id) => [id, db.byId.get(id).uuid]));
        const got = await (await api("/api/set/curves", { catalog_uuid: this.catalog, tracks })).json();
        for (const id of part) Engine.attach(db.byId.get(id), got[id]);
        step((done += part.length), all);
      }
    };
    await Promise.all([next(), next()]);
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
