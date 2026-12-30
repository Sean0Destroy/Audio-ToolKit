# v0.8 validation and AI research gates

## Evidence and scope

- Fifteen native FFmpeg encode/decode/probe round trips were executed with FFmpeg 7.1.5, 48 kHz stereo, one-second synthetic source; all completed. The native test environment is not the pinned browser build.
- Ten deterministic JavaScript tests cover format plans, selection and memory guards, first audio stream selection, output checks, SI-SDR math, delay and degenerate signals.
- Browser runtime: @ffmpeg/core@0.13.0 single-thread, loaded only after consent. The development environment could not resolve npm/CDN DNS. Real WASM execution, cross-browser integration, license review and neural inference remain unverified. Use the on-device codec self-test and export its JSON before claiming support for a profile.
- No new model weights or commercial plugin code are included. Third-party licenses remain applicable. Do not redistribute runtime/model assets without a license and provenance review.

## Format validation procedure

1. Run `node --test tests/*.test.cjs` and `node scripts/native-format-smoke.cjs` (native FFmpeg/ffprobe on PATH).
2. Serve the repository over HTTPS (or localhost). Open media-lab.html and consent to the codec runtime. Run all 15 output-profile round trips. Export the JSON results.
3. Test real user-authorized files: BWF/extensible WAV, RF64, AIFF, FLAC, MP3 VBR/CBR, AAC ADTS/M4A, ALAC, Ogg Vorbis/Opus, WMA, CAF and AU, and audio extraction from MP4/MOV/MKV/WebM. Test 44.1/48/96/192 kHz mono/stereo, silence, short clips, malformed files and explicit surround downmix. Additional decoder support is conditional; no blanket claim.
4. Check rate, channel count, duration, peak, finite samples, metadata-removal warning, native playback, cancellation, failed-file isolation, memory, and WAV handoff to restoration and AI tools.

## AI quality workflow

Use the real clean isolated reference, a controlled mixture, and the actual model estimate. Export all in the same sample rate and channel layout. The Format & AI Quality Lab reports DC-centered SI-SDR and unscaled SNR; use a manually measured sample offset only. Compare the input-mixture baseline with each separated source. Record model checksum/version, platform, runtime provider, elapsed time, input duration and settings separately. Include blind listening for leakage, transients, phase, musical noise and intelligibility. A reconstruction test alone is insufficient. Never score a mixture as if it were a clean stem.

Suggested initial test set: user-owned vocals, bass, guitar, drums and speech with known isolated references; clean speech + known noise; dry speech convolved with a measured or synthetic IR. Synthetic tonal fixtures test plumbing, not separation quality.

## Research decisions

- Current HTDemucs four/six-stem and GTCRN speech adapter stay experimental. Guitar/bass extraction can be benchmarked using their existing output rows.
- LocalVQE (https://github.com/localai-org/LocalVQE) is a speech dereverberation/noise/echo research candidate; published GGML/PyTorch/native interfaces are not a verified browser model contract. Do not use echo cancellation as a substitute for blind dereverberation.
- Dedicated guitar/bass specialists need documented model architecture, tensor layout, audio normalization, source/weights license, pinned digest, memory budget, actual local-browser inference and reference comparisons before promotion. No specialist model is shipped in v0.8.
- SI-SDR definition: Le Roux et al., ICASSP 2019, https://doi.org/10.1109/ICASSP.2019.8683855. The implementation subtracts per-channel means and uses one scale across channels.

## Next gate

Independent non-author review of conversion plans, runtime/supply-chain handling, browser codec results and AI evidence. Test Chromium, Firefox, Safari on desktop and document mobile limits. No numerical commercial-quality rating until the evidence supports it.

## Browser run, December 29, 2026

Headless Chromium 159 (Comet) on macOS, served from localhost, synthetic WAV input. This supersedes the "real WASM execution unverified" statement above for this one browser only.

- @ffmpeg/core 0.13.0: 15/15 on-device profile round trips passed; one WAV to MP3 conversion completed and the MP3 decoded in Quick Cleanup.
- GTCRN speech cleanup: ran to completion from the homepage and returned one output. Output quality was not measured.
- Local tools (Quick Cleanup DSP, including a 4-minute file, homepage modules, Waveform Editor operations, Workstation, Restoration Studio chains, batch and mix) completed or returned their documented input-limit errors.
- Not run: HTDemucs stem separation, Firefox, Safari, mobile devices, listening tests.

### Stem separation, same day

With ONNX Runtime Web 1.18.0, every graph optimization level except `disabled` aborted while creating the four-stem session. With it disabled, the homepage flow separated a 20-second stereo mix (speech synthesizer voice over a synthetic band) in about 50 seconds after download. SI-SDR against the known sources: vocals 0.0 dB in the mix, 22.3 dB estimated; instrumental 0.0 dB, 22.1 dB. This is one synthetic clip, not evidence of quality on real music.
