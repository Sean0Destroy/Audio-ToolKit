# Tone Legion AudioToolkit

**v0.2.0 — public development preview**

A free-to-use, standalone audio engineering utility from Tone Legion Labs. Includes a WAV signal inspector, spectrum analyzer and recording/DI diagnostics. This project was built independently of Tone Legion's commercial plugins.

## Try it

Download `index.html` from this repository and open it in a modern desktop browser. Choose or drop a WAV recording. No server, installation, npm dependencies or network access is required for analysis. Audio is processed locally; the JSON report includes the selected filename and measurements, but not the audio samples. Review reports before sharing.

## Features

- Standard little-endian RIFF/WAVE, mono or stereo: PCM 8/16/24/32-bit integer and IEEE float32, up to 128 MiB.
- Per-channel sample peak and RMS (dBFS), DC offset, full-scale and near-full-scale sample counts.
- Stereo correlation, relative mono fold-down level and waveform envelopes.
- Channel-selectable spectrum: up to 8192-point periodic Hann FFT, at most 16 evenly spaced windows, mean spectral power, dominant bin, relative band energy, CSV spectrum export.
- Recording diagnostics: sample headroom, crest factor, quiet/loud section RMS percentiles, and explicit rail/DC/level/phase checks.
- Built-in synthetic demo and versioned JSON measurement report export (including spectrum bins, but no waveform envelope or original audio).

Sample peak is not true peak, RMS is not LUFS, and full-scale samples are not proof of audible clipping. Silence is represented by null dB values in JSON. Correlation is undefined for silent or constant channels. WAVE_FORMAT_EXTENSIBLE, RF64, compressed and multichannel formats are not supported. Large files may briefly block the UI.

## Measurement notes

FFT magnitude is coherent per-bin amplitude in dBFS, not power spectral density or SPL. Each sampled window has its mean removed; stereo mean power averages the independent channel spectra, not a mono sum. Frequencies are FFT bin centers, not pitch estimates. Relative band energy excludes DC and is estimated from one-sided bin power; unavailable bands and silence are null. The log plot omits frequencies below its first displayed frequency; CSV includes all non-DC bins. FFT sampling is bounded and may miss short events.

Recording diagnostics use complete, equal-length RMS sections (approximately 50 ms, increased for long files to cap at 2048 sections), nearest-rank P10 and P90, and sample-based headroom/crest factor. An incomplete final section is excluded and reported. Quiet-section RMS is **not** a calibrated noise-floor or SNR estimate; the difference between percentiles is not a standardized dynamic range measurement. Level/DC/phase flags are informational heuristics, not a pass/fail rating or instrument classifier. Very short files have limited section statistics; FFT requires at least 32 frames.

## Develop and test

Node.js 20+ is required only for development.

```sh
node build.cjs
node --test tests/*.test.cjs
```

The build embeds `analyzer.js` into `index.template.html` to produce the standalone `index.html`. Tests use synthetic audio, never private recordings.

## Roadmap

Future modules: standards-validated LUFS and true peak; explicit DI noise-only region measurement; impulse response inspection; batch audio conversion; plugin benchmarking. These are not implemented or claimed in this preview.

## Status and licensing

This is an early development preview, not a certified or commercial-grade measurement product. Local file launch on macOS and Windows and large-file performance remain to be validated. The toolkit is available for personal use at no charge. A source-code license for redistribution or derivative works has not yet been selected; public visibility is not an open-source license.

Please report reproducible bugs through GitHub Issues using synthetic or non-confidential audio examples. Do not upload private recordings, credentials or proprietary project material.
