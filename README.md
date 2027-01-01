# Tone Legion AudioToolkit

[![Launch AudioToolkit](https://img.shields.io/badge/Launch-AudioToolkit-168a87?style=for-the-badge)](https://sean0destroy.github.io/Audio-ToolKit/)

**Live website: [https://sean0destroy.github.io/Audio-ToolKit/](https://sean0destroy.github.io/Audio-ToolKit/)**

**v0.9.0 — HTML-first public development preview**

A free-to-use audio engineering workbench by Tone Legion Labs, built independently of Tone Legion's commercial plugin code.

## Launch AudioToolkit

**[Launch AudioToolkit](https://sean0destroy.github.io/Audio-ToolKit/)** and pick what you want to do. No download or installation is required for the hosted core tools.

If the homepage looks old or does not open, try a private window or a hard refresh.

| Workspace | Open |
| --- | --- |
| Quick tasks and advanced tool directory | [Website](https://sean0destroy.github.io/Audio-ToolKit/) |
| Waveform editor | [Open editor](https://sean0destroy.github.io/Audio-ToolKit/editor.html) |
| Universal Format & AI Quality Lab | [Open Format Lab](https://sean0destroy.github.io/Audio-ToolKit/media-lab.html) |
| Spectral workstation and live stem mixer | [Open Workstation](https://sean0destroy.github.io/Audio-ToolKit/workstation.html) |
| Advanced repair chains, batch and speech | [Open Restoration](https://sean0destroy.github.io/Audio-ToolKit/restoration-studio.html) |
| Four/six-stem AI separator | [Open Stem Separator](https://sean0destroy.github.io/Audio-ToolKit/stem-separator.html) |

All current development files live on `main`. Optional AI and codec features are experimental; no paid service is required.

## Quick tasks

Each card on the homepage works the same way: choose a file, pick an option, watch the progress, listen, download. Your original is never changed, and your audio is never uploaded.

| Task | What it does | Download needed |
| --- | --- | --- |
| Remove vocals | Instrumental, vocals, or both (HTDemucs FT vocal model) | ~166 MB model, after consent |
| Separate instruments | Vocals, drums, bass and the rest; six parts adds guitar and piano (HTDemucs) | ~166 or ~136 MB model, after consent |
| Clean up audio | Steady hiss, hum or fan noise; or a spoken recording (DeepFilterNet3) | None for steady noise; ~11 MB for speech |
| Improve levels | Sets the loudest peak to -1, -3 or -6 dBFS. Not a loudness (LUFS) master | None |
| Convert audio | WAV, FLAC, MP3, M4A, AIFF or OGG | ~10 MB FFmpeg, after consent |
| Repair audio | Mains hum, clicks, crackle or clipped peaks, on short clips | None |

Limits: recordings up to 10 minutes. WAV files of any size are read in pieces for the noise, speech, vocal, separation and level tasks; other formats are limited to 128 MiB. Convert takes files up to 128 MiB; in stereo, MP3, M4A and OGG fit about 6 minutes, and 24-bit WAV, AIFF and FLAC about 8. Repair takes about 2 minutes 50 seconds of stereo. Six-part separation takes up to 8 minutes 20 seconds. AI tasks need HTTPS, a lot of memory and are best on a computer.

## How the cleanup engines work

**Clean up audio → More options** keeps the earlier panel, with the noise strength setting and the no-download stereo centre reduction and extraction.

The default background-noise tool uses stationary spectral noise subtraction. It needs a moment with only the noise: it looks for a steady half second well below the loud parts, and changes nothing if there is none (you can also enter the time range yourself). It is not source isolation. Choose the DeepFilterNet3 option for speech noise suppression (48 kHz; stereo stays stereo). For music, the optional verified HTDemucs FT vocal model can estimate an instrumental, vocals or both; no-download stereo center reduction/extraction is also available, but is not true vocal separation. AI downloads require explicit consent, HTTPS, enough RAM and a supported browser; vocal removal has run in headless Chromium on a synthetic mix only. Quick AI music uses 24-bit 44.1 kHz stereo and a 384 MiB combined output budget. Homepage quick repair uses rolling FFT overlap-add or direct stereo matrix processing, with block-written float32 WAVs up to 10 minutes, 256 MiB input and 256 MiB combined output. The removed-residual track is included when both files fit the budget; otherwise only cleaned audio is exported and the UI explains why. This is separate from the shorter advanced repair engine. RIFF/WAVE input stays at its source rate; other browser-supported audio is decoded locally (48 kHz DSP, 44.1 kHz music AI, 48 kHz speech AI), with a 128 MiB non-WAV input ceiling, 10 minute duration ceiling and 256 MiB working WAV ceiling (a larger PCM or float WAV is converted block by block to that method's sample rate as it loads). Multi-channel input still needs explicit downmixing in Format Lab. Decoding can require substantially more RAM than compressed file size. No automatic truncation. If the browser cannot decode a file (for example AIFF, CAF or Apple Lossless in Chromium), the homepage offers the Format Lab converter, a one-time FFmpeg download after consent. Selecting a file does not send it to a server. Some embedded browsers may restrict file selection; open the site in a normal browser if needed. Originals are unchanged. Open **Advanced tools** for all existing modules and settings.

## Try the browser workbench

Open `index.html` in a modern desktop browser, either as a local file or a static website. No backend, installation, npm dependencies or telemetry are required. Audio processing and file export happen on the device. Use the searchable, category-filtered tool directory to switch tools. AI stems, advanced restoration and the Audio Workstation open dedicated pages. AI stem separation includes source audition and a sampled waveform for WAV files up to 16 MiB; existing model limits and output format still apply. Analysis is local; reports can contain selected filenames or relative paths. Review them before sharing.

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

The root `index.html` is the standalone core workbench and navigation hub; dedicated pages and workers are included in the repository. `.nojekyll` allows it to be served as static files without Jekyll. The repository is ready for branch-based Pages hosting.

1. Open this repository's **Settings → Pages**.
2. Set source to **Deploy from a branch**, choose `main` and `/ (root)`, then save.
3. Once GitHub confirms deployment, open the project site at https://sean0destroy.github.io/Audio-ToolKit/.

The project is hosted on GitHub Pages; the simplified homepage deployment succeeded on December 29, 2026. Check [Pages deployments](https://github.com/Sean0Destroy/Audio-ToolKit/actions) for the latest status. The steps above are for restoring or configuring hosting if necessary. The original DSP tools require no third-party CDN, API, analytics, account or backend. Optional neural speech/stem and codec tools load third-party runtimes only after explicit consent. The hosting provider still receives ordinary web requests for the page itself; selected audio, session inventories and reports stay local.

## Waveform Editor (v0.9)

Open `editor.html` for sample-aligned trim, cut with optional adjacent-sample crossfade, fades, gain, silence and reverse. Drag on the waveform or enter seconds to select a region, prepare loopable selection audio, compare separate original/edited players, undo/redo, and export full or selected WAV audio. Split a recording by exporting separate selected ranges. Recipes are JSON with SHA-256 source verification; select the exact original when reopening. Operations are applied in order to the evolving sample timeline. Up to 24 edits, mono/stereo WAV, 8–192 kHz, 8 million channel samples, 128 MiB input byte ceiling; memory limits may be lower. Exports support PCM16/24 or float32, optional seeded TPDF integer dither, and 64-tap/256-phase windowed-sinc resampling. Eleven deterministic engine checks passed previously. Editing operations ran in headless Chromium; audible playback and measurement conformance remain unverified. No original file is modified.

## Universal Format & AI Quality Lab (v0.8)

Open `media-lab.html` to inspect, convert and extract audio using an optional pinned FFmpeg WebAssembly core. Fifteen output profiles: WAV PCM16/24/float32, AIFF PCM16/24, FLAC, MP3, AAC M4A/ADTS, ALAC M4A, Ogg Vorbis, Opus, WMA, CAF and AU. Input targets include these formats, BWF/RF64 and audio in MP4/MOV/MKV/WebM. Decoder availability depends on the actual runtime. No promise of every codec, DRM or raw/headerless input. Choose explicit mono/stereo downmix for surround. Up to eight files, 128 MiB per input/output, 256 MiB combined, up to 600 seconds per conversion subject to limits. Original metadata is stripped. Use the conversion bridge to make working WAVs for existing tools; automatic conversion inside every module is not yet implemented.

Native FFmpeg previously passed all 15 synthetic round trips, and the pinned browser core passed all 15 in headless Chromium on December 29, 2026 (synthetic audio, one browser). Run the on-device codec self-test before relying on a format. The lab also computes clean-reference SI-SDR/SNR, gain projection and baseline improvement; it is not a perceptual or commercial quality certification. See [validation procedure](docs/VALIDATION_V08.md).

## Restoration Studio

All DSP restoration happens locally, without external dependencies. Stereo center suppression can reduce centered vocals but also reduces any centered instrument. Mid and side exports sum to the original stereo signal (up to floating-point rounding). Noise reduction is stationary spectral subtraction using a noise-only region supplied by the user; it is not AI dialogue isolation. It exports both the cleaned signal and the removed residual. Input limit: 15 million channel samples, output float32 WAV at the original rate. Original files are never modified. Avoid clipping on playback; check the output in your DAW.

Additional repair previews: 50/60 Hz harmonic notch de-hum, click repair (runs up to about 0.7 ms, or 0.3 ms above 96 kHz) and de-crackle by linear prediction, bounded short-plateau de-clip, dynamic high-band de-ess, dialogue high-pass/presence/peak compression, quiet-tail expansion, and a sampled spectrogram with time/frequency attenuation. These are heuristic DSP tools, not exact recovery, source isolation, or blind dereverberation. Original and residual can be auditioned separately. The repair/FFT worker is created from the embedded app code when supported, with cancellation; fallback is synchronous only if worker creation fails. Long jobs remain constrained by browser memory and the 15 million channel-sample limit. Individual exports are available even when the 64 MiB ZIP limit is exceeded.

## Audio Workstation (v0.7)

Open workstation.html from the root page. Includes zoomed waveform and sampled FFT spectrogram with linear/log axis, eight non-destructive time-frequency attenuation edits, bounded undo/redo, and JSON project recipes tied to the SHA-256 of the original WAV. Reopen by selecting the exact original source. No audio is stored in recipes.

Synchronized Web Audio stem monitor: aligned WAVs, up to 120 seconds / 96 MiB decoded and input budgets, eight tracks, shared-clock playback, gain, balance/pan, mute/solo and loop. Offline PCM24 mix export is separate and uses peak protection. Browser format import decodes MP3/FLAC and other supported codecs to 48 kHz float WAV; availability varies and no compressed encoding is provided. Decoder memory may exceed the compressed input budget.

AI validation tab checks actual exported model outputs for expected dimensions, finite samples and mixture reconstruction residual (not separation quality). Perceptual tests remain unverified. For stem checks, use a 44.1 kHz source reference and all isolated stems, not the instrumental sum.

Optional service worker caches only core static app assets after explicit activation on the workstation page. No recordings or third-party model downloads are cached by this service worker. Installability depends on browser; SVG icon provided. Ordinary GitHub Pages still needs deployment enabled. Dedicated guitar/bass specialist models and true AI dereverberation remain research gates.

## Advanced Restoration Workbench

Open `restoration-studio.html` from Restoration Studio or AI Stem Separator.

- Repair Chain: 1–8 ordered stages with editable parameters, reorder/remove controls, example presets and JSON import/export. Each output preserves source rate, frame count and channel count. Float32 WAV outputs. Stage reports record settings and edits. No destructive writes.
- Auto Scan: flags near-full-scale plateaus, isolated-spike candidates, prominent 50/60 Hz tones and DC. Suggestions are conservative heuristics and never applied automatically; loud instruments and transients can trigger them.
- Batch Restoration: 1–16 WAV files, 128 MiB combined input and output, 15 million channel samples per source. Applies the configured chain verbatim after confirmation; file-specific failures are reported. Individual WAVs or ZIP up to 64 MiB.
- Stem Mixer: 1–8 aligned mono/stereo WAVs with identical frames/rates, gain, mute, solo and pan/balance, peak-ceiling scaling and optional normalization. Up to ten minutes per file, 384 MiB combined input and 128 MiB output. Rendered stereo 16/24-bit or float32 WAV. No real-time playback mixing or true-peak guarantee.
- AI Speech Cleanup: [DeepFilterNet3](https://github.com/Rikorose/DeepFilterNet) noise suppression, 48 kHz float WAV, mono or stereo (each channel processed separately), input 8–96 kHz up to ten minutes/256 MiB. The libDF WebAssembly engine and official model come from [@workadventure/noise-suppression 0.2.0](https://github.com/workadventure/noise-suppression) on jsDelivr (~11 MB); both are checked against SHA-256 digests in model-registry.js, and none of that package's JavaScript runs. On synthetic speech with white, pink and hum noise it raised SI-SDR when the noise was clearly audible (16 dB SNR or worse); on lightly noisy audio it can lower it. Real recordings are not yet measured. It is made for speech and may remove music. It is not speaker extraction or dereverberation. No recording is uploaded. All advanced jobs run in cancellable dedicated workers.

Research gates: dedicated music guitar specialist and AI dereverberation are not shipped. The existing six-stem HTDemucs configuration exposes guitar/piano estimates. Evaluate [LocalVQE](https://github.com/localai-org/LocalVQE) for speech dereverberation with independently checked license/model provenance, documented model contract and real-browser/audio reference tests. Do not infer certified separation, dereverberation or commercial-grade quality from mock adapter tests.

## Experimental AI stem separation

Open `stem-separator.html` via the Restoration Studio tab. This is a separate static HTML page; the normal workbench remains dependency-free and has no network requests. For AI inference, explicitly allow the pinned ONNX Runtime Web 1.18.0 runtime download from jsDelivr and select automatic verified download or a local all-stem model from [StemSplit/demucs-onnx's browser guide](https://stemsplit.github.io/demucs-onnx/browser/). Four-stem HTDemucs (~166 MB) predicts drums, bass, other, vocals; six-stem HTDemucs (~136 MB) adds guitar and piano. The vocal specialist, [HTDemucs FT vocals](https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx) (~166 MB), is the default: only its vocals output is used, and the instrumental is the mix minus those vocals. No other specialist files are accepted. Third-party model and runtime licenses apply; neither is bundled. The three accepted files are checked against the published SHA-256 digests in model-registry.js before inference; integrity checks do not guarantee model safety. Optional Cache Storage saves only verified model bytes; clear it or release the persistent worker/model from the UI.

Input is up to 10 minutes (a WAV over 256 MiB is first converted to 44.1 kHz in pieces), standard or full-width extensible PCM/float WAV, mono/stereo, 8–192 kHz. The worker resamples source windows on demand, writes finalized overlapping segments into per-stem WAV parts, and avoids full-song floating-point stem accumulation. Export 16-bit/24-bit PCM or float32 WAV at 44.1 kHz, with selectable stems and combined output budgets of 96–512 MiB; model and browser memory are additional. A 5-minute four-stem-plus-instrumental 24-bit export is about 379 MiB. Individual full-length WAVs bypass the 64 MiB ZIP cap. Audio is read locally, converted to stereo 44.1 kHz with bounded windowed-sinc interpolation, and passed to the model in 7.8-second segments with 25% overlap (10% with Fastest). Immediate cancellation terminates the dedicated worker. Automatic is the default: WebGPU when a real adapter is found, otherwise WASM CPU, and any graphics failure restarts the job on the CPU. WebGPU speed and output quality have not been measured. Multithreaded WASM is enabled only in cross-origin-isolated environments (ordinary Pages may use one thread). No original audio or local model file is uploaded by the application; automatic mode makes model GET requests to the publisher. The external runtime is third-party code, and the page requires network access for its first load. There is no inference server or paid API. Desktop with sufficient RAM recommended. Native file launch and browser compatibility vary; use the hosted static page if possible.

The model adapter has deterministic tests using mock inference, not a real neural model. On December 29, 2026 the four-stem model loaded and separated a 20-second synthetic speech-over-band mix in headless Chromium (about 22 dB SI-SDR for vocals and instrumental). Expect roughly twice the recording length of processing on a recent desktop CPU. Six-stem, WebGPU, real music, other browsers and phones are not yet verified. Music vocals are not equivalent to arbitrary spoken dialogue isolation, and separated estimates can leak or have artifacts.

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

Early development preview, not a certified/commercial-grade measurement or mastering product. Copyright (C) 2026 Tone Legion. This project is free software under the [GNU General Public License v3.0 or later](LICENSE), with no warranty.

Third-party components are not bundled. Optional features download them after consent:

| Component | Used by | Licence |
| --- | --- | --- |
| [@ffmpeg/core 0.13.0](https://github.com/ffmpegwasm/ffmpeg.wasm) | Format Lab | GPL-2.0-or-later |
| [ONNX Runtime Web 1.18.0](https://github.com/microsoft/onnxruntime) | Stem separation, DPDFNet speech cleanup | MIT |
| [ONNX Runtime Web 1.30.0](https://github.com/microsoft/onnxruntime) | Best quality vocals | MIT |
| [Mel-Band RoFormer weights](https://huggingface.co/KimberleyJSN/melbandroformer) by Kimberley Jensen, [ONNX export](https://huggingface.co/audiojs/mel-roformer) by audiojs; model code by Phil Wang and ZFTurbo | Best quality vocals | MIT |
| [HTDemucs FT ONNX set](https://huggingface.co/StemSplitio/htdemucs-ft-onnx) | Best quality instruments | MIT |
| [DPDFNet](https://huggingface.co/Ceva-IP/DPDFNet) by Ceva-IP | Speech cleanup, best quality | Apache-2.0 |
| [VoiceFixer](https://doi.org/10.5281/zenodo.5600188) weights by Haohe Liu (ByteDance), [ONNX export](https://huggingface.co/stellars/voicefixer-onnx) by stellars (changes: exported to ONNX, no retraining) | Rebuild a damaged voice | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (weights), MIT (code) |
| [DeepFilterNet3](https://github.com/Rikorose/DeepFilterNet) engine and model, via [@workadventure/noise-suppression 0.2.0](https://github.com/workadventure/noise-suppression) | Speech cleanup | MIT OR Apache-2.0 (package: MIT) |
| [HTDemucs ONNX weights](https://huggingface.co/StemSplitio/htdemucs-onnx) | Stem separation | MIT |
| [HTDemucs FT vocal weights](https://huggingface.co/StemSplitio/htdemucs-ft-vocals-onnx) | Vocal removal | MIT |

Please report reproducible issues with synthetic or non-confidential examples. Do not upload private recordings, proprietary code, session inventories or credentials.
