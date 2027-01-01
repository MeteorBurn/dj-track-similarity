/* Механика построителя на одной Sonara. Один файл для макета, страниц и проверки в node.
   Все пороги предварительные: их нужно утвердить на слух. */
(function (root) {
  "use strict";
  const T = {
    line: 12,            // допуск от линии, в процентах библиотеки
    kin: 22,             // допуск от характера опоры, в процентах библиотеки
    tempoGood: 2, tempoOk: 4,          // % подстройки темпа
    stepGood: 2, stepOk: 4,            // LU, ступенька громкости по форме
    hole: -7, holeOk: -4,              // LU ниже своего уровня: провал в наложении
    dense: 9, denseOk: 8,          // общих атак в секунду
    keyRise: 27, keyJump: 0.9, keyPlan: 0.45, keyList: 90,   // тональность: пунктов линии на шаг, цена скачка, цена отхода от плана
    grid: 0.35, gridOk: 0.6,           // совпадение сетки с атаками сверх случайного
    bassOn: -6, bassShare: 0.5,        // дБ ниже баса своего дропа: такт с басом; доля наложения с двумя басами. Только подсказка
    share: 0.2, few: 200,              // версии сета: доля треков, из которых собирается одна; меньше few не берём, если есть из чего
  };
  const undelta = (a) => { let s = 0; return a.map((v) => (s += v) / 100); };
  const median = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
  const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);
  const num = (v, d) => v.toFixed(d);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* Характер: пять осей, каждая считается один раз. crest_factor_db сюда не входит: повторяет LUFS. */
  const KIN = ["cent", "bass", "crestF", "perc", "side"];
  const RANKED = ["lufs", "ons", "stm", "mom", "tp", "crest", "lra", "sideLow", "corr", "p05", "flat", "low", "mid", "high", "bpm", "front", ...KIN];

  function load(data) {
    const tracks = data.tracks.map((t) => ({
      ...t, name: `${t.a ? t.a + " - " : ""}${t.t || "Untitled"}`,
      bass: t.low == null ? null : +(t.low - t.mid).toFixed(2),
      lc: t.lc || [], onsets: undelta(t.O || []), beats: undelta(t.B || []), downs: undelta(t.W || []), phrases: [], bars: [], parts: [], ready: !!t.lc,
      start: t.s0 || 0, end: t.dur - (t.s1 || 0), pct: {},
    }));
    const sorted = {};
    for (const key of RANKED) {
      const v = tracks.map((t) => t[key]).filter((x) => x != null).sort((a, b) => a - b);
      sorted[key] = v;
      for (const t of tracks) {
        if (t[key] == null) { t.pct[key] = null; continue; }
        let lo = 0, hi = v.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < t[key]) lo = m + 1; else hi = m; }
        t.pct[key] = Math.round((lo / Math.max(1, v.length - 1)) * 100);
      }
    }
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return { ...data, tracks, byId, sorted, seams: new Map() };
  }

  /* Столбцы ответа сервера → треки. Кривые приходят отдельно и только для нужных треков. */
  const COLUMN = {
    integrated_loudness_lufs: "lufs", loudness_short_term_max_db: "stm", max_momentary_loudness_lufs: "mom", true_peak_dbtp: "tp", crest_factor_db: "crest", crest_factor_frame_mean_db: "crestF",
    loudness_range_lu: "lra", stereo_side_ratio: "side", stereo_side_ratio_low: "sideLow", stereo_correlation_mean: "corr", stereo_correlation_p05: "p05", spectral_centroid_hz: "cent", spectral_flatness: "flat",
    onset_density_per_second: "ons", hpss_percussive_ratio: "perc", repet_foreground_ratio: "front", detected_bpm: "bpm", analyzed_duration_seconds: "dur", leading_silence_seconds: "s0", trailing_silence_seconds: "s1", low_band_db: "low", mid_band_db: "mid", high_band_db: "high",
  };
  const fromLibrary = (p) => p.track_id.map((id, i) => {
    const t = { id, uuid: p.track_uuid[i], at: p.analyzed_at[i], a: p.artist[i], t: p.title[i], x: p.format[i] || "", key: p.camelot[i] };
    for (const [from, to] of Object.entries(COLUMN)) t[to] = p.columns[from]?.[i] ?? null;
    return t;
  });
  function attach(t, c) {
    t.lc = c?.loudness || []; t.onsets = undelta(c?.onsets || []); t.beats = undelta(c?.beats || []); t.downs = undelta(c?.downbeats || []);
    t.phrases = undelta(c?.phrases || []); t.bars = (c?.bass || []).map((v) => v / 10); t.parts = c?.sections || []; t.ready = true;
  }

  /* Точка i кривой покрывает i…i+3 с, поэтому её время — середина окна. */
  function loud(t, sec) {
    const x = clamp(sec - 1.5, 0, t.lc.length - 1), i = Math.floor(x), j = Math.min(i + 1, t.lc.length - 1);
    return (t.lc[i] + (t.lc[j] - t.lc[i]) * (x - i)) / 10;
  }
  const inside = (a, from, to) => a.filter((v) => v >= from && v < to);

  /* Доля ударов сетки, рядом с которыми есть атака, за вычетом случайных совпадений. */
  function gridTrust(t, from, to) {
    const beats = inside(t.beats, from, to), ons = inside(t.onsets, from - 0.1, to + 0.1);
    if (beats.length < 8) return null;
    let hit = 0, k = 0;
    for (const b of beats) {
      while (k < ons.length && ons[k] < b - 0.036) k++;
      if (k < ons.length && ons[k] <= b + 0.036) hit++;
    }
    const chance = Math.min(0.9, (ons.length / (to - from + 0.2)) * 0.072);
    return clamp((hit / beats.length - chance) / (1 - chance), 0, 1);
  }
  /* Частота атак, когда звучат оба: совпавшие удары считаются один раз. */
  function unionRate(a, b, seconds) {
    const all = [...a, ...b].sort((x, y) => x - y);
    let n = 0, last = -1;
    for (const v of all) if (v - last > 0.05) { n++; last = v; }
    return n / seconds;
  }
  function tempoRatio(a, b) {
    let r = a.bpm / b.bpm, fold = 1;
    if (r > 1.41) { r /= 2; fold = 2; } else if (r < 0.71) { r *= 2; fold = 0.5; }
    return { ratio: r, fold, percent: (r - 1) * 100 };
  }
  const RANK = { good: 0, ok: 1, unsure: 2, bad: 3 };

  /* Точки вывода и входа стоят на началах четырёхтактовых фраз. Без фраз считаем такты от конца. */
  function exits(a, seconds) {
    const last = a.end - seconds, near = (v) => v >= last - 64 && v <= last + 0.5, phrases = a.phrases.filter(near);
    if (phrases.length) return phrases;
    const list = a.downs.filter(near);
    const every4 = list.filter((_, i) => (list.length - 1 - i) % 4 === 0);
    return every4.length ? every4 : [Math.max(a.start, last)];
  }
  function entry(b) { const near = (v) => v >= b.start - 0.05 && v < b.start + 20; return b.phrases.find(near) ?? b.downs.find(near) ?? b.start; }
  /* Сколько тактов наложения басы звучат вместе. Точкой вывода это почти не лечится, поэтому на вывод не влияет. */
  function bassTogether(a, b, s) {
    const on = (t, sec) => { const i = t.downs.findLastIndex((v) => v <= sec + 0.05); return i < 0 ? false : t.bars[i] > T.bassOn; };
    if (!a.bars.length || !b.bars.length) return null;
    let n = 0;
    for (let i = 0; i < s.bars; i++) { const x = ((i + 0.5) / s.bars) * s.seconds; if (on(a, s.from + x) && on(b, s.into + x * s.tempo.ratio)) n++; }
    return n;
  }

  function seamAt(a, b, from, bars) {
    const seconds = (bars * 240) / a.bpm;
    const tempo = tempoRatio(a, b), rate = tempo.ratio, into = entry(b);
    const n = Math.max(8, Math.round(seconds)), relA = [], relB = [];
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n) * seconds;
      relA.push(loud(a, from + x) - a.lufs);
      relB.push(loud(b, into + x * rate) - b.lufs);
    }
    /* Что слышит зал: уровень до сведения (первый трек) против уровня после него (второй). */
    const q = n >> 2, before = relA.slice(0, q), after = relB.slice(-q);
    for (let x = 1; x <= 8; x++) {
      if (from - x > a.start) before.push(loud(a, from - x) - a.lufs);
      if (into + (seconds + x) * rate < b.end) after.push(loud(b, into + (seconds + x) * rate) - b.lufs);
    }
    const step = median(after) - median(before);
    const both = relA.map((v, i) => Math.max(v, relB[i])).sort((x, y) => x - y);
    return { from, into, seconds, bars, tempo, relA, relB, step, hole: both[Math.floor(n * 0.1)], gain: a.lufs - b.lufs };
  }

  /* Стык A → B: лучшая точка вывода по громкости, затем пять проверок. Худшая проверка решает. */
  function seam(db, a, b, bars = 16, shift = null) {
    const key = `${a.id}>${b.id}:${bars}:${shift ?? "auto"}`;
    if (db.seams.has(key)) return db.seams.get(key);
    if (a.bpm == null || b.bpm == null || !a.lc.length || !b.lc.length) {
      const r = { verdict: "unsure", checks: [{ key: "data", state: "unsure", value: "no data", text: "Tempo or loudness curve is missing. Run SONARA analysis." }], a: a.id, b: b.id, missing: true };
      return r;
    }
    const options = exits(a, (bars * 240) / a.bpm);
    let index, best;
    if (shift == null) {
      let low = Infinity;
      options.forEach((from, i) => {
        const s = seamAt(a, b, from, bars);
        const cost = Math.abs(s.step) + Math.max(0, T.holeOk - s.hole) * 1.5 + (options.length - 1 - i) * 0.05;
        if (cost < low) { low = cost; index = i; best = s; }
      });
    } else { index = clamp(shift, 0, options.length - 1); best = seamAt(a, b, options[index], bars); }
    const s = best, end = s.from + s.seconds, rate = s.tempo.ratio, checks = [];
    const add = (key, state, value, text) => checks.push({ key, state, value, text });

    const p = Math.abs(s.tempo.percent), sign = s.tempo.percent >= 0 ? "+" : "−";
    const foldText = s.tempo.fold === 1 ? "" : " One tempo is about double the other, so they are matched at half/double time.";
    add("tempo", p <= T.tempoGood ? "good" : p <= T.tempoOk ? "ok" : "bad", `${p < 0.05 ? "" : sign}${num(p, 1)}%`,
      (p <= T.tempoGood ? "The tempo change is barely audible." : p <= T.tempoOk ? "The tempo has to shift noticeably, and the key will drift without Key Lock." : "The tempo gap is too wide.") + foldText);

    const down = s.step < 0, m = Math.abs(s.step);
    const stepState = m <= T.stepGood ? "good" : m <= T.stepOk ? "ok" : "bad";
    const holeState = s.hole < T.hole ? "bad" : s.hole < T.holeOk ? "ok" : "good";
    const byHole = holeState !== "good" && RANK[holeState] > RANK[stepState];
    add("shape", byHole ? holeState : stepState, byHole ? `−${num(Math.abs(s.hole), 1)} LU` : `${m < 0.05 ? "" : down ? "−" : "+"}${num(m, 1)} LU`,
      byHole
        ? `The level dips mid-transition: both tracks sit ${Math.abs(s.hole).toFixed(0)} LU below their usual loudness.`
        : m <= T.stepGood ? "The level after the transition matches the level before it."
        : down ? "The set gets quieter after the transition and loses drive. Try a longer transition." : "The set gets louder after the transition: expect a sudden jump.");

    const oa = inside(a.onsets, s.from, end).map((v) => v - s.from);
    const ob = inside(b.onsets, s.into, s.into + s.seconds * rate).map((v) => (v - s.into) / rate);
    s.rateA = oa.length / s.seconds; s.rateB = ob.length / s.seconds; s.union = unionRate(oa, ob, s.seconds);
    add("onsets", s.union > T.dense ? "bad" : s.union > T.denseOk ? "ok" : "good", `${num(s.union, 1)}/s`,
      s.union > T.dense ? "Too many onsets together: the rhythms will blur." : s.union > T.denseOk ? "Busy: cut the highs or the percussion on one of the tracks."
        : s.union < 2 ? "Hardly any onsets: you can blend the atmospheres without matching the rhythm." : "There is room for the onsets of both tracks.");

    const ga = gridTrust(a, s.from, end), gb = gridTrust(b, s.into, s.into + s.seconds * rate);
    s.gridA = ga; s.gridB = gb;
    const g = Math.min(ga ?? 0, gb ?? 0), weak = (ga ?? 0) <= (gb ?? 0) ? "first" : "second";
    add("grid", g < T.grid ? "unsure" : g < T.gridOk ? "ok" : "good", `${Math.round(g * 100)}%`,
      g < T.grid ? `The ${weak} track has too few steady beats here to mix by. Mix it by ear.`
        : g < T.gridOk ? `The beatgrid of the ${weak} track is loose here. Check the downbeat by ear.` : "The beatgrid lines up with the onsets in both tracks.");
    checks.sort((x, y) => RANK[y.state] - RANK[x.state]);
    const worst = checks[0].state;
    const r = { ...s, a: a.id, b: b.id, verdict: worst, checks, option: index, options: options.length, bass: bassTogether(a, b, s), whole: wholeNotes(a, b) };
    db.seams.set(key, r); return r;
  }

  /* По этим полям нет хода во времени: только подсказки, на вывод о стыке не влияют. */
  function wholeNotes(a, b) {
    const out = [], d = (k) => (a.pct[k] == null || b.pct[k] == null ? 0 : b.pct[k] - a.pct[k]);
    if (Math.abs(d("cent")) > 35) out.push(d("cent") > 0 ? "The second track is noticeably brighter." : "The second track is noticeably darker.");
    if (Math.abs(d("bass")) > 35) out.push(d("bass") > 0 ? "The second track has more low end." : "The second track has less low end.");
    if (Math.abs(d("perc")) > 40) out.push(d("perc") > 0 ? "The second track is noticeably more percussive." : "The second track is noticeably more melodic.");
    for (const [t, n] of [[a, "first"], [b, "second"]]) {
      if (t.p05 != null && t.p05 < 0) out.push(`The ${n} track is out of phase in places: check it in mono.`);
      if (t.sideLow != null && t.sideLow > 0.05) out.push(`The ${n} track has a wide low end: the bass will weaken on a club system.`);
    }
    return out;
  }

  const SHAPES = {
    accel: { name: "Accel", points: [20, 32, 40, 55, 62, 78, 85, 95], hint: "A straight climb with no dips" },
    arch: { name: "Arch", points: [10, 25, 35, 75, 88, 95, 70, 40, 30, 8], hint: "Climb, peak, long decline" },
    summits: { name: "Summits", points: [28, 50, 78, 86, 50, 38, 82, 95, 65, 45], hint: "Two peaks with a valley between" },
    loop: { name: "Loop", points: [15, 30, 40, 65, 78, 86, 68, 52], hint: "Slowly denser, lets go at the end" },
    plateau: { name: "Plateau", points: [45, 50, 55, 62, 40, 34, 58, 66, 48, 38], hint: "Breathes within one band" },
    stairs: { name: "Stairs", points: [26, 26, 52, 52, 76, 76, 92, 92], hint: "Holds a level, then steps up" },
    descent: { name: "Descent", points: [95, 88, 80, 70, 62, 50, 42, 30, 24, 10], hint: "From the peak to a quiet ending" },
    steady: { name: "Steady", points: [55, 58, 60, 60, 58], hint: "One level for the whole set" },
  };
  const COLORS = {
    none: { name: "Nothing" }, bright: { name: "Gets brighter", key: "cent", by: 40 }, dark: { name: "Gets darker", key: "cent", by: -40 },
    perc: { name: "Gets more percussive", key: "perc", by: 40 }, melodic: { name: "Gets more melodic", key: "perc", by: -40 },
    wide: { name: "Gets wider", key: "side", by: 40 },
    lead: { name: "More changing foreground", key: "front", by: 40 }, loop: { name: "More loop-based", key: "front", by: -40 },
  };
  function sample(points, i, n) {
    const x = n < 2 ? 0 : (i / (n - 1)) * (points.length - 1), k = Math.min(points.length - 2, Math.floor(x));
    return points[k] + (points[k + 1] - points[k]) * (x - k);
  }
  /* Характер идёт от опоры к опоре по их местам в сете. Треки «только ориентир», если есть, держат его весь сет. */
  /* Тональность по колесу Camelot: шаг на соседнюю цифру или смена буквы стоят по одному. */
  const wheel = (k) => { const m = /^(\d+)([AB])$/.exec(k || ""); return m ? [+m[1], m[2]] : null; };
  function keyDistance(a, b) {
    const x = wheel(a), y = wheel(b); if (!x || !y) return null;
    const n = (((x[0] - y[0]) % 12) + 12) % 12;
    return Math.min(n, 12 - n) + (x[1] === y[1] ? 0 : 1);
  }
  const shift = (k, by) => { const x = wheel(k); return `${((((x[0] - 1 + Math.round(by)) % 12) + 12) % 12) + 1}${x[1]}`; };
  const turn = (a, b) => { const n = (((wheel(b)[0] - wheel(a)[0]) % 12) + 12) % 12; return n > 6 ? n - 12 : n; };
  /* Тональность на весь сет.
     «Задать»: короткой дорогой от первой к последней.
     «Авто»: опорные треки стоят на своих тональностях, между ними короткая дорога, а линия сета изгибает её:
     каждые keyRise пунктов подъёма дают шаг вверх по кругу, спад ведёт обратно, ровная линия держит одну.
     Без опор известны только шаги, а отсчёт идёт от первого трека, которого выберет сборка. */
  function keyPlan(db, r, places) {
    const mode = r.key?.mode || "off", n = r.count; if (mode === "off") return null;
    const bend = Array.from({ length: n }, (_, i) => (mode === "auto" ? (sample(r.points, i, n) - sample(r.points, 0, n)) / T.keyRise : 0));
    const at = mode === "auto" ? [...places].map(([i, id]) => [i, db.byId.get(id).key]).filter(([, k]) => wheel(k)).sort((x, y) => x[0] - y[0]) : [[0, r.key.from], [n - 1, r.key.to]];
    if (!at.length) return { keys: null, steps: bend };
    const keys = bend.map((v, i) => {
      const right = at.findIndex(([j]) => j >= i), a = right < 0 ? at[at.length - 1] : at[Math.max(0, right - 1)], b = right <= 0 ? a : at[right];
      if (a[0] === b[0]) return shift(a[1], v - bend[a[0]]);
      const f = (i - a[0]) / (b[0] - a[0]);
      return shift((f < 0.5 ? wheel(a[1]) : wheel(b[1]))[1] === "A" ? a[1].replace("B", "A") : a[1].replace("A", "B"), turn(a[1], b[1]) * f + v - (bend[a[0]] + (bend[b[0]] - bend[a[0]]) * f));
    });
    return { keys, steps: bend };
  }
  /* Цена тональности: резкий переход от предыдущего трека важнее, чем отход от плана.
     Спорят только тянущиеся звуки, поэтому у ударной пары цена перехода меньше. */
  function keyCost(prev, t, want) {
    const jump = prev ? keyDistance(prev.key, t.key) ?? 2 : 0, off = want ? keyDistance(t.key, want) ?? 2 : 0;
    const tonal = prev ? 1 - 0.7 * (Math.max(prev.pct.perc ?? 50, t.pct.perc ?? 50) / 100) : 1;
    return Math.max(0, jump - 1) * T.keyJump * tonal + off * T.keyPlan;
  }
  const arcHeights = (r) => Array.from({ length: r.count }, (_, i) => sample(r.points, i, r.count));
  /* Почти ровную арку темп не повторяет: идёт от начала к концу. */
  const followsArc = (r) => { const h = arcHeights(r); return r.bpmMode === "line" && Math.max(...h) - Math.min(...h) >= 8; };
  function plan(db, r, places = new Map()) {
    const guides = r.refs.filter((x) => x.role === "guide").map((x) => db.byId.get(x.id)), color = COLORS[r.color];
    const at = guides.length ? [] : r.refs.map((x) => [[...places].find(([, id]) => id === x.id)?.[0], db.byId.get(x.id)]).filter(([i]) => i != null).sort((x, y) => x[0] - y[0]);
    const kinAt = (i, k) => {
      if (guides.length) return mean(guides.map((t) => t.pct[k] ?? 50));
      if (!at.length) return null;
      const right = at.findIndex(([j]) => j >= i);
      if (right < 0) return at[at.length - 1][1].pct[k] ?? null;
      const [j, b] = at[right]; if (right === 0) return b.pct[k] ?? null;
      const [h, a] = at[right - 1]; if (a.pct[k] == null || b.pct[k] == null) return null;
      return a.pct[k] + (b.pct[k] - a.pct[k]) * ((i - h) / (j - h));
    };
    const heights = arcHeights(r), low = Math.min(...heights), span = Math.max(...heights) - low, along = followsArc(r);
    return Array.from({ length: r.count }, (_, i) => {
      const f = r.count < 2 ? 0 : i / (r.count - 1), target = Object.fromEntries(KIN.map((k) => [k, kinAt(i, k)]));
      if (color.key) target[color.key] = clamp((kinAt(i, color.key) ?? 50 - color.by / 2) + color.by * f, 5, 95);
      return { i, line: heights[i], bpm: r.bpmFrom + (r.bpmTo - r.bpmFrom) * (along ? (heights[i] - low) / span : f), kin: target };
    });
  }
  /* Громкость и частота атак не связаны (ρ ≈ 0), поэтому не усредняются: трек должен попасть в линию по обеим. */
  const lineOff = (t, s) => Math.max(Math.abs(t.pct.lufs - s.line), Math.abs(t.pct.ons - s.line));
  const kinOff = (t, s) => { const v = Object.keys(s.kin).filter((k) => s.kin[k] != null && t.pct[k] != null).map((k) => Math.abs(t.pct[k] - s.kin[k])); return v.length ? mean(v) : 0; };
  const tempoOff = (t, s) => { let r = t.bpm / s.bpm; if (r > 1.41) r /= 2; else if (r < 0.71) r *= 2; return Math.abs(r - 1) * 100; };
  const usable = (t) => t.bpm != null && t.lufs != null && t.ons != null && t.dur != null && !(t.ready && !t.lc.length);
  const KINW = { free: 0.35, mid: 0.8, tight: 1.6 };
  /* Без опор выбор Stay close не виден, поэтому вес средний. */
  function fit(t, s, r) {
    const line = lineOff(t, s) / T.line, kin = (kinOff(t, s) / T.kin) * KINW[r.refs.length ? r.kinship : "mid"], tempo = (tempoOff(t, s) / r.step) * 0.7;
    return { line, kin, tempo, total: line + kin + tempo };
  }
  const SEAM_COST = { good: 0, ok: 0.5, unsure: 1.6, bad: 3 };
  const artist = (t) => (t.a || "").toLowerCase().split(/,|&| feat| ft\.| vs| x /)[0].trim();

  /* Версия 1 выбирает из всех треков, каждая следующая из своей случайной части. Жребий у трека один на весь сет:
     с отдельным жребием на каждое место одни и те же треки возвращались почти в каждую версию. */
  function lot(id, version) {
    let x = Math.imul(id, 0x9e3779b1) ^ Math.imul(version, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d); x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return (x ^ (x >>> 16)) >>> 0;
  }
  function draw(list, version) {
    if (version === 1) return list;
    const keep = Math.ceil(Math.max(list.length * T.share, Math.min(T.few, list.length / 2)));
    return list.map((t) => [lot(t.id, version), t]).sort((x, y) => x[0] - y[0]).slice(0, keep).map((x) => x[1]);
  }

  /* Луч: сначала меньше неподходящих стыков, потом сумма отклонений. Генератор, чтобы показывать ход расчёта. */
  /* Всё, что известно до проверки стыков: места, закреплённые треки, кандидаты. */
  function prepare(db, r) {
    let slots = plan(db, r); const n = r.count, banned = new Set(r.banned || []);
    const pool = db.tracks.filter((t) => usable(t) && !banned.has(t.id) && t.dur - t.s1 - t.s0 > 120);
    const fixed = new Map();
    // Первый и последний трек важнее закреплений: и на их местах, и их самих на других местах.
    const first = r.refs.find((x) => x.role === "start"), last = r.refs.find((x) => x.role === "end");
    if (first) fixed.set(0, first.id);
    if (last && !fixed.has(n - 1)) fixed.set(n - 1, last.id);
    for (const p of r.pins || []) if (p.slot < n && !fixed.has(p.slot) && ![...fixed.values()].includes(p.id)) fixed.set(p.slot, p.id);
    for (const x of r.refs.filter((y) => y.role === "in")) {
      if ([...fixed.values()].includes(x.id)) continue;
      const t = db.byId.get(x.id), free = slots.filter((s) => !fixed.has(s.i));
      if (free.length) fixed.set(free.sort((p, q) => fit(t, p, r).total - fit(t, q, r).total)[0].i, x.id);
    }
    slots = plan(db, r, fixed); const tune = keyPlan(db, r, fixed), want = (i, home) => (!tune ? null : tune.keys ? tune.keys[i] : home ? shift(home, tune.steps[i]) : null);
    for (const id of fixed.values()) if (!usable(db.byId.get(id))) throw new Error(`“${db.byId.get(id).name}” has not been analyzed with SONARA yet`);
    const guides = new Set(r.refs.filter((x) => x.role === "guide").map((x) => x.id)), held = new Set(fixed.values());
    const ranked = (s) => fixed.has(s.i) ? [{ t: db.byId.get(fixed.get(s.i)), f: fit(db.byId.get(fixed.get(s.i)), s, r) }]
        : draw(pool.filter((t) => !held.has(t.id) && !guides.has(t.id) && tempoOff(t, s) <= r.step), r.version).map((t) => ({ t, f: fit(t, s, r) })).sort((x, y) => x.f.total - y.f.total).slice(0, tune ? 240 : 90);
    return { slots, fixed, pool, tune, want, ranked };
  }
  /* Треки, чьи кривые понадобятся сборке. */
  function shortlist(db, r) { const p = prepare(db, r); return p.slots.flatMap((s) => p.ranked(s).map((x) => x.t.id)); }
  function* build(db, r) {
    const { slots, fixed, pool, tune, want, ranked: rank } = prepare(db, r), n = r.count;
    let beam = [{ path: [], cost: 0, bad: 0 }];
    for (const s of slots) {
      const ranked = rank(s), next = [];
      for (const state of beam) {
        const prev = state.path.length ? db.byId.get(state.path[state.path.length - 1]) : null;
        const near = state.path.slice(-3).map((id) => artist(db.byId.get(id)));
        const home = state.path.length ? db.byId.get(state.path[0]).key : null;
        // С тональностью смотрим шире, но стыки считаем только у лучших.
        const list = !tune ? ranked : ranked.map((x) => ({ ...x, k: keyCost(prev, x.t, want(s.i, home)) })).sort((x, y) => x.f.total + x.k - y.f.total - y.k).slice(0, T.keyList);
        for (const { t, f, k = 0 } of list) {
          if (state.path.includes(t.id)) continue;
          const j = prev ? seam(db, prev, t, r.bars) : null;
          const again = artist(t) && near.includes(artist(t)) ? 2 : 0;
          next.push({ path: [...state.path, t.id], bad: state.bad + (j && j.verdict === "bad" ? 1 : 0), cost: state.cost + f.total + k + again + (j ? SEAM_COST[j.verdict] * r.strict : 0) });
        }
      }
      if (!next.length) throw new Error(`No tracks are left for slot ${s.i + 1} at ${Math.round(s.bpm)} BPM ±${r.step}%. Change the tempo or raise the tempo tolerance.`);
      next.sort((x, y) => x.bad - y.bad || x.cost - y.cost);
      beam = next.slice(0, 24);
      yield { slot: s.i + 1, of: n };
    }
    return { recipe: JSON.parse(JSON.stringify(r)), slots, pool: pool.length, fixed: [...fixed.keys()], items: beam[0].path, keys: tune ? slots.map((s) => want(s.i, db.byId.get(beam[0].path[0]).key)) : null };
  }
  function buildNow(db, r) { const g = build(db, r); let x; do x = g.next(); while (!x.done); return x.value; }

  /* Треки, чьи кривые нужны объяснению места i. */
  function whyIds(db, set, i) {
    const r = set.recipe, s = set.slots[i], held = new Set(set.items), all = db.tracks.filter((x) => usable(x) && !held.has(x.id) && tempoOff(x, s) <= r.step);
    const best = all.map((x) => [fit(x, s, r).total, x.id]).sort((x, y) => x[0] - y[0]).slice(0, 80).map((x) => x[1]);
    return [set.items[i - 1], set.items[i], set.items[i + 1], ...best, ...all.filter((x) => lineOff(x, s) <= T.line && kinOff(x, s) <= T.kin).map((x) => x.id)].filter((x) => x != null);
  }
  /* Сколько треков осталось после каждого условия на этом месте, и чем выбранный взял. */
  function why(db, set, i) {
    const r = set.recipe, s = set.slots[i], t = db.byId.get(set.items[i]);
    const used = new Set(set.items.filter((_, k) => k !== i)), prev = i ? db.byId.get(set.items[i - 1]) : null, next = i < set.items.length - 1 ? db.byId.get(set.items[i + 1]) : null;
    const all = db.tracks.filter((x) => usable(x) && !used.has(x.id) && !(r.banned || []).includes(x.id));
    const tempo = all.filter((x) => tempoOff(x, s) <= r.step), line = tempo.filter((x) => lineOff(x, s) <= T.line), kin = line.filter((x) => kinOff(x, s) <= T.kin);
    const fits = (x) => (!prev || seam(db, prev, x, r.bars).verdict !== "bad") && (!next || seam(db, x, next, r.bars).verdict !== "bad");
    const seams = kin.filter(fits);
    const alternatives = tempo.filter((x) => x.id !== t.id && !r.refs.some((y) => y.id === x.id)).map((x) => ({ t: x, f: fit(x, s, r) })).sort((x, y) => x.f.total - y.f.total).slice(0, 60)
      .map(({ t: x, f }) => {
        const a = prev ? seam(db, prev, x, r.bars).verdict : "good", b = next ? seam(db, x, next, r.bars).verdict : "good";
        return { id: x.id, a, b, cost: f.total + (SEAM_COST[a] + SEAM_COST[b]) * r.strict + (set.keys ? keyCost(prev, x, set.keys[i]) + (next ? keyCost(x, next, null) : 0) : 0) };
      }).sort((x, y) => x.cost - y.cost).slice(0, 5);
    return { slot: s, track: t, line: lineOff(t, s), kin: kinOff(t, s), kinRank: Math.round((all.filter((x) => kinOff(x, s) > kinOff(t, s)).length / all.length) * 100),
      tempo: tempoOff(t, s), want: set.keys?.[i] ?? null, jump: prev && set.keys ? keyDistance(prev.key, t.key) : null, prevKey: prev?.key ?? null, funnel: [["Available tracks", all.length], ["Tempo fits", tempo.length], ["On the curve", line.length], ["Similar character", kin.length], ["Mix with both neighbors", seams.length], ...(set.keys && prev ? [["Of those, close in key", seams.filter((x) => (keyDistance(prev.key, x.key) ?? 9) <= 1).length]] : [])], alternatives, pinned: set.fixed.includes(i) };
  }
  root.Engine = { T, KIN, SHAPES, COLORS, load, fromLibrary, attach, shortlist, whyIds, loud, seam, build, buildNow, why, plan, followsArc, gridTrust, exits, keyDistance, keyPlan, inside, median, usable, clamp };
})(typeof window === "undefined" ? globalThis : window);
