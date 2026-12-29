import { Fragment, useState } from "react";
import type { SheetSage2Features as Features, SheetSage2MelodySource } from "./api";
import { sheetSage2KeyLabel } from "./sheetsageTimelineData";

type Metric = { label: string; value: string | string[]; description: string };
type Group = { title: string; rows: Metric[]; distributions: Metric[] };

function value(value: number | string | null, unit = "") {
  if (value == null || (typeof value === "number" && !Number.isFinite(value))) return "–";
  return `${typeof value === "number" ? value.toLocaleString("en-US", { maximumFractionDigits: 3 }) : value}${unit}`;
}

function fraction(amount: number | null) {
  return amount == null ? "–" : value(amount * 100, "%");
}

function position(seconds: number | null) {
  if (seconds == null || !Number.isFinite(seconds)) return "–";
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`;
}

function distribution(items: Record<string, number>, kind: "duration" | "count" | "interval", format = (label: string) => label) {
  const entries = Object.entries(items);
  if (!entries.length) return "–";
  if (kind === "interval") entries.sort(([a], [b]) => Number(a) - Number(b));
  else entries.sort(([, a], [, b]) => b - a);
  return entries.map(([label, amount]) => {
    if (kind === "interval") {
      const step = Number(label);
      return `${step > 0 ? "+" : ""}${step} st → ${value(amount)}`;
    }
    const name = format(label);
    return kind === "duration" ? `${name} ${position(amount)}` : `${name} × ${value(amount)}`;
  });
}

function modes(keys: Record<string, number>) {
  const totals: Record<string, number> = {};
  for (const [key, seconds] of Object.entries(keys)) {
    const mode = key.split(":")[1];
    if (mode && mode !== "major" && mode !== "minor") totals[mode] = (totals[mode] ?? 0) + seconds;
  }
  return distribution(totals, "duration", sheetSage2KeyLabel);
}

function metric(label: string, formatted: string | string[], description: string): Metric {
  return { label, value: formatted, description };
}

function groups(features: Features, source: SheetSage2MelodySource): Group[] {
  const f = features;
  const melody = (key: "event_count" | "pitch_min" | "pitch_median" | "pitch_max" | "pitch_range" | "duration_min" | "duration_median" | "duration_mean" | "duration_max" | "duration_std" | "density_per_second" | "coverage_fraction" | "interval_pair_count" | "interval_abs_mean") => f[`melody_${source}_${key}`];
  return [
    { title: "Rhythm", rows: [
      metric("BPM median", value(f.bpm_median), "Typical tempo in quarter notes per minute: the median over all pairs of neighbouring beats."),
      metric("BPM min / max", `${value(f.bpm_min)} / ${value(f.bpm_max)}`, "Slowest and fastest tempo between two neighbouring beats; tiny beat-timing errors widen it even on a steady tempo."),
      metric("BPM deviation", value(f.bpm_std), "How much the tempo between neighbouring beats varies across the track (standard deviation)."),
      metric("Dominant meter", value(f.dominant_meter), "Meter that covers the most time in the track."),
      metric("Beats", value(f.beat_count), "Number of beats tracked across the whole track."),
      metric("Downbeats", value(f.downbeat_count), "Number of bar starts: the first beat of each bar."),
      metric("Meter changes", value(f.meter_change_count), "How many times the meter changes during the track."),
    ], distributions: [metric("Meter durations", distribution(f.meter_durations_s, "duration"), "Total time spent in each meter (min:s).")] },
    { title: "Harmony", rows: [
      metric("Dominant key", value(f.dominant_key && sheetSage2KeyLabel(f.dominant_key)), "Musical key and mode that cover the most time in the track."),
      metric("Key changes", value(f.key_change_count), "How many times the key or the mode changes during the track."),
      metric("Major / minor", `${fraction(f.major_fraction)} / ${fraction(f.minor_fraction)}`, "Share of the track in major and in minor keys; parts in other modes or without a key count in neither."),
      metric("Other modes", modes(f.key_durations_s), "Total time spent in modes other than major and minor, such as dorian, phrygian or mixolydian (min:s)."),
    ], distributions: [
      metric("Key durations", distribution(f.key_durations_s, "duration", sheetSage2KeyLabel), "Total time spent in each key and mode (min:s)."),
    ] },
    { title: "Structure", rows: [
      metric("Sections", value(f.section_count), "Number of sections found in the track."),
      metric("Intro end", position(f.intro_end_s), "Where the first intro section ends (min:s)."),
      metric("First chorus", position(f.first_chorus_start_s), "Where the first chorus section begins (min:s)."),
      metric("Outro start", position(f.outro_start_s), "Where the first outro section begins (min:s)."),
    ], distributions: [
      metric("Section counts", distribution(f.section_counts, "count"), "Number of sections of each type."),
      metric("Section durations", distribution(f.section_durations_s, "duration"), "Total time spent in each type of section (min:s)."),
    ] },
    { title: "Melody", rows: [
      metric("Note events", value(melody("event_count")), "Number of melody notes found in the track."),
      metric("Pitch min / median / max", (["pitch_min", "pitch_median", "pitch_max"] as const).map(k => value(melody(k))).join(" / "), "Lowest, middle and highest melody note as MIDI numbers; 60 is middle C."),
      metric("Pitch range", value(melody("pitch_range"), " st"), "Distance from the lowest to the highest melody note, in semitones."),
      metric("Duration min / median / mean / max", (["duration_min", "duration_median", "duration_mean", "duration_max"] as const).map(k => value(melody(k))).join(" / ") + " s", "Shortest, middle, average and longest melody note, in seconds."),
      metric("Duration deviation", value(melody("duration_std"), " s"), "How much the note lengths vary across the track (standard deviation)."),
      metric("Note density", value(melody("density_per_second"), " / s"), "Melody notes per second: how busy the melody is."),
      metric("Coverage", fraction(melody("coverage_fraction")), "Share of the track during which a melody note sounds."),
      metric("Interval pairs", value(melody("interval_pair_count")), "Number of steps from one note to the next within the same part, vocal or instrumental; overlapping notes are left out."),
      metric("Mean absolute interval", value(melody("interval_abs_mean"), " st"), "Average size of those steps, up or down, in semitones."),
    ], distributions: [metric("Interval histogram", distribution(f[`melody_${source}_interval_histogram`], "interval"), "How often each step size occurs, in semitones: + up, - down, 0 a repeated note.")] },
  ];
}

function Rows({ rows }: { rows: Metric[] }) {
  return <dl className="metadata-grid sonara-feature-grid">
    {rows.map(row => <Fragment key={row.label}>
      <dt title={row.label}>{row.label}</dt>
      <dd>
        <span className="sonara-feature-value" title={Array.isArray(row.value) ? row.value.join(" / ") : row.value}>
          {Array.isArray(row.value) ? row.value.join(" / ") : row.value}
        </span>
        <span className="sonara-feature-description sonara-feature-description-separated sonara-feature-description-aligned" title={row.description}> # {row.description}</span>
      </dd>
    </Fragment>)}
  </dl>;
}

export function SheetSage2Features({ features }: { features: Features | null }) {
  const [source, setSource] = useState<SheetSage2MelodySource>("all");
  if (!features) return <span className="metadata-empty-state">SheetSage2 features have not been calculated yet</span>;
  return <div className="sonara-feature-groups sheetsage-feature-groups">
    {groups(features, source).map(group => <section className="feature-group sonara-feature-group" key={group.title}>
      <span className="sonara-feature-group-title">{group.title}</span>
      {group.title === "Melody" && <div className="feature-badges" role="group" aria-label="Melody source">
        {(["all", "vocal", "instrumental"] as const).map(item => <button type="button" className="feature-badge" aria-pressed={source === item} onClick={() => setSource(item)} key={item}>{item === "all" ? "All" : item === "vocal" ? "Vocal" : "Instrumental"}</button>)}
      </div>}
      <Rows rows={[...group.rows, ...group.distributions]} />
    </section>)}
  </div>;
}
