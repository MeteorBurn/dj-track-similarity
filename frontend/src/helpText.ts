export const helpText = {
  databasePath: "The project’s SQLite database. Format: path to a .sqlite file. Choose an existing database or name a new .sqlite file to create.",
  musicRoot: "The music folder. Format: a Windows or POSIX path, for example D:/Music. Type: string. The folder must exist.",
  analyzeLimit: "How many tracks to analyze in each selected stage. Type: integer 0-100000. 0 = all tracks.",
  scanWorkers: "Parallel metadata reading during a scan. Type: integer 1-8. For a library on M: the default is 8.",
  refreshTags: "Reread file tags and technical fields with Mutagen for tracks already found. Paths, Sonara, MAEST, MERT-v2 and CLAP are not touched.",
  clearDatabase: "Delete all records from SQLite: tracks, embeddings and analyses. The current set in the interface is cleared. Audio files on disk are not touched.",
  sonaraAnalyze: "SONARA runs separately from the ML models and passes paths to the native Rust analysis of musical features.",
  maestAnalyze: "MAEST detects genre labels. Use it to navigate by genre and check the character of the library. Model windows are limited by Inference batch size.",
  writeMaestGenres: "Overwrite the standard Genre/TCON/©gen in the audio files with MAEST genres. Players such as AIMP will see these genres.",
  muqAnalyze: "MuQ builds fp32 audio embeddings from a 24 kHz signal for seed search and compatible classifier feature sets. The backend does the decoding and resampling.",
  clapAnalyze: "CLAP builds music-focused audio embeddings. Text-to-audio search uses the text query separately from the stored audio-to-audio CLAP evidence for compatible classifier feature sets.",
  audioDedupPathFilter: "Part of a path: “Apply filter” or Enter narrows the list; “Mark folder” marks the matches on the page.",
  audioDedupSpectralClean: "“Up to … kHz” is the upper edge of the spectrum in the checked excerpts. The detector found no suspicious band limit. This does not confirm the original bitrate or rule out re-encoding.",
  audioDedupSpectralRecompressed: "The band is narrower than expected for the declared bitrate. This suggests possible re-encoding; mastering can cause a similar roll-off. The bitrate class is an approximate comparison of the spectrum’s shape.",
  audioDedupSpectralTranscoded: "This lossless audio has a sharp drop that looks like a lossy encoder’s limit. It is a suspected transcode, not proof: filtering during mastering can give the same spectrum. The bitrate class is approximate.",
  audioDedupSpectralWall: "The spectrum ends in a wall where an MP3 encoder at this bitrate puts one. This is not the file’s bitrate and not proof of a transcode: a mastering filter leaves the same wall, so the copy is not flagged.",
  audioDedupSpectralUpsampled: "The saved report assumed upsampling because high-frequency energy is missing. Filtering can also leave such a spectrum: it does not establish the original sample rate or the file’s history.",
  audioDedupConfidence: "How well the fingerprints match: high from 0.95, medium from 0.70.",
  audioDedupFingerprintFloor: "A custom match threshold is available only at the “manual” level.",
  audioDedupMarkCandidates: "Mark the extra copies in every group on the page.",
  librarySearch: "Library filter. Format: text. Searches artist, title, album, path and MAEST genres.",
  sonaraMixerTimbre: "Timbre: the character and texture of the sound. The higher the weight, the more the results lean toward a similar sound: warm/cold, soft/harsh, smooth/rough.",
  sonaraMixerRhythm: "Rhythm: how the drums and groove feel. The higher the weight, the more the results look for a similar pulse, percussion pattern and movement.",
  sonaraMixerDynamics: "Dynamics: the sense of power and development within the track. The higher the weight, the closer the energy, pressure and swings from calm parts to peaks.",
  sonaraMixerHarmonic: "Harmonic: the musical feel of chords and tension. The higher the weight, the closer the harmony, chord changes and amount of tension.",
  sonaraMixerTempo: "Tempo: tempo and ease of mixing. The higher the weight, the closer the BPM; half- and double-tempo variants count too.",
  sonaraModifierEnergy: "Energy: how active the track feels. − calmer, less drive; + more energetic, pushier.",
  sonaraModifierValence: "Valence: emotional tone. − darker, more serious, more melancholic; + lighter, happier, uplifting.",
  sonaraModifierAcousticness: "Acoustic: the feel of live, organic instruments against synthetic electronic sound. − more electronic and synthetic; + more organic and live.",
  sonaraModifierBrightness: "Bright: how much top end the sound has. − warmer, darker, softer; + crisper, sharper, more bright hi-hats and high frequencies.",
  sonaraModifierRhythmDensity: "Density: how densely the track is filled with hits and small rhythmic details. − more spacious, more minimal; + more percussion, clicks and movement. This is not BPM: two tracks at the same tempo can differ in density.",
  sonaraModifierDynamicRange: "Range: how noticeable the swings within the track are. − even, constant pressure; + more contrast between quiet moments, build-ups and breakdowns. This is not overall loudness.",
  sonaraModifierLoudness: "LUFS: mastering loudness. − mastered quieter; + mastered louder and denser. Not the same as Energy and often less useful: with loudness normalization the difference can be barely noticeable.",
  textPrompt: "The bank of the chosen labels for the current model. One line is one prompt in English; their embeddings are averaged. The field can be viewed and copied. Each axis allows at most one label.",
  limit: "Maximum number of search results. Type: integer 1-1000.",
  playlistName: "Name of the current set. Format: text. Used as the export file name.",
  outputDir: "The export folder. Format: a Windows or POSIX path, for example D:/Exports. If the folder does not exist, it is created.",
} as const;

/** Short mode names: for the picker, and to say which mode produced a report. */
export const audioDedupModeLabel = {
  fingerprint_scan: "Fingerprints",
  fingerprint_lsh: "Fingerprints + LSH"
} as const;

/**
 * What each duplicate search mode does, written for the screen rather than a
 * tooltip: this is the one decision taken before a run over the whole library,
 * and the two modes differ in what they can find, not only in speed.
 */
export const audioDedupModeDescription = {
  fingerprint_scan:
    "Compares the audio fingerprints of tracks with similar duration, regardless of names and tags. A more thorough but slower search; it may miss trimmed or extended copies.",
  fingerprint_lsh:
    "Quickly picks out similar audio fingerprints, then compares them. It can find copies of different duration but may miss some duplicates that the regular search finds."
} as const;

/**
 * What the spectral pass adds, stated where the toggle is rather than in a
 * tooltip: it changes both how long the run takes and who survives a group.
 */
export const audioDedupFakeBitrateDescription =
  "Compares the frequency band of excerpts from the duplicates found and looks for signs of possible re-encoding. It helps choose the copy to keep, but does not establish the encoding history and makes the check take longer.";
