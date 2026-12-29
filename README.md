# Tone Legion AudioToolkit

**v0.5.0 — HTML-first public development preview**

A free-to-use audio engineering workbench by Tone Legion Labs, built independently of Tone Legion's commercial plugin code.

## Try the browser workbench

Open `index.html` in a modern desktop browser, either as a local file or a static website. No backend, installation, npm dependencies or telemetry are required. Audio processing and file export happen on the device. Use the top navigation to switch tools. Analysis is local; reports can contain selected filenames or relative paths. Review them before sharing.

| Module | Current scope |
| --- | --- |
| Signal & spectrum | Standard mono/stereo RIFF WAV; waveform, peak/RMS, rails, DC, stereo correlation, mono fold-down, FFT and CSV; recording/DI heuristic diagnostics |
| Loudness | 48 kHz K-weighted integrated loudness with 400 ms absolute/relative gating; maximum momentary and short-term loudness; separately estimated 4x intersample peak |
| IR Lab | Peak/delay inspection, threshold trim, optional normalization, prepared PCM24 WAV and FFT magnitude CSV |
| Batch converter | WAV input to WAV PCM16/24/float32 or AIFF PCM16/24; channel conversion, optional peak normalization, ZIP and JSON report |
| MIDI Forge | Seeded GM drum patterns, 4/4, 5/4, 7/8, 6/8, quarter-note tempo, timing/velocity variation, standard MIDI download |
| Session Doctor | Read-only directory inventory; optional expected-relative-path manifest, missing/case-mismatched paths, repeated basenames and empty files |
| Restoration Studio | Stereo center reduction/isolation, exact mid-side split, reference-based spectral noise reduction, audio audition and WAV/ZIP export |
| PluginBench / Browser DSP | Synthetic gain, biquad and FFT timing; JSON export; optional native benchmark report import (not a native plugin host) |

## Free static hosting with GitHub Pages

The root `index.html` is the complete application; `.nojekyll` allows it to be served as static files without Jekyll. The repository is ready for branch-based Pages hosting.

1. Open this repository's **Settings → Pages**.
2. Set source to **Deploy from a branch**, choose `main` and `/ (root)`, then save.
3. Once GitHub confirms deployment, open the project site at https://sean0destroy.github.io/Audio-ToolKit/.

The URL is the expected Pages address, not confirmation that hosting has been enabled. No third-party CDN, API, analytics, account or backend is required by the app. The hosting provider still receives ordinary web requests for the page itself; selected audio, session inventories and reports stay local.

## Restoration Studio

All DSP restoration happens locally, without external dependencies. Stereo center suppression can reduce centered vocals but also reduces any centered instrument. Mid and side exports sum to the original stereo signal (up to floating-point rounding). Noise reduction is stationary spectral subtraction using a noise-only region supplied by the user; it is not AI dialogue isolation. It exports both the cleaned signal and the removed residual. Input limit: 15 million channel samples, output float32 WAV at the original rate. Original files are never modified. Avoid clipping on playback; check the output in your DAW.

Additional repair previews: 50/60 Hz harmonic notch de-hum, isolated-click interpolation, two-pass de-crackle, bounded short-plateau de-clip, dynamic high-band de-ess, dialogue high-pass/presence/peak compression, quiet-tail expansion, and a sampled spectrogram with time/frequency attenuation. These are heuristic DSP tools, not exact recovery, source isolation, or blind dereverberation. Original and residual can be auditioned separately. The repair/FFT worker is created from the embedded app code when supported, with cancellation; fallback is synchronous only if worker creation fails. Long jobs remain constrained by browser memory and the 15 million channel-sample limit. Individual exports are available even when the 64 MiB ZIP limit is exceeded.

## Experimental AI stem separation

Open `stem-separator.html` via the Restoration Studio tab. This is a separate static HTML page; the normal workbench remains dependency-free and has no network requests. For AI inference, explicitly allow the pinned ONNX Runtime Web 1.18.0 runtime download from jsDelivr and select automatic verified download or a local all-stem model from [StemSplit/demucs-onnx's browser guide](https://stemsplit.github.io/demucs-onnx/browser/). Four-stem HTDemucs (~166 MB) predicts drums, bass, other, vocals; six-stem HTDemucs (~136 MB) adds guitar and piano. Do not use the specialist FT model files. Third-party model and runtime licenses apply; neither is bundled. The two accepted files are checked against the published SHA-256 digests in model-registry.js before inference; integrity checks do not guarantee model safety. Optional Cache Storage saves only verified model bytes; clear it or release the persistent worker/model from the UI.

Input is up to 10 minutes / 256 MiB, standard or full-width extensible PCM/float WAV, mono/stereo, 8–192 kHz. The worker resamples source windows on demand, writes finalized overlapping segments into per-stem WAV parts, and avoids full-song floating-point stem accumulation. Export 16-bit/24-bit PCM or float32 WAV at 44.1 kHz, with selectable stems and combined output budgets of 96–512 MiB; model and browser memory are additional. A 5-minute four-stem-plus-instrumental 24-bit export is about 379 MiB. Individual full-length WAVs bypass the 64 MiB ZIP cap. Audio is read locally, converted to stereo 44.1 kHz with bounded windowed-sinc interpolation, and passed to the model in 7.8-second segments with 25% overlap. Immediate cancellation terminates the dedicated worker. WASM CPU is the default; WebGPU with WASM fallback is experimental and unverified. Multithreaded WASM is enabled only in cross-origin-isolated environments (ordinary Pages may use one thread). No original audio or local model file is uploaded by the application; automatic mode makes model GET requests to the publisher. The external runtime is third-party code, and the page requires network access for its first load. There is no inference server or paid API. Desktop with sufficient RAM recommended. Native file launch and browser compatibility vary; use the hosted static page if possible.

The model adapter has deterministic tests using mock inference, not a real neural model. Model load, execution, browser memory, music separation quality and third-party license review are not yet independently verified. Music vocals are not equivalent to arbitrary spoken dialogue isolation, and separated estimates can leak or have artifacts.

## Measurement boundaries

- WAV input: standard little-endian RIFF/WAVE PCM 8/16/24/32-bit or IEEE float32, 1–2 channels, maximum 128 MiB. Full-width PCM/float WAVE_FORMAT_EXTENSIBLE accepted; no packed valid-bit extensible, RF64, compressed input or surround.
- Signal spectrum: up to 8192-point Hann FFT, up to 16 sampled windows, DC removed. Stereo view averages channel power; the peak bin is not pitch detection. Quiet-section RMS is not calibrated noise floor or SNR.
- Loudness preview: 48 kHz only, mono or stereo, K weighting and two-stage gating using the method described in [ITU-R BS.1770-4](https://www.itu.int/rec/R-REC-BS.1770-4-201510-I/en). 400 ms complete blocks at 100 ms intervals; max short-term requires 3 s. Silence/below-gate values are null. This has NOT been verified against ITU/EBU reference files.
- Interpolated peak: 4x, 24-tap-per-phase Hann-windowed sinc, zero-padded edges, at most 4 million channel samples. It is an estimate, not a certified dBTP measurement; do not rely on it for delivery compliance.
- IR Lab: up to 131,072 frames, original rate, leading trim opt-in; threshold trimming can remove quiet tails. FFT response is before output PCM quantization.
- Batch: up to 32 input WAV files and 128 MiB total input; ZIP <=64 MiB. Sample rate unchanged. No resampling, dither, metadata preservation, FLAC/MP3 or AIFF input. Integer samples outside [-1,1] saturate; float output can retain overs. Files are newly exported, not modified.
- MIDI: fixed rhythm templates and seeded humanization; note mappings may need adjustment for your drum instrument.
- Session Doctor: paths compared relative to one selected root; slash and Unicode NFC normalization; duplicate basenames are not content duplicates. No DAW project parsing, audio content hashing, relinking or deletion. Browser folder selection required; max 20,000 files.
- Browser processing is synchronous within the analysis step; large files may block the UI. Real-browser and cross-platform verification remain pending.

## Browser DSP benchmark

Choose gain, a stateful biquad low-pass filter, or an FFT. The browser times repeated synthetic block processing after warm-up using `performance.now()`, excludes the output checksum from timed work, and compares wall-clock durations with a nominal sample-block budget. These results depend on timer granularity, JIT compilation and current device load; they do not represent real-time callback timing, DAW CPU, plugin-only CPU or plugin latency. Export JSON or import an optional native PluginBench report (read-only JSON). Imported measurements are not independently verified and should not be directly compared with browser timings.

## Native PluginBench (optional)

Optional for real VST3/AU measurements only; all eight browser modules run without it. Use a supported Python environment, install dependencies in a virtual environment, and load only trusted plugins. Pedalboard is an external host, not included in this project; check its license and compatibility.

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
