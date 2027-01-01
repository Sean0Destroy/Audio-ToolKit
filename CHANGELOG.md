# Changelog

## Unreleased

- Clicks and Crackle now find clicks wider than one sample (Clicks up to about 0.7 ms, or 0.3 ms in files above 96 kHz; Crackle up to about 0.2 ms) and leave drum hits alone. Before, they missed nearly all wider clicks and changed clean drums. A few natural ticks in clean speech can still be taken for clicks.
- Fixed: the newer speech model (DPDFNet) cleaned a long recording and then could not save it (64 MiB output limit).
- Fixed: after Best quality failed, the retry button ticked the download consent itself and started. It now switches to Fast and waits for you.
- Fixed: Trim audio accepted a float WAV with NaN or Infinity and could write it into the saved file. It now refuses it.

- Faster vocal and instrument separation: the graphics chip (WebGPU) is now tried first, automatically. If there is none, or anything goes wrong while it works, the whole job starts again on the processor by itself and says so. Graphics-chip speed and output have not been measured, and the speed-up is not proven: on the test machine's software graphics adapter the separation model failed to load on WebGPU and the job fell back to the processor. Stem Separator's device choice now defaults to Automatic.
- Fixed: the graphics-chip path could not start at all in current browsers (ONNX Runtime 1.18.0 calls `requestAdapterInfo()`, which they removed).
- New "Speed and quality" choice on Remove vocals and Separate instruments: Fastest, Fast (default, same as before) and Best quality. Fastest overlaps parts by a tenth instead of a quarter, so there are fewer of them (about 16% fewer on a 3½ minute song, none on a very short one); joins may be slightly rougher.
- Best quality vocals (experimental): Mel-Band RoFormer by Kimberley Jensen (MIT, ONNX export by audiojs, 464 MB) with ONNX Runtime Web 1.30.0, on the graphics chip only. It is checked before the download and refused, with Fast selected, on devices that cannot run it. Run end to end with the real model on a CPU only (synthetic speech over a band: vocals 20.6 dB, instrumental 25.2 dB SI-SDR, about 2 minutes per 4 seconds of new audio); never run on a graphics chip. On a software WebGPU adapter the real model loaded and started, but no segment finished in 7 minutes, so a complete WebGPU separation is still unproven. Its training data is not stated by its author.
- Best quality instruments (four parts): the four fine-tuned HTDemucs FT models (MIT), about 660 MB and about four times longer. Run on the processor with the real files; quality not compared by ear.
- Clean up audio has a second speech choice: DPDFNet-8 48 kHz by Ceva-IP (Apache-2.0, 15 MB). On one synthetic noisy sentence it reached 17.2 dB SI-SDR against 13.6 dB for DeepFilterNet3 (7.1 dB before cleaning). Stereo channels are cleaned one at a time.
- Clean up audio can also rebuild a damaged voice (experimental): VoiceFixer mode 0 by Haohe Liu (weights CC BY 4.0, doi:10.5281/zenodo.5600188; code MIT; ONNX export by stellars), about 425 MB, on the processor, mono, up to 3 minutes, desktop only. It re-creates the voice, so it can change how someone sounds. On a synthetic echoing sentence the site's output matched the publisher's reference script (difference 80 dB below the signal).
- While separating, the screen says whether the graphics chip or the processor is working and shows the time left, measured from finished parts. The moving waveform and the song-style clock are gone, so it no longer looks like the song is playing.
- Fixed: Cancel on a separation now stops the engine. Before, it kept running and the next job could receive the cancelled one's result.
- New Trim audio card: zoomable waveform with drag handles and typed start and end times, keep or cut up to 23 ranges, short fades at each cut, undo and redo, play the selection or the result, and save a WAV at the file's own sample rate. Recordings up to 10 minutes.
- Every other task can process just a selected part of a file, with the same waveform picker. Steady noise reduction can mark its noise sample on the waveform.
- Security: the ONNX Runtime and FFmpeg engines are now checked against pinned SHA-256 fingerprints before they run, and model links point to exact versions.
- Security: tighter page rules on Stem Separator, Editor and Workstation; exported reports strip hidden characters from file names.
- Fixed: Workstation speech validation always failed, and it rejected a vocals-plus-instrumental result.
- Fixed: the offline cache could mix old and new files after an update.
- Fixed: downloads that could be cancelled early by slow save dialogs, double-clicked ZIP buttons, a failed project reopen blanking the view, a converter engine reused after a crash, out-of-range repair presets, and several smaller edge cases.
- If a browser cannot play a 32-bit preview, Editor, Restoration Studio and Workstation now play a 16-bit copy. Downloads are unchanged.

- New task-first homepage: six task cards, each opening a tool that already works, with every advanced tool still one click away.
- Every task card now opens a quick flow of the same shape: pick a file, choose, watch real progress, listen, download. Separate instruments (4 or 6 parts), Clean up audio (steady noise or speech), Improve levels (peak -1, -3 or -6 dBFS), Convert audio (WAV, FLAC, MP3, M4A, AIFF, OGG) and Repair audio (mains hum, clicks, crackle, clipped peaks) join Remove vocals. The advanced pages are one tap away from each.
- Improve levels works block by block, so full-length songs fit. It sets the peak level and is not a loudness (LUFS) master.
- The Tone Legion hexagon logo is on every page, the browser tab and the installed-app icon.
- New Remove vocals flow on the homepage: pick a song, keep the music, the vocals or both, watch real download and separation progress, compare with the original, then download files named after the song. It uses the same model and engine as before.
- The previous homepage panel is kept under Clean up audio → More options (`index.html#quick-clean`), with the noise strength setting and the stereo centre tricks.
- WAV files over 256 MiB now work on the homepage and in Stem Separator: they are converted in pieces (44.1 or 48 kHz float) as they load. Files over 10 minutes are refused as soon as they are picked.
- Vocal removal now uses the HTDemucs FT vocal model, on the homepage and by default in Stem Separator. The instrumental is the mix minus the vocals.
- Speech cleanup now uses DeepFilterNet3 at 48 kHz and keeps stereo. It replaces GTCRN (16 kHz mono).
- Steady noise removal on the homepage now finds a noise-only moment by itself, and changes nothing when there is none, instead of always treating the first half second as noise.
- Fixed: AIFF, CAF, Apple Lossless and 64-bit float WAV files could not be processed on the homepage. It now converts them on the device with the existing FFmpeg engine, after consent.

## 0.9.0 — One shared menu, browser verification

- All workspace pages now use the same header and main menu, including Editor and Formats. The menu wraps on phones instead of scrolling off screen.
- Fixed: AI vocal removal and stem separation crashed while loading the model (ONNX Runtime graph optimization is now off).
- Licensed the project under GPL-3.0-or-later.
- Fixed: "Full recording" before loading a file showed a raw script error; a project file could not be reopened after a mismatch without picking a different file first; WAV files missing the final pad byte were rejected.
- Removed the temporary `preview-ff76d53.html` snapshot from the published site.
- Fixed two stale homepage tests and added a test that keeps the menus identical.
- Recorded a headless Chromium run of the codec and speech engines in `docs/VALIDATION_V08.md`.

## 0.9.0 — Full-song homepage cleanup

- Removed the short repair-engine sample limit from Quick Cleanup. Separate method-specific duration, decoded size and sample-rate checks permit full songs up to 10 minutes, within explicit memory budgets.
- Added block-written float WAVs and rolling overlap-add denoise with one global noise profile; short-file outputs are regression-checked against the original DSP engine. Residual export is omitted with explanation when the 256 MiB combined ceiling would be exceeded.
- Raised quick music stem export budget to 384 MiB and speech input ceiling to ten minutes / 256 MiB. Non-WAV decoding uses the method's working rate and a 128 MiB compressed-input limit.
- No changes to neural model quality claims, shorter advanced DSP limits or proprietary plugin code. Real browser codec and neural inference validation remain open.

## 0.9.0 — Homepage file intake fix

- Replaced the clipped file-input/label arrangement with a visible native file picker. A selected file is recorded independently of audio preview availability, and empty/oversized input is reported clearly.
- Added local browser-native decoding for supported non-WAV formats to 48 kHz float WAV, with explicit input/decoded size bounds and Format Lab fallback. Original WAV files remain on the direct path. Cancellation suppresses stale decoding results; browser decoding itself cannot be interrupted.
- Refreshed README and offline cache. No audio is uploaded by the application.

## 0.9.0 — Full-width cleanup layout

- Expanded the cleanup workspace to the same content width as the header and advanced-tools summary, eliminating the unused right-side strip. Maximum outer width is 1440 px, with responsive equal gutters.
- Verified the exact revised CSS with representative homepage markup in local Chromium at 11 viewport widths (320–1920 px), including 1080 px, in noise, AI/results and expanded-directory states. No horizontal overflow or mismatched section edges in these checks. The full hosted page remains to be verified.
- Preserved the accessible upload button, processing logic and all 13 advanced tools. Updated offline cache and README access link.

## 0.9.0 — Homepage alignment fix

- Fixed a legacy CSS specificity conflict that displaced the cleanup panel; aligned the header, headline, panel, footer and Advanced tools summary to a shared responsive width.
- Added a visible file-picker button with keyboard focus styling, aligned form fields and action buttons, and wrapping for long filenames and results.
- Checked representative homepage markup and the exact revised CSS in local Chromium at nine viewport widths (320–1920 px) in three interface states. The full deployed app remains unverified.
- Refreshed the offline cache version and README direct access link. Processing engines and all 13 advanced tools are unchanged.

## 0.9.0 — Simplified cleanup homepage

- Put background noise reduction and vocal removal/isolation on the front page, with one shared file picker, local audition, processing progress, cancellation and individual WAV downloads.
- Reused the existing local DSP and experimental consent-gated AI workers; no new neural models or paid service.
- Collapsed the full 13-tool directory under Advanced tools; preserved dedicated workspaces and the graphite/cyan style. Updated README and offline cache version.

## 0.9.0 — Unified public preview

- Preserved the cinematic homepage and existing redesigned workspaces; added searchable Waveform Editor and Format Lab cards and cross-workspace links.
- Added non-destructive waveform editing, separate source/result and selection audition, recipe history, SHA-256 project verification, sample-rate conversion and seeded TPDF dither.
- Recovered the v0.8 universal format converter, 15 codec profiles, reference SI-SDR quality evaluation and validation documentation.
- Updated core offline cache and README links. Real-browser codec, UI and neural inference validation remain open.

## 0.7.0 — Cinematic UI refresh

- Redesigned all four pages with a responsive graphite/cyan visual system, original inline SVG hardware artwork, categorized tool cards and shared navigation.
- Added searchable tool filtering and keyboard-friendly workspace focus.
- Reorganized AI stem separation into source, model and export columns with local audition and a bounded sampled waveform preview. Existing consent, formats, fixed 44.1 kHz output, limits and experimental inference status retained.
- Refreshed the opt-in offline cache key. No new remote UI dependencies.

## 0.7.0 — Audio Workstation

- Added spectral timeline, zoom, edit history and source-verified project recipes.
- Added synchronized Web Audio stem monitor, offline mix rendering, browser format import and model-output smoke checks.
- Added opt-in offline static asset cache and manifest; corrected pinned stem runtime entry to classic script.
- Real neural inference and perceptual validation remain open.

## 0.6.0 — Advanced Restoration Workbench

- Added ordered repair chains, parameter editing, presets and advisory repair scans.
- Added cancellable batch restoration and offline aligned-stem mixing with solo/mute/pan/gain and peak headroom.
- Added experimental local GTCRN speech denoising adapter (mono 16 kHz) and explicit runtime consent.
- Included v0.5 full-song separation and repair expansion; fixed hidden-panel CSS. Real neural inference, dereverberation and guitar specialist validation remain open.

## 0.5.0 — Restoration Studio expansion

- Added eight repair modes, sampled spectrogram region selection, background worker processing and cancellation.
- Expanded DSP restoration limit from 4 to 15 million channel samples and reduced overlap-add scratch memory.
- Added hash-verified automatic/local model loading, optional model cache, dedicated AI worker, instant cancellation, selectable output formats/stems, bounded full-song (up to 10 minute) chunked export and optional experimental WebGPU path.
- Added full-width PCM/float WAVE_FORMAT_EXTENSIBLE input support. Real-model inference and browser-memory benchmarks remain untested.

## 0.4.0 — Restoration preview

- Added local stereo matrix and noise-reference restoration, audition and float32 WAV/ZIP exports.
- Added eight-tool navigation; no original files changed.
- Added separate experimental four/six-stem HTDemucs ONNX browser adapter with local model selection, progress/cancellation, overlap-add, auditions and float32 WAV/ZIP export. Real-model inference is unverified.

## 0.3.1 — HTML-first preview

- All seven tool tabs are usable in a standalone HTML app.
- Added synthetic browser DSP timing for gain, low-pass biquad and FFT, with configurable block size/rate/channels, percentile timing and JSON export.
- Added local native benchmark JSON report import; native plugin loading remains optional and separate.
- Prepared the root static application for GitHub Pages hosting; repository owner still needs to enable Pages.

## 0.3.0 — development preview

- Added module navigation and browser interfaces for loudness/estimated intersample peak, IR Lab, batch conversion, MIDI Forge and Session Doctor.
- Added WAV/AIFF output, uncompressed ZIP export, standard MIDI generation and non-destructive session inventory.
- Added optional native PluginBench effect benchmark CLI and mock-effect tests.
- Kept previous signal/spectrum/DI tools and dependency-free standalone build.
- Limitations: loudness 48 kHz only, interpolated peak estimate not certified, batch retains sample rate, manifest-based session checks, native host compatibility untested.

## 0.2.0 — development preview

- Added offline FFT spectrum, selectable channel view, relative frequency-band energy and CSV export.
- Added recording/DI diagnostics for headroom, crest factor, RMS section percentiles and heuristic checks.
- Added a synthetic stereo demo and extended the JSON report.
- Preserved the original WAV parser and measurement fields; added 20 deterministic synthetic test cases alongside the original 14.
- Limitations: not a true-peak, LUFS, pitch, noise-floor or SNR measurement tool. Native browser/device and large-file validation are pending.

## 0.1.0

- Standalone WAV waveform, peak/RMS, stereo correlation, mono fold-down and JSON export.
