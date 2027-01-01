"use strict";
docHeader();
let t = null;
const bar = (n, k, v, ref) => t.pct[k] == null ? `<div>${n} · no data</div>` : `<div class="sb-scale"><span>${n}</span><div class="bar">${ref != null ? `<u style="left:${ref}%"></u>` : ""}<i style="left:${t.pct[k]}%"></i></div><span class="val">${v}</span></div>`;
$("#d-line").innerHTML = `<div class="diagram-key"><span class="sb-chip example">example</span><b>● Loudness</b><b>◇ Onset density</b><b>┄ Target</b></div><svg viewBox="0 0 700 120" width="100%" height="120" role="img" aria-label="Set line: tolerance band and pairs of marks">
<path class="sb-band" d="M20,70 L240,28 L460,20 L680,62 L680,98 L460,56 L240,64 L20,106 Z"/><path class="sb-target" d="M20,88 L240,46 L460,38 L680,80"/>${[[60, 82, 76], [200, 50, 58], [340, 44, 38], [480, 30, 78], [620, 72, 66]].map(([x, a, b]) => `<line class="sb-stem" x1="${x}" x2="${x}" y1="${a}" y2="${b}"/><circle class="sb-loud" cx="${x}" cy="${a}" r="4.5"/><rect class="sb-ons" x="${x - 4}" y="${b - 4}" width="8" height="8" transform="rotate(45 ${x} ${b})"/>`).join("")}</svg>
<p class="sb-hint">The band around the target shows the allowed deviation. Track 4 is loud enough, but its onsets are much sparser than needed.</p>`;
/* Live example: any track of the current database. */
async function kinds() {
  await Library.refresh(); t = Library.db.tracks.find((x) => Engine.usable(x)); if (!t) {
    $("#kinds").innerHTML = '<tr><td colspan="4">A live example needs a track with SONARA analysis.</td></tr>'; return;
  }
  await Library.curves([t.id]);
  $("#kinds").innerHTML = [
  ["Loudness", "Mark on the line and a curve", `${spark(t, [t.start, t.end - 40])}`, "Library position on the line, course over time on the card. Vertical marks: where the track enters and leaves. LUFS as a number only in <b>File LUFS</b> and in the gain hint: “turn the second track up 2.1 dB.”"],
  ["Dynamics", "Corner of the character figure", bar("Punch", "crestF", t.crestF == null ? "" : `${num(t.crestF)} dB`, 40), "Only on the <b>Track</b> tab, one of five corners: filled is the track, dashed is the target. The scale here shows the same library position."],
  ["Stereo", "Corner of the figure and a chip", bar("Width", "side", `${num(t.side * 100)}%`) + (t.p05 < 0 ? '<span class="sb-chip warn" style="margin-top:6px">check in mono</span>' : ""), "Width is a corner of the figure. Mono risk is a chip, shown only when there is one. We do not write “all good”."],
  ["Timbre", "Corners of the figure", bar("Brightness", "cent", `${Math.round(t.cent)} Hz`, 45) + bar("Low end", "bass", t.bass == null ? "" : `${signed(t.bass)} dB`, 60), "Two corners and their numbers. In a transition only words: “The second track is noticeably brighter.” under “Across the whole tracks.”"],
  ["Onsets and percussion", "Mark on the line, ticks, corner of the figure", `<svg width="220" height="16" aria-hidden="true"><path d="${t.onsets.slice(20, 120).map((o) => `M${((o - t.onsets[20]) * 11).toFixed(1)},2v12`).join("")}" stroke="var(--deck-a)"/></svg>${bar("Percussion", "perc", `${Math.round(t.perc * 100)}%`)}`, "One tick is one onset. Ticks appear only on the transition chart; over a whole track they merge."],
  ["Tempo and beatgrid", "Number, marks, verdict", `<span class="sb-bpm" style="display:inline-block;padding:4px 10px">${t.bpm.toFixed(0)}</span> <span class="sb-chip example">${icon("headphones")}Check by ear · example</span>`, "Whole BPM on the card, one decimal in <b>Details</b>. Bars are short marks under the curve. When there are few steady beats, the transition verdict says so."],
].map(([a, b, c, d]) => `<tr><td><b>${a}</b></td><td>${b}</td><td>${c}</td><td>${d}</td></tr>`).join("");
  labelTables();
}
$("#comps").innerHTML = `<p><b>Deck.</b> One player for everything. It appears at the bottom after you press play and closes with the cross. The disc plays and pauses. The large wave runs under a red needle, and the strip below it seeks through the whole clip. Wave colors: blue lows, orange mids, highs in the text color. A transition shows where the second track comes in and the first one is out. Keys: Space and arrows. Try it in <a href="index.html">SET BUILDER</a>.</p><p><b>Set timeline.</b> Wave height comes from the track's loudness over time, width from its length. Tracks and transition marks are both clickable.</p><p><b>Four gauges.</b> One per transition check: a number and a zoned scale with a marker. An explanation appears on hover.</p><div class="grid2">
<div class="demo"><h3 style="margin-top:0">Transition verdict</h3>${Object.entries(VERDICT).map(([k, [i, n]]) => `<div class="sb-verdict" data-v="${k}" style="margin:8px 0">${icon(i)}<div><strong>${n}</strong><p>${{ good: "Ready to mix as is.", ok: "It will mix, with one weak spot.", unsure: "There is too little data for a confident verdict.", bad: "Better to swap one of the tracks." }[k]}</p></div></div>`).join("")}</div>
<div class="demo"><h3 style="margin-top:0">Row between cards</h3>${Object.entries(VERDICT).map(([k, [i, n]]) => `<div class="sb-link" data-v="${k}" style="margin:6px 0">${icon(i)}<span data-v="${k}">${n}</span><span>tempo +0.8%, loudness −1.0 LU</span></div>`).join("")}<p class="sb-hint">The whole row is clickable. Two numbers, tempo and loudness step, plus both keys when Key is on and “approved by ear” or “rejected by ear” after your answer.</p>
<h3>Card chips</h3><div class="sb-chips"><span class="sb-chip accent">${icon("pin")}anchor</span><span class="sb-chip accent">${icon("pin")}pinned</span><span class="sb-chip">on curve</span><span class="sb-chip warn">27 off curve</span><span class="sb-chip warn">check in mono</span><span class="sb-chip example">vocals · example</span></div><p class="sb-hint" style="margin-top:8px">Accent color: your decision. Neutral: a fact. Yellow: check it. Dashed: example, not real data.</p></div>
<div class="demo"><h3 style="margin-top:0">How candidates were narrowed down</h3><div class="sb-funnel">${[["Available tracks", 989], ["Tempo fits", 734], ["On the curve", 50], ["Similar character", 15], ["Mix with both neighbors", 9]].map(([n, c]) => `<div><span>${n}</span><span><i style="width:${(c / 989) * 100}%"></i></span><b>${c}</b></div>`).join("")}</div><p class="sb-hint" style="margin-top:8px">Shows what to relax when there is little choice. With Key on there is a sixth step, “Of those, close in key”. Sample numbers.</p></div>
<div class="demo"><h3 style="margin-top:0">Place for a model</h3><div class="sb-example"><div class="sb-row"><b>With models</b><span class="sb-chip example">example</span></div><p>A dashed frame and the word “example” mark every value that is not in the database.</p></div><p class="sb-hint" style="margin-top:8px">Rule for a connected model: the frame and the word go, the place stays.</p></div></div>
<p>To see the transition chart, <a href="index.html">build a set</a> and open <b>Transition</b>. The blue lane is the first track, the orange one the second. On <b>Relative to track</b>, zero is the usual loudness of each track.</p>`;
const tokens = [["--seam-good", "Good", "--preset-percussion-text"], ["--seam-ok", "Workable", "--warning-text"], ["--seam-unsure", "Check by ear", "--blue-text"], ["--seam-bad", "Poor fit", "--danger-text"], ["--deck-a", "Deck A", "--cluster-f0"], ["--deck-b", "Deck B", "--cluster-f1"], ["--accent", "Arc, selection, action", "unchanged"], ["--preset-texture-text", "Place for a model", "unchanged"]];
$("#sw").innerHTML = tokens.map(([k, n, from]) => `<div><i style="background:var(${k})"></i><span><strong>${n}</strong><code>${k}</code><small class="sb-hint">${from}</small></span><b></b></div>`).join("");
function contrast() {
  const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  for (const swatch of $$("#sw > div")) {
    const a = lum(getComputedStyle($("i", swatch)).backgroundColor), bg = lum(getComputedStyle(swatch).backgroundColor);
    const r = (Math.max(a, bg) + 0.05) / (Math.min(a, bg) + 0.05);
    $("b", swatch).textContent = r.toFixed(1) + " ∶ 1";
  }
}
addEventListener("load", contrast); document.addEventListener("themechange", contrast);
kinds().catch((e) => { $("#kinds").innerHTML = `<tr><td colspan="4">${esc(e.message)}</td></tr>`; });
