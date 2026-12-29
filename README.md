# Tone Legion AudioToolkit

**v0.3.0 — public development preview**

A free-to-use audio engineering workbench by Tone Legion Labs, built independently of Tone Legion's commercial plugin code.

## Try the browser workbench

Download `index.html` and open it in a modern desktop browser. No server, install, network requests, npm dependencies or telemetry are required. Use the top navigation to switch tools. Analysis is local; reports can contain selected filenames or relative paths. Review them before sharing.

| Module | Current scope |
| --- | --- |
| Signal & spectrum | Standard mono/stereo RIFF WAV; waveform, peak/RMS, rails, DC, stereo correlation, mono fold-down, FFT and CSV; recording/DI heuristic diagnostics |
| Loudness | 48 kHz K-weighted integrated loudness with 400 ms absolute/relative gating; maximum momentary and short-term loudness; separately estimated 4x intersample peak |
| IR Lab | Peak/delay inspection, threshold trim, optional normalization, prepared PCM24 WAV and FFT magnitude CSV |
| Batch converter | WAV input to WAV PCM16/24/float32 or AIFF PCM16/24; channel conversion, optional peak normalization, ZIP and JSON report |
| MIDI Forge | Seeded GM drum patterns, 4/4, 5/4, 7/8, 6/8, quarter-note tempo, timing/velocity variation, standard MIDI download |
| Session Doctor | Read-only directory inventory; optional expected-relative-path manifest, missing/case-mismatched paths, repeated basenames and empty files |
| PluginBench | Separate native Python audio-effect benchmark (see below); not a browser plugin host |

## Measurement boundaries

- WAV input: standard little-endian RIFF/WAVE PCM 8/16/24/32-bit or IEEE float32, 1–2 channels, maximum 128 MiB. No extensible WAV, RF64, compressed input or surround.
- Signal spectrum: up to 8192-point Hann FFT, up to 16 sampled windows, DC removed. Stereo view averages channel power; the peak bin is not pitch detection. Quiet-section RMS is not calibrated noise floor or SNR.
- Loudness preview: 48 kHz only, mono or stereo, K weighting and two-stage gating using the method described in [ITU-R BS.1770-4](https://www.itu.int/rec/R-REC-BS.1770-4-201510-I/en). 400 ms complete blocks at 100 ms intervals; max short-term requires 3 s. Silence/below-gate values are null. This has NOT been verified against ITU/EBU reference files.
- Interpolated peak: 4x, 24-tap-per-phase Hann-windowed sinc, zero-padded edges, at most 4 million channel samples. It is an estimate, not a certified dBTP measurement; do not rely on it for delivery compliance.
- IR Lab: up to 131,072 frames, original rate, leading trim opt-in; threshold trimming can remove quiet tails. FFT response is before output PCM quantization.
- Batch: up to 32 input WAV files and 128 MiB total input; ZIP <=64 MiB. Sample rate unchanged. No resampling, dither, metadata preservation, FLAC/MP3 or AIFF input. Integer samples outside [-1,1] saturate; float output can retain overs. Files are newly exported, not modified.
- MIDI: fixed rhythm templates and seeded humanization; note mappings may need adjustment for your drum instrument.
- Session Doctor: paths compared relative to one selected root; slash and Unicode NFC normalization; duplicate basenames are not content duplicates. No DAW project parsing, audio content hashing, relinking or deletion. Browser folder selection required; max 20,000 files.
- Browser processing is synchronous within the analysis step; large files may block the UI. Real-browser and cross-platform verification remain pending.

## Native PluginBench

Optional, separate from the dependency-free browser app. Use a supported Python environment, install dependencies in a virtual environment, and load only trusted plugins. Pedalboard is an external host, not included in this project; check its license and compatibility.

```sh
python -m venv .venv
# Activate the environment for your OS.
python -m pip install numpy pedalboard
python native/pluginbench.py --help
python native/pluginbench.py "/path/to/Effect.vst3" --rate 48000 --block 128 --calls 500
```

PluginBench measures wall-clock host-inclusive effect process calls against the block-duration budget, not DAW CPU, plugin-only CPU or latency. No tail flush. Output frame differences may reflect plugin buffering. Synthetic input; no private audio or network access in the benchmark code. VST3 and AU support depend on the host/OS. Actual native-plugin runs remain untested.

Host API: [Pedalboard documentation](https://spotify.github.io/pedalboard/reference/pedalboard.html).

## Develop and test

Node.js 20+ is required for browser development only.

```sh
node build.cjs
node --test tests/*.test.cjs
python -m unittest discover -s native -p "test_*.py"
```

`build.cjs` embeds the analyzer, utility engines and browser workbench into a single HTML file. Tests use synthetic data or mock effects. No commercial plugin code is used.

## Status and licensing

Early development preview, not a certified/commercial-grade measurement or mastering product. A source-code license for redistribution or derivative works has not yet been selected; public visibility is not an open-source license. Free for personal use.

Please report reproducible issues with synthetic or non-confidential examples. Do not upload private recordings, proprietary code, session inventories or credentials.
