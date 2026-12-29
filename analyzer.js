/* Tone Legion AudioToolkit | original standalone prototype | no dependencies. */
(function (root) {
  'use strict';
  const MAX_BYTES = 128 * 1024 * 1024;
  const db = (v) => v > 0 ? 20 * Math.log10(v) : null;
  function analyze(buffer, bins = 420) {
    if (!(buffer instanceof ArrayBuffer)) throw new Error('Expected an ArrayBuffer.');
    if (buffer.byteLength > MAX_BYTES) throw new Error('File exceeds the 128 MiB prototype limit.');
    if (buffer.byteLength < 12) throw new Error('Incomplete WAV header.');
    const d = new DataView(buffer);
    const str = (i) => String.fromCharCode(d.getUint8(i), d.getUint8(i + 1), d.getUint8(i + 2), d.getUint8(i + 3));
    if (str(0) !== 'RIFF' || str(8) !== 'WAVE') throw new Error('Only little-endian RIFF/WAVE files are supported.');
    const end = d.getUint32(4, true) + 8;
    if (end > buffer.byteLength || end < 12) throw new Error('Truncated RIFF container.');
    let fmt, data;
    for (let p = 12; p < end;) {
      if (p + 8 > end) throw new Error('Incomplete chunk header.');
      const id = str(p), len = d.getUint32(p + 4, true), start = p + 8, next = start + len + (len % 2);
      if (next > end) throw new Error('Truncated or unpadded WAV chunk.');
      if (id === 'fmt ') {
        if (fmt || len < 16) throw new Error('Missing or duplicate WAV format information.');
        fmt = { format: d.getUint16(start, true), channels: d.getUint16(start + 2, true), sampleRate: d.getUint32(start + 4, true), byteRate: d.getUint32(start + 8, true), align: d.getUint16(start + 12, true), bits: d.getUint16(start + 14, true) };
      } else if (id === 'data') {
        if (data) throw new Error('Multiple data chunks are not supported.');
        data = { start, len };
      }
      p = next;
    }
    if (!fmt || !data) throw new Error('WAV must contain fmt and data chunks.');
    const {format, channels, sampleRate, align, bits, byteRate} = fmt;
    if (![1, 2].includes(channels)) throw new Error('Only mono and stereo files are supported.');
    if (!(format === 1 && [8,16,24,32].includes(bits) || format === 3 && bits === 32)) throw new Error('Supported formats: standard PCM 8/16/24/32-bit or IEEE float32. Extensible, compressed and other WAV formats are not supported.');
    const bytes = bits / 8;
    if (!sampleRate || align !== bytes * channels || byteRate !== sampleRate * align || !data.len || data.len % align) throw new Error('Invalid WAV sample layout.');
    const frames = data.len / align;
    const count = Math.min(frames, Math.max(1, Math.min(1000, Number.isInteger(bins) ? bins : 420)));
    const stats = Array.from({length:channels}, () => ({peak:0, sum:0, sq:0, fullScaleSamples:0, nearFullScaleSamples:0}));
    const envelopes = Array.from({length:channels}, () => Array.from({length:count}, () => [Infinity,-Infinity]));
    const positiveRail = format === 1 ? 1 - 1 / (2 ** (bits - 1)) : 1;
    const nearRail = 10 ** (-0.01 / 20);
    let cross = 0, midSq = 0;
    function read(p) {
      if (format === 3) return d.getFloat32(p, true);
      if (bits === 8) return (d.getUint8(p) - 128) / 128;
      if (bits === 16) return d.getInt16(p, true) / 32768;
      if (bits === 24) { let n = d.getUint8(p) | (d.getUint8(p+1) << 8) | (d.getUint8(p+2) << 16); if (n & 0x800000) n -= 0x1000000; return n / 8388608; }
      return d.getInt32(p, true) / 2147483648;
    }
    for (let i = 0, p = data.start; i < frames; i++, p += align) {
      const bucket = Math.floor(i * count / frames);
      let left = 0;
      for (let ch = 0; ch < channels; ch++) {
        const x = read(p + ch * bytes);
        if (!Number.isFinite(x)) throw new Error('Non-finite float sample detected.');
        const a = Math.abs(x), s = stats[ch], e = envelopes[ch][bucket];
        s.peak = Math.max(s.peak, a); s.sum += x; s.sq += x*x;
        if (x <= -1 || x >= positiveRail) s.fullScaleSamples++;
        if (a >= nearRail) s.nearFullScaleSamples++;
        e[0] = Math.min(e[0], x); e[1] = Math.max(e[1], x);
        if (ch === 0) left = x;
        else { cross += left*x; midSq += ((left+x)/2)**2; }
      }
    }
    const perChannel = stats.map(s => ({peakDbfs:db(s.peak), rmsDbfs:db(Math.sqrt(s.sq/frames)), dcOffset:s.sum/frames, fullScaleSamples:s.fullScaleSamples, nearFullScaleSamples:s.nearFullScaleSamples}));
    let correlation = null, monoFoldDownDb = null, monoFoldDownSilent = false;
    if (channels === 2) {
      const [a,b] = stats;
      const va = Math.max(0, a.sq - a.sum*a.sum/frames), vb = Math.max(0, b.sq - b.sum*b.sum/frames);
      if (va > 1e-15 * Math.max(1,a.sq) && vb > 1e-15 * Math.max(1,b.sq)) correlation = Math.max(-1, Math.min(1, (cross-a.sum*b.sum/frames)/Math.sqrt(va*vb)));
      const meanPower = (a.sq+b.sq)/2;
      if (meanPower > 0) { monoFoldDownDb = db(Math.sqrt(midSq/meanPower)); monoFoldDownSilent = midSq === 0; }
    }
    return {sampleRate, channels, bits, encoding:format===1?'PCM integer':'IEEE float', frames, durationSeconds:frames/sampleRate, perChannel, correlation, monoFoldDownDb, monoFoldDownSilent, envelopes};
  }
  const api = {analyze, MAX_BYTES};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TLAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
