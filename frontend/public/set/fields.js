"use strict";
docHeader();
let db = Library.db; const n1 = (v, d = 1) => v.toFixed(d).replace("-", "−");
const F = {
  lufs: ["LUFS", (v) => n1(v)], stm: ["LUFS", (v) => n1(v)], mom: ["LUFS", (v) => n1(v)], tp: ["dBTP", (v) => n1(v)], crest: ["dB", (v) => n1(v)], crestF: ["dB", (v) => n1(v)], lra: ["LU", (v) => n1(v)],
  side: ["%", (v) => n1(v * 100)], sideLow: ["%", (v) => n1(v * 100, 2)], corr: ["", (v) => n1(v, 2)], p05: ["", (v) => n1(v, 2)], cent: ["Hz", (v) => Math.round(v)], flat: ["", (v) => n1(v, 3)], bass: ["dB", (v) => n1(v)], high: ["dB", (v) => n1(v)], ons: ["per s", (v) => n1(v)], perc: ["%", (v) => Math.round(v * 100)], front: ["%", (v) => n1(v * 100)], bpm: ["BPM", (v) => n1(v)],
};
const q = (k, p) => { const a = db.sorted[k]; return a[Math.round(p * (a.length - 1))]; };
const TEXT = { conf: "not read", key: "1A … 12A, 1B … 12B", kn: "a word", kc: "0 … 1, a list", pc: "a word", cc: "1.2 … <b>1.7</b> … 2.0 per s", ds: "0.05 … <b>0.16</b> … 0.34" };
function scaleText(k) {
  if (k in TEXT) return TEXT[k];
  if (!(k in F)) return "over time";
  if (!db.sorted[k].length) return "—";
  const [unit, format] = F[k];
  return `${format(q(k, 0.05))} … <b>${format(q(k, 0.5))}</b> … ${format(q(k, 0.95))} ${unit}`.replace(" %", "%");
}
// [key, field, by ear, role, affects, when empty or the beat is weak]
// block title and what you hear at low, medium and high
const LISTEN = {
  lufs: ["Track loudness","Low: softer and farther, you want to turn it up. Medium: usual loudness. High: the sound is right in your face and presses. Leave the volume alone."],
  crestF: ["Peaks above the background","Low: an even dense wall, the kick does not stand out. Medium: hits are heard separately. High: hits stick out and click, with air between them."],
  lra: ["Swing between quiet and loud parts","First 10 s of a quiet place, then 10 s of a loud one. Low: the level barely changes. Medium: a clear lift. High: a sharp jump."],
  side: ["Width","Use headphones. Low: everything in the middle of your head, as from one speaker. Medium: hats and echo slightly to the sides. High: effects and pads clearly left and right."],
  sideLow: ["Low-end width","First 10 s in stereo, then the same in mono. Low and medium: the bass does not change in mono. High: it weakens or changes color."],
  p05: ["Risk of loss in mono","First 10 s in stereo, then the same in mono. Here low is worse: part of the sound vanishes in mono. Medium: slightly quieter. High: nothing is lost."],
  cent: ["Brightness","Low: dark and muffled, as behind a door. Medium: highs and lows in balance. High: ringing, hats and hiss in front."],
  bass: ["Low end against the mids","Low: synths, chords, voice in front. Medium: bass and mids are equal. High: bass and kick lead."],
  flat: ["Noisiness","Low: clean tones, almost no hiss. Medium: notes and rustle together. High: a lot of hiss or distortion."],
  ons: ["Onset density","Low: spacious, every sound apart. Medium: a usual dance pattern. High: restless, small percussion fills the gaps."],
  perc: ["Share of percussion","Compare the kind of hits, not their number: the tail of a boomy kick counts as sustained sound. Low: boomy and fused, kick and bass ring on. Medium: half and half. High: dry, with short hits, clicks and hats in front."],
  front: ["Changing foreground","Listen to everything above the bass. Low: one loop runs almost unchanged. Medium: a loop with rare inserts. High: a voice, a solo or a part that keeps changing."],
  bpm: ["Tempo","Low: a calmer step. Medium: the usual club step. High: clearly rushing. Tap along and check the number."],
};
const G = [
  ["g1", "1. Loudness", "How loud a track feels as a whole and how that loudness moves over time.", [
    ["lufs", "integrated_loudness_lufs", "Quieter and softer, or louder and more driving, over the whole track", "Setting: an axis of the set arc. Also the gain hint", "The shape of the set, gain at a transition, a number on the <b>Track</b> tab", "Empty: never picked; as an anchor it stops the build"],
    ["lc", "loudness_curve", "Where the track breathes: intro, break, decline at the end", "Transition", "Exit point, loudness step and dip in a transition, chart on the card", "Empty: never picked; as an anchor it stops the build"],
    ["stm", "loudness_short_term_max_db", "The loudest 3 s", "Info. Repeats LUFS (0.96)", "Nothing", "Not shown"],
    ["mom", "max_momentary_loudness_lufs", "The loudest 0.4 s", "Info. Repeats LUFS (0.91)", "Nothing", "Not shown"],
    ["tp", "true_peak_dbtp", "Cannot be told by ear", "Info: 56% of tracks are above 0", "Shown on the <b>Track</b> tab", "Empty: a dash"]],
    ["lufs"]],
  ["g2", "2. Dynamics", "Whether hits have room to punch, and how far quiet and loud parts differ.", [
    ["crestF", "crest_factor_frame_mean_db", "Low: a dense wall. High: clicks and kick stand out", "Hidden calculation: character axis “Punch”", "Track choice", "Empty: the axis is skipped, the other four decide"],
    ["lra", "loudness_range_lu", "Low: the track runs evenly. High: a deep break or a long build-up", "Feature for Rhythm Lab", "Shown on the <b>Track</b> tab, does not pick tracks. The curve shows where the swing is", "Empty: a dash"],
    ["crest", "crest_factor_db", "The same as loudness, reversed", "Not used: repeats LUFS (−0.91)", "Nothing", "Not shown"]],
    ["crestF","lra"]],
  ["g3", "3. Stereo", "How far the sound opens to the sides and what happens to it in mono.", [
    ["side", "stereo_side_ratio", "0: all in the center. More: pads and effects spread to the sides", "Hidden calculation: character axis “Width”", "Track choice", "Empty: the axis is skipped"],
    ["sideLow", "stereo_side_ratio_low", "Bass stays centered or spreads. A wide bass weakens in mono", "Warning above 5%", "A hint at the transition: “Across the whole tracks”", "Empty: no hint appears"],
    ["p05", "stereo_correlation_p05", "Below zero: at moments part of the sound vanishes in mono", "Warning below 0", "Chip on the card, hint at the transition", "Empty: no chip or hint appears"],
    ["corr", "stereo_correlation_mean", "The same as width, reversed", "Not used: repeats width (−0.81)", "Nothing", "Not shown"]],
    ["side","sideLow","p05"]],
  ["g4", "4. Timbre", "Dark or bright, clean or noisy, how much low end against the mids.", [
    ["cent", "spectral_centroid_hz", "Low: muffled and dark. High: a lot of highs, hats, air", "Hidden calculation: character axis “Brightness”. Under Advanced: “Gets brighter” or “Gets darker”", "Track choice", "Empty: the axis is skipped"],
    ["bass", "mel_bands_mean_blob: lows minus mids", "High: bass and kick in front. Low: voice, synths, chords in front", "Hidden calculation: character axis “Low end”", "Track choice", "Empty: the axis is skipped"],
    ["high", "mel_bands_mean_blob: highs minus average", "Almost the same as brightness (0.93)", "Not used: repeats brightness", "Nothing", "Not shown"],
    ["flat", "spectral_flatness", "Low: notes are heard. High: rustle, hiss, distortion", "Feature for Rhythm Lab. Repeats brightness (0.84)", "Nothing", "Not shown"]],
    ["cent","bass","flat"]],
  ["g5", "5. Onsets and percussion", "How often something starts and how much of the sound is percussive.", [
    ["ons", "onset_density_per_second", "Low: rare events, a lot of air. High: restless rolls and small percussion", "Setting: the second axis of the set arc", "The shape of the set", "Empty: never picked; as an anchor it stops the build"],
    ["onsets", "onsets", "Where exactly hits and notes stand", "Transition", "“Combined onsets” and “Steady beat” at a transition", "Empty: onsets read low and Good, the beat asks to “Check by ear”"],
    ["front", "repet_foreground_ratio", "Low: loops. High: a voice, a solo, a changing part", "Setting: under Advanced, “More changing foreground” or “More loop-based”. It joins the character only if the difference is audible", "Track choice, if the setting is on", "Empty: the axis is skipped"],
    ["perc", "hpss_percussive_ratio", "Low: sustains, sings, hums. High: knocks and clicks", "Hidden calculation: character axis “Percussion”. Also a setting under Advanced", "Track choice", "Empty: the axis is skipped"]],
    ["ons","perc","front"]],
  ["g6", "6. Tempo and beatgrid", "How fast the track runs and where the beats are.", [
    ["bpm", "detected_bpm", "Speed. Checked by you: the number is practically exact", "Setting: tempo at the start and at the end. Rises by default", "Track choice, tempo match at a transition", "Empty: never picked; as an anchor it stops the build"],
    ["conf", "bpm_confidence", "Matches nothing you can hear", "Not used: your check showed it does not reflect reality", "Nothing", "Not shown"],
    ["beats", "beat_times_sec", "The beats you nod to", "Transition", "“Steady beat” at a transition", "Empty: “Check by ear”"],
    ["downs", "downbeats", "The “one” of each bar", "Transition", "Bar marks on the chart. Entry and exit points if there are no phrases", "Empty: entry at the start of the sound, not tied to a bar"],
    ["phrases", "four_bar_starts", "Where each 4-bar phrase starts", "Transition", "Exit and entry points, the step of “− 4 bars” and “+ 4 bars”", "Empty: bars are counted from the end of the track"],
    ["parts", "segments", "Intro, drop, breakdown, outro", "Transition", "Section strip on the transition chart. It does not choose the exit point: half the tracks have an outro shorter than 16 bars", "Empty: no strip"],
    ["bars", "bar_low_db", "In which bars the bass plays", "Transition", "The “Bass” line at a transition: how many bars the basses play together and where to swap them. Does not affect the verdict", "Empty: no line"]],
    ["bpm"]],
  ["g7", "7. Key", "The key of the track. It affects the choice only if you switch Key on.", [
    ["key", "detected_key_camelot", "Neighboring Camelot codes, such as 8A and 9A, sound together without clashing notes", "Setting: Off, Auto or Range", "Track choice. Auto follows the arc. The <b>Track</b> tab always shows it with the steps to both neighbors. With Key on, a label at the transition", "Empty: the track stays available but loses to compatible ones"],
    ["kn", "detected_key_name", "The same in words: A minor instead of 8A", "Info. Repeats Camelot", "Nothing", "Not shown"],
    ["kc", "key_confidence, key_candidates_json", "Cannot be told by ear", "Not used: it says how close the track is to a key profile, not whether the key is right", "Nothing", "Not shown"],
    ["pc", "predominant_chord", "The most frequent chord", "Not used: it sounds 24% of the time on average (old measurement, 1000 tracks) and does not describe the key", "Nothing", "Not shown"],
    ["cc", "chord_changes_per_second", "How often the harmony changes", "Not used: most tracks have 0.6–0.9 changes per beat, too little to tell apart", "Nothing", "Not shown"],
    ["ds", "dissonance_score", "Harshness of chords", "Not used: nearly repeats “Low end” (−0.79)", "Nothing", "Not shown"]],
    []],
];
const ROLECLS = { Setting: "accent", Warning: "warn" };
/* In these blocks a track is compared with itself: quiet against loud, or stereo against mono. */
const HALVES = new Set(["lra", "p05", "sideLow"]);
/* Library positions for low, medium and high. The very edges are avoided: odd files live there.
   Exception: a wide low end and a loss in mono are audible only near the edge. */
const GOALS = { sideLow: [10, 50, 100], p05: [1, 50, 90] };
/* Tracks closest to position goal. Other qualities stay near the middle, LUFS almost equal. */
function nearest(k, goal, used, count) {
  const other = ["lufs", "ons", "cent", "bass", "crestF", "perc", "side"].filter((x) => x !== k), mid = db.sorted.lufs[db.sorted.lufs.length >> 1];
  const cost = (t) => (used.has(t.id) || t.pct[k] == null || !Engine.usable(t) ? 1e9 : Math.abs(t.pct[k] - goal) * 6 + (k === "lufs" || HALVES.has(k) ? 0 : Math.abs(t.lufs - mid) * 25) + other.reduce((s, x) => s + Math.abs((t.pct[x] ?? 50) - 50), 0) * 0.35);
  return db.tracks.map((t) => [cost(t), t]).sort((a, b) => a[0] - b[0]).slice(0, count).map((x) => x[1]);
}
const windows = (a, size) => Array.from({ length: Math.max(0, a.length - size + 1) }, (_, i) => a.slice(i, i + size).reduce((s, v) => s + v, 0) / size / 10);
/* Difference between the loud and quiet places the server puts side by side in the clip. */
function leap(t) { const v = windows(t.lc, 8).slice(10, -20); return v.length ? Math.max(...v) - Math.min(...v) : 0; }
/* Where to listen: 20 seconds at the usual loudness of the track, to avoid a break. */
function mainPlace(t) {
  const from = Math.floor(t.dur * 0.25), v = windows(t.lc, 18).slice(from, Math.max(from + 1, Math.floor(t.dur * 0.8) - 20)).map((x) => Math.abs(x - t.lufs));
  return v.length ? from + v.indexOf(Math.min(...v)) : t.dur * 0.4;
}
async function pick(k, used) {
  const ids = [];
  for (const [i, goal] of (GOALS[k] || [3, 50, 97]).entries()) {
    const list = nearest(k, goal, used, k === "lra" ? 12 : 1);
    if (k === "lra") {
      // A single range number misleads, so the curve decides. The two largest jumps are skipped: that is silence inside the file.
      await Library.curves(list.map((t) => t.id));
      list.sort((a, b) => leap(a) - leap(b));
    }
    const track = list[Math.floor((list.length - 1) * [0, 0.5, 0.82][i])];
    if (track && !used.has(track.id) && track.pct[k] != null) { used.add(track.id); ids.push(track.id); }
    else ids.push(null);
  }
  return ids;
}
/* Two more tracks per position. A small database may run short, then the list is shorter. */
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
const names = ["Low", "Medium", "High"];
const row = (k, id, i, label) => {
  const r = db.byId.get(id), clip = HALVES.has(k) ? `x${{ lra: "loudness", sideLow: "bass" }[k] || "mono"}-${id}` : `b${id}`, name = esc(r.name);
  return `<div class="trk" data-row="${clip}">${playButton(clip, r.name, HALVES.has(k) ? (k === "lra" ? "10 s quiet, 10 s loud" : "10 s stereo, 10 s mono") : `${LISTEN[k][0]}: ${names[i].toLowerCase()}`)}${label}<span title="${name}">${name}</span><div class="bar" title="${r.pct[k]} of 100"><i style="left:${r.pct[k]}%"></i></div><b>${`${F[k][1](r[k])} ${F[k][0]}`.replace(" %", "%")}</b></div>`;
};
/* levels: a list of tracks for low, medium and high. The first is visible, the button reveals the rest. */
const listen = (k, levels) => `<div class="demo" data-listen="${k}"><h3>${icon("headphones")}${LISTEN[k][0]}</h3><p>${LISTEN[k][1]}</p>${levels.map(([first, ...rest], i) => {
  if (!first) return "";
  const more = `more-${k}-${i}`;
  return row(k, first, i, rest.length ? `<button type="button" class="trk-more" data-more="${more}" aria-expanded="false" aria-controls="${more}" aria-label="${names[i]}: more examples" title="Show ${rest.length} more">${names[i]}${icon("chevron-down")}</button>` : `<span class="sb-hint">${names[i]}</span>`)
    + (rest.length ? `<div id="${more}" hidden>${rest.map((id) => row(k, id, i, "<span></span>")).join("")}</div>` : "");
}).join("")}</div>`;
/* The blocks depend on the database, so they are drawn after the server answers. */
async function show() {
  await Library.refresh();
  db = Library.db;
  $("#stamp").textContent = `${db.tracks.length.toLocaleString("en")} of ${db.total.toLocaleString("en")} tracks have SONARA analysis.`;
  const chosen = {}, used = new Set();
  if (db.tracks.length < 40) {
    $("#stamp").append(" Listening examples need at least 40 analyzed tracks.");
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
    <div class="tw"><table><thead><tr><th>Field and role</th><th>By ear</th><th>What it affects</th><th>Scale · 5 / 50 / 95%</th></tr></thead>
    <tbody>${rows.map(([k, f, ear, role, on, none]) => `<tr data-field="${k}">
      <td><code>${f}</code><br><span class="sb-chip ${ROLECLS[role.split(/[ :]/)[0]] || ""}">${role.split(/[:.]/)[0].replace(/ (above|below|for).*/, "")}</span></td>
      <td>${ear}</td>
      <td><b>${on}</b><div>${role.replace(/^(Setting|Info|Hidden calculation|Not used)[:.]\s*|^Transition$/, "")}</div><small>${none}</small></td>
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
  $("#field-count").textContent = count ? `Fields · ${count}` : "No matches";
}
$("#field-query").oninput = filterFields;
function clearFilter() {
  if (!$("#field-query").value) return;
  $("#field-query").value = "";
  filterFields();
}
$(".toc").addEventListener("click", (e) => { if (e.target.closest("a")) clearFilter(); });
$(".toc select").addEventListener("change", clearFilter, true);

/* The whole row is clickable; the shared deck at the bottom plays. */
Deck.bpm = (clip) => db.byId.get(+clip.match(/\d+$/)[0])?.bpm;
Deck.key = (clip) => db.byId.get(+clip.match(/\d+$/)[0])?.key;
Player.from = (clip) => (clip[0] === "b" ? mainPlace(db.byId.get(+clip.slice(1))) : 0);
Deck.neighbours = () => { const l = $$(".trk [data-clip]").filter((b) => b.offsetParent || b.dataset.clip === Player.clip), i = l.findIndex((b) => b.dataset.clip === Player.clip), go = (b) => (i >= 0 && b ? [b.dataset.clip, b.dataset.name, b.dataset.kind] : null); return [go(l[i - 1]), go(l[i + 1])]; };
document.addEventListener("click", (e) => {
  const more = e.target.closest("[data-more]");
  if (more) { const list = $("#" + more.dataset.more); list.hidden = !list.hidden; more.setAttribute("aria-expanded", !list.hidden); return; }
  const row = e.target.closest(".trk"); if (row) $("[data-clip]", row).click();
});
document.addEventListener("playersync", () => $$(".trk").forEach((row) => row.classList.toggle("on", row.dataset.row === Player.clip)));
renderGroups();
show().catch((e) => {
  $("#stamp").innerHTML = `<span class="guess">Examples are unavailable. ${esc(e.message)}</span>`;
  renderGroups();
});
