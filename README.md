# Tone Legion AudioToolkit

**v0.1.0 — public development preview**

A free-to-use, standalone audio engineering utility from Tone Legion Labs. The initial module is a local WAV signal inspector for recordings and guitar DIs. This project was built independently of Tone Legion's commercial plugins.

## Try it

Download `index.html` from this repository and open it in a modern desktop browser. Choose or drop a WAV recording. No server, installation, npm dependencies or network access is required for analysis. Audio is processed locally; the JSON report includes the selected filename and measurements, but not the audio samples. Review reports before sharing.

## Features

- Standard little-endian RIFF/WAVE, mono or stereo: PCM 8/16/24/32-bit integer and IEEE float32, up to 128 MiB.
- Per-channel sample peak and RMS (dBFS), DC offset, full-scale and near-full-scale sample counts.
- Stereo correlation, relative mono fold-down level and waveform envelopes.
- JSON measurement report export.

Sample peak is not true peak, RMS is not LUFS, and full-scale samples are not proof of audible clipping. Silence is represented by null dB values in JSON. Correlation is undefined for silent or constant channels. WAVE_FORMAT_EXTENSIBLE, RF64, compressed and multichannel formats are not supported. Large files may briefly block the UI.

## Develop and test

Node.js 20+ is required only for development.

```sh
node build.cjs
node --test tests/analyzer.test.cjs
```

The build embeds `analyzer.js` into `index.template.html` to produce the standalone `index.html`. Tests use synthetic audio, never private recordings.

## Roadmap

Spectrum analysis, loudness and true peak, guitar DI diagnostics, batch conversion and impulse response inspection are potential future modules, not implemented features.

## Status and licensing

This is an early development preview, not a certified or commercial-grade measurement product. Local file launch on macOS and Windows and large-file performance remain to be validated. The toolkit is available for personal use at no charge. A source-code license for redistribution or derivative works has not yet been selected; public visibility is not an open-source license.

Please report reproducible bugs through GitHub Issues using synthetic or non-confidential audio examples. Do not upload private recordings, credentials or proprietary project material.
