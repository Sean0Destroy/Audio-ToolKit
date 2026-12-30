/* Tone Legion AudioToolkit | original standalone prototype | no dependencies. */
(function (root) {
  'use strict';
  const MAX_BYTES = 128 * 1024 * 1024;
  const db = (v) => v > 0 ? 20 * Math.log10(v) : null;
function fft(re,im){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){
    let bit=n>>1; for(;j&bit;bit>>=1)j^=bit; j^=bit;
    if(i<j){let x=re[i];re[i]=re[j];re[j]=x;x=im[i];im[i]=im[j];im[j]=x;}
  }
  for(let len=2;len<=n;len*=2){
    const a=-2*Math.PI/len, wr0=Math.cos(a),wi0=Math.sin(a),half=len/2;
    for(let start=0;start<n;start+=len){
      let wr=1,wi=0;
      for(let j=0;j<half;j++){
        const u=start+j,v=u+half, tr=wr*re[v]-wi*im[v],ti=wr*im[v]+wi*re[v];
        re[v]=re[u]-tr;im[v]=im[u]-ti;re[u]+=tr;im[u]+=ti;
        const next=wr*wr0-wi*wi0;wi=wr*wi0+wi*wr0;wr=next;
      }
    }
  }
}
function spectralAnalysis(frames,channels,sampleRate,readAt){
  if(frames<32)return null;
  const n=Math.min(8192,2**Math.floor(Math.log2(frames))), half=n/2, binHz=sampleRate/n;
  const windowCount=Math.min(16,Math.floor(frames/n)), win=new Float64Array(n), re=new Float64Array(n),im=new Float64Array(n);
  const powers=Array.from({length:channels},()=>new Float64Array(half+1));
  let weight=0;for(let i=0;i<n;i++){win[i]=.5-.5*Math.cos(2*Math.PI*i/n);weight+=win[i];}
  for(let w=0;w<windowCount;w++){
    const start=windowCount===1?Math.floor((frames-n)/2):Math.round(w*(frames-n)/(windowCount-1));
    for(let ch=0;ch<channels;ch++){
      let mean=0;for(let i=0;i<n;i++){re[i]=readAt(start+i,ch);mean+=re[i];}mean/=n;
      for(let i=0;i<n;i++)re[i]=(re[i]-mean)*win[i];im.fill(0);fft(re,im);
      for(let k=1;k<=half;k++){const scale=(k===half?1:2)/weight;powers[ch][k]+=(re[k]*re[k]+im[k]*im[k])*scale*scale/windowCount;}
    }
  }
  const bandDefs=[["Sub / low",0,80],["Bass",80,250],["Low mid",250,500],["Mid",500,2000],["Upper mid",2000,5000],["Presence",5000,10000],["Air",10000,null]];
  function summarize(power){
    const sums=bandDefs.map(()=>0), hits=bandDefs.map(()=>0);let total=0,peak=0,dominant=null;
    for(let k=1;k<=half;k++){
      const hz=k*binHz,p=power[k],e=p*(k===half?1:.5);
      if(p>peak){peak=p;dominant=hz;}total+=e;
      const band=bandDefs.findIndex(b=>hz>=b[1]&&(b[2]===null||hz<b[2]));
      if(band!==-1){sums[band]+=e;hits[band]++;}
    }
    return {dominantHz:dominant,peakBinDbfs:peak>0?10*Math.log10(peak):null,
      binDbfs:Array.from(power,p=>p>0?10*Math.log10(p):null),
      bands:bandDefs.map(([name,minHz,maxHz],i)=>({name,minHz,maxHz,available:hits[i]>0,percent:total>0&&hits[i]>0?100*sums[i]/total:null}))};
  }
  const average=new Float64Array(half+1);
  for(let k=1;k<=half;k++)for(let ch=0;ch<channels;ch++)average[k]+=powers[ch][k]/channels;
  return {fftSize:n,binHz,windowCount,windowDurationSeconds:n/sampleRate,nyquistHz:sampleRate/2,average:summarize(average),perChannel:powers.map(summarize)};
}
function recordingDiagnostics(perChannel,blockPowers,blockFrames,frames,sampleRate,correlation,monoFoldDownSilent){
  const blockCount=blockPowers[0].length;
  const channels=perChannel.map((s,i)=>{
    const a=blockPowers[i].slice().sort((x,y)=>x-y);
    const percentile=p=>db(Math.sqrt(a[Math.max(0,Math.ceil(p*a.length)-1)]));
    const p10=percentile(.1),p90=percentile(.9),flags=[];
    if(s.peakDbfs===null)flags.push("Digital silence");
    else{
      if(s.fullScaleSamples>0)flags.push("Full-scale samples");
      else if(s.peakDbfs>=-1)flags.push("Less than 1 dB sample headroom");
      if(s.peakDbfs< -30)flags.push("Low sample peak; check recording gain");
      if(Math.abs(s.dcOffset)>=.01)flags.push("DC offset at least 1% of full scale");
    }
    return {headroomDb:s.peakDbfs===null?null:-s.peakDbfs,
      crestFactorDb:s.peakDbfs===null||s.rmsDbfs===null?null:s.peakDbfs-s.rmsDbfs,
      quietSectionRmsDbfs:p10,loudSectionRmsDbfs:p90,sectionSpreadDb:p10===null||p90===null?null:p90-p10,flags};
  });
  const flags=[];
  if(monoFoldDownSilent)flags.push("Stereo cancels completely in mono.");
  else if(correlation!==null&&correlation<0)flags.push("Negative stereo correlation; inspect mono compatibility.");
  if(blockCount<5)flags.push("Fewer than five complete RMS sections; percentiles have limited meaning.");
  return {sectionFrames:blockFrames,sectionSeconds:blockFrames/sampleRate,sectionCount:blockCount,coveredFrames:blockCount*blockFrames,omittedTailFrames:frames-blockCount*blockFrames,channels,flags};
}
  function openWav(buffer, maxBytes=MAX_BYTES) {
    if (!(buffer instanceof ArrayBuffer)) throw new Error('Expected an ArrayBuffer.');
    if (!Number.isSafeInteger(maxBytes) || maxBytes<12 || maxBytes>256*1024*1024 || buffer.byteLength>maxBytes) throw new Error('File exceeds the permitted WAV byte limit.');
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
      // Some writers omit the pad byte after a final odd-length chunk; the data itself must be complete.
      if (start + len > end) throw new Error('Truncated WAV chunk.');
      if (id === 'fmt ') {
        if (fmt || len < 16) throw new Error('Missing or duplicate WAV format information.');
        fmt = { format: d.getUint16(start, true), channels: d.getUint16(start + 2, true), sampleRate: d.getUint32(start + 4, true), byteRate: d.getUint32(start + 8, true), align: d.getUint16(start + 12, true), bits: d.getUint16(start + 14, true) };
        if(fmt.format===65534){
          if(len<40||d.getUint16(start+16,true)<22||18+d.getUint16(start+16,true)>len)throw Error('Invalid extensible WAV format.');
          const valid=d.getUint16(start+18,true),subtype=d.getUint32(start+24,true);
          const tail=[0,0,16,0,128,0,0,170,0,56,155,113];
          if(![1,3].includes(subtype)||valid!==fmt.bits||tail.some((v,i)=>d.getUint8(start+28+i)!==v))throw Error('Unsupported extensible WAV subtype or packed valid bits.');
          fmt.format=subtype;
        }
      } else if (id === 'data') {
        if (data) throw new Error('Multiple data chunks are not supported.');
        data = { start, len };
      }
      p = next;
    }
    if (!fmt || !data) throw new Error('WAV must contain fmt and data chunks.');
    const {format, channels, sampleRate, align, bits, byteRate} = fmt;
    if (![1, 2].includes(channels)) throw new Error('Only mono and stereo files are supported.');
    if (!(format === 1 && [8,16,24,32].includes(bits) || format === 3 && bits === 32)) throw new Error('Supported formats: standard PCM 8/16/24/32-bit or IEEE float32. Unsupported compressed or other WAV format.');
    const bytes = bits / 8;
    if (!sampleRate || align !== bytes * channels || byteRate !== sampleRate * align || !data.len || data.len % align) throw new Error('Invalid WAV sample layout.');
    const frames = data.len / align;
    function read(p) {
      if (format === 3) return d.getFloat32(p, true);
      if (bits === 8) return (d.getUint8(p) - 128) / 128;
      if (bits === 16) return d.getInt16(p, true) / 32768;
      if (bits === 24) { let n = d.getUint8(p) | (d.getUint8(p+1) << 8) | (d.getUint8(p+2) << 16); if (n & 0x800000) n -= 0x1000000; return n / 8388608; }
      return d.getInt32(p, true) / 2147483648;
    }
    return {...fmt,bytes,frames,data,read,readAt:(frame,ch)=>read(data.start+frame*align+ch*bytes)};
  }
  function analyze(buffer, bins = 420) {
    const {format,channels,sampleRate,align,bits,bytes,frames,data,read}=openWav(buffer);
    const count = Math.min(frames, Math.max(1, Math.min(1000, Number.isInteger(bins) ? bins : 420)));
    const stats = Array.from({length:channels}, () => ({peak:0, sum:0, sq:0, fullScaleSamples:0, nearFullScaleSamples:0}));
    const envelopes = Array.from({length:channels}, () => Array.from({length:count}, () => [Infinity,-Infinity]));
    const positiveRail = format === 1 ? 1 - 1 / (2 ** (bits - 1)) : 1;
    const nearRail = 10 ** (-0.01 / 20);
    let cross = 0, midSq = 0;
    const blockFrames=Math.min(frames,Math.max(1,Math.round(sampleRate*.05),Math.ceil(frames/2048)));
    const blockPowers=Array.from({length:channels},()=>[]), blockSums=new Float64Array(channels);
    let nextBlock=blockFrames;
    for (let i = 0, p = data.start; i < frames; i++, p += align) {
      const bucket = Math.floor(i * count / frames);
      let left = 0;
      for (let ch = 0; ch < channels; ch++) {
        const x = read(p + ch * bytes);
        if (!Number.isFinite(x)) throw new Error('Non-finite float sample detected.');
        const a = Math.abs(x), s = stats[ch], e = envelopes[ch][bucket];
        s.peak = Math.max(s.peak, a); s.sum += x; s.sq += x*x; blockSums[ch]+=x*x;
        if (x <= -1 || x >= positiveRail) s.fullScaleSamples++;
        if (a >= nearRail) s.nearFullScaleSamples++;
        e[0] = Math.min(e[0], x); e[1] = Math.max(e[1], x);
        if (ch === 0) left = x;
        else { cross += left*x; midSq += ((left+x)/2)**2; }
      }
      if(i+1===nextBlock){for(let ch=0;ch<channels;ch++){blockPowers[ch].push(blockSums[ch]/blockFrames);blockSums[ch]=0;}nextBlock+=blockFrames;}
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
    const spectrum=spectralAnalysis(frames,channels,sampleRate,(frame,ch)=>read(data.start+frame*align+ch*bytes));
    const diagnostics=recordingDiagnostics(perChannel,blockPowers,blockFrames,frames,sampleRate,correlation,monoFoldDownSilent);
    return {sampleRate, channels, bits, encoding:format===1?'PCM integer':'IEEE float', frames, durationSeconds:frames/sampleRate, perChannel, correlation, monoFoldDownDb, monoFoldDownSilent, envelopes, spectrum, diagnostics};
  }
  const api = {analyze, openWav, fft, MAX_BYTES};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TLAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
