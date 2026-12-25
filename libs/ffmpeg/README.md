# FFmpeg 9.1 — Windows x64 audio shared build

Built from the signed FFmpeg 9.1 source release for DJ Track Similarity.
`bin/` contains exactly seven DLLs. There are no executable programs, video
encoders/decoders, capture devices, or network protocols. Containers such as
MP4 and Matroska remain available for their audio streams.

Audio includes MP3, AAC, FLAC, ALAC, WAV/PCM, AIFF, Opus, Vorbis, WavPack,
TTA, WMA/APE decoding and other native audio decoders. LAME, Opus, Vorbis,
Ogg and SoXR are statically linked into the FFmpeg DLLs. `loudnorm`, `ebur128`,
`aresample` with SoXR and the native audio filter set are included.

`swscale-10.dll` and the device-free `avdevice-63.dll` retain the API/ABI needed
by PyAV and TorchCodec. Their presence does not enable video codecs or devices.

## Python integration

`../wheels/av-19.1.0-1audio-cp312-abi3-win_amd64.whl` is a custom PyAV 19.1.0
wheel (CPython 3.12+ limited API, x64) built against these DLLs. Unlike the stock
PyAV wheel, it does not bundle or rename FFmpeg DLLs and has no console entry
point. Keep the DLL directory registered with `os.add_dll_directory()` before
importing PyAV or TorchCodec; `configure_shared_ffmpeg_runtime()` does this.
Discovery checks `libs/ffmpeg/bin/` first, then the DLL directory in the optional
`DJTS_FFMPEG` environment variable, then PATH, skipping missing or invalid
candidates. TorchCodec uses these DLLs without rebuilding.

## Build provenance

`build-info.json` lists versions, toolchain, original URLs and SHA-256 hashes.
The DLLs carry their configure line (`avutil_configuration()`); the 9.1 build
starts from the 8.1.x line, drops the `sonic` decoder FFmpeg 9 removed and adds
`pcm_dvda`, `adpcm_ima_citrix` and `adpcm_rhetorex`. FFmpeg source is
unmodified. The static audio dependencies and FFmpeg are built in an MSYS2
MINGW64 shell; FFmpeg's own build produces the headers and both GNU `.dll.a`
and MSVC `.lib` import libraries (the latter in `bin/`).

PyAV is built from its sdist with MSVC and the project interpreter:
`[project.scripts]` is dropped from its `pyproject.toml`, `LIB` points at the
SDK `bin/` directory, and `python setup.py bdist_wheel --build-number=1audio
--ffmpeg-dir=<sdk>` runs with the setuptools and Cython versions recorded in
`build-info.json`.

License texts are in `licenses/`. `SHA256SUMS.txt` covers every file of this
directory except itself, plus the PyAV wheel. This is a custom local build, not
an official upstream binary.
