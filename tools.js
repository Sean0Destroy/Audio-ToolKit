/* Original standalone utility modules. */
(function(root){const api=(function factory(audio){
 'use strict';
 const MAX_OUTPUT=64*1024*1024,MAX_IR=131072,PEAK_LIMIT=4000000;
 const db=x=>x>0?20*Math.log10(x):null,lu=x=>x>0?-.691+10*Math.log10(x):null;
 function finite(x){if(!Number.isFinite(x))throw Error("Non-finite audio sample.");return x;}
 function word(d,p,s){for(let i=0;i<s.length;i++)d.setUint8(p+i,s.charCodeAt(i));}
 function open(b){const w=audio.openWav(b);return {...w,readAt:(i,c)=>finite(w.readAt(i,c))};}
 function biquad(b0,b1,b2,a1,a2){let z1=0,z2=0;return x=>{const y=b0*x+z1;z1=b1*x-a1*y+z2;z2=b2*x-a2*y;return y;};}
 function loudness(buffer){
  const w=open(buffer);
  if(w.sampleRate!==48000)return {available:false,reason:"K-weighted loudness preview supports 48 kHz only."};
  if(w.frames<19200)return {available:false,reason:"At least 400 ms of audio is required."};
  const filters=Array.from({length:w.channels},()=>[biquad(1.53512485958697,-2.69169618940638,1.19839281085285,-1.69065929318241,.73248077421585),biquad(1,-2,1,-1.99004745483398,.99007225036621)]);
  const step=4800,blocks=[];let sum=0;
  for(let i=0;i<w.frames;i++){for(let c=0;c<w.channels;c++){const f=filters[c],y=f[1](f[0](w.readAt(i,c)));sum+=y*y;}if((i+1)%step===0){blocks.push(sum/step);sum=0;}}
  const moments=[];let maxM=0,maxS=0;
  for(let i=3;i<blocks.length;i++){let p=0;for(let j=i-3;j<=i;j++)p+=blocks[j];p/=4;moments.push(p);maxM=Math.max(maxM,p);}
  for(let i=29;i<blocks.length;i++){let p=0;for(let j=i-29;j<=i;j++)p+=blocks[j];maxS=Math.max(maxS,p/30);}
  const gate=10**((-70+.691)/10),absolute=moments.filter(p=>p>gate),avg=a=>a.reduce((s,p)=>s+p,0)/a.length,relative=absolute.length?avg(absolute)*.1:null,accepted=relative===null?[]:absolute.filter(p=>p>relative);
  return {available:true,method:"48 kHz BS.1770-style K weighting and two-stage gating; not conformance-tested",integratedLufs:accepted.length?lu(avg(accepted)):null,maxMomentaryLufs:lu(maxM),maxShortTermLufs:blocks.length>=30?lu(maxS):null,relativeGateLufs:relative===null?null:lu(relative),total400msBlocks:moments.length,acceptedBlocks:accepted.length,ignoredTailFrames:w.frames%step};
 }
 function interpolatedPeak(buffer){
  const w=open(buffer);if(w.frames*w.channels>PEAK_LIMIT)return {available:false,reason:"Interpolated peak preview limited to 4 million channel samples."};
  const radius=12,coeff=[];
  for(let phase=1;phase<4;phase++){const p=phase/4,a=[];let sum=0;for(let k=-radius+1;k<=radius;k++){const x=p-k,h=Math.abs(x)<radius?Math.sin(Math.PI*x)/(Math.PI*x)*(.5+.5*Math.cos(Math.PI*x/radius)):0;a.push(h);sum+=h;}coeff.push(a.map(h=>h/sum));}
  const perChannel=[];
  for(let c=0;c<w.channels;c++){
   const samples=new Float64Array(w.frames);let samplePeak=0;
   for(let i=0;i<w.frames;i++){samples[i]=w.readAt(i,c);samplePeak=Math.max(samplePeak,Math.abs(samples[i]));}
   let peak=samplePeak;
   for(let i=-radius;i<w.frames+radius;i++)for(const a of coeff){let y=0;for(let k=0;k<a.length;k++){const j=i+k-radius+1;if(j>=0&&j<w.frames)y+=samples[j]*a[k];}peak=Math.max(peak,Math.abs(y));}
   perChannel.push({samplePeakDbfs:db(samplePeak),estimatedPeakDbtp:db(peak)});
  }
  const p=perChannel.map(x=>x.estimatedPeakDbtp).filter(x=>x!==null);
  return {available:true,method:"4x, 24-tap-per-phase Hann-windowed sinc, zero-padded edges; estimate only",estimatedPeakDbtp:p.length?Math.max(...p):null,perChannel};
 }
 function encode(src,format){
  if(!["wav16","wav24","wav32f","aiff16","aiff24"].includes(format))throw Error("Unsupported output format.");
  const ai=format.startsWith("aiff"),fl=format==="wav32f",bits=fl?32:format.endsWith("16")?16:24;
  const {sampleRate,channels,frames}=src,width=bits/8,align=channels*width,len=frames*align,header=ai?54:fl?56:44;
  if(![1,2].includes(channels)||!Number.isInteger(frames)||frames<1||!Number.isInteger(sampleRate)||sampleRate<1||sampleRate>768000||len+header+len%2>MAX_OUTPUT)throw Error("Output exceeds format or 64 MiB limit.");
  const b=new ArrayBuffer(header+len+len%2),d=new DataView(b);
  if(ai){word(d,0,"FORM");d.setUint32(4,b.byteLength-8);word(d,8,"AIFF");word(d,12,"COMM");d.setUint32(16,18);d.setUint16(20,channels);d.setUint32(22,frames);d.setUint16(26,bits);const e=Math.floor(Math.log2(sampleRate)),m=BigInt(sampleRate)<<BigInt(63-e);d.setUint16(28,e+16383);d.setUint32(30,Number(m>>32n));d.setUint32(34,Number(m&0xffffffffn));word(d,38,"SSND");d.setUint32(42,len+8);}
  else{word(d,0,"RIFF");d.setUint32(4,b.byteLength-8,true);word(d,8,"WAVE");word(d,12,"fmt ");d.setUint32(16,16,true);d.setUint16(20,fl?3:1,true);d.setUint16(22,channels,true);d.setUint32(24,sampleRate,true);d.setUint32(28,sampleRate*align,true);d.setUint16(32,align,true);d.setUint16(34,bits,true);if(fl){word(d,36,"fact");d.setUint32(40,4,true);d.setUint32(44,frames,true);word(d,48,"data");d.setUint32(52,len,true);}else{word(d,36,"data");d.setUint32(40,len,true);}}
  let outOfRangeSamples=0;
  for(let i=0,p=header;i<frames;i++)for(let c=0;c<channels;c++,p+=width){const x=finite(src.readAt(i,c));if(x>1||x< -1)outOfRangeSamples++;if(fl){d.setFloat32(p,x,true);if(!Number.isFinite(d.getFloat32(p,true)))throw Error("Float32 output overflow.");continue;}const scale=2**(bits-1),v=Math.min(scale-1,Math.max(-scale,Math.round(x*scale)));if(bits===16)d.setInt16(p,v,!ai);else if(ai){d.setUint8(p,v>>16);d.setUint8(p+1,v>>8);d.setUint8(p+2,v);}else{d.setUint8(p,v);d.setUint8(p+1,v>>8);d.setUint8(p+2,v>>16);}}
  return {buffer:b,outOfRangeSamples,format,frames,channels,sampleRate};
 }
 function convert(buffer,{format="wav24",channelMode="keep",normalizeDb=null}={}){
  const w=open(buffer);if(!["keep","mono","stereo"].includes(channelMode))throw Error("Invalid channel mode.");
  if(normalizeDb!==null&&(!Number.isFinite(normalizeDb)||normalizeDb>0||normalizeDb< -60))throw Error("Normalization target must be -60 to 0 dBFS.");
  const channels=channelMode==="mono"?1:channelMode==="stereo"?2:w.channels,sample=(i,c)=>channels===1&&w.channels===2?(w.readAt(i,0)+w.readAt(i,1))/2:w.readAt(i,w.channels===1?0:c);
  let peak=0;for(let i=0;i<w.frames;i++)for(let c=0;c<channels;c++)peak=Math.max(peak,Math.abs(sample(i,c)));
  const gain=normalizeDb!==null&&peak>0?10**(normalizeDb/20)/peak:1;
  return {...encode({sampleRate:w.sampleRate,channels,frames:w.frames,readAt:(i,c)=>sample(i,c)*gain},format),sourcePeakDbfs:db(peak),appliedGainDb:db(gain)};
 }
 function irLab(buffer,{trimLeading=false,trimTrailing=true,thresholdDb=-60,normalizeDb=-1}={}){
  const w=open(buffer);if(w.frames>MAX_IR)throw Error("IR Lab supports up to 131,072 frames.");
  if(!Number.isFinite(thresholdDb)||thresholdDb>0||thresholdDb< -120||normalizeDb!==null&&(!Number.isFinite(normalizeDb)||normalizeDb>0||normalizeDb< -60))throw Error("Invalid IR settings.");
  const mag=new Float64Array(w.frames);let peak=0,peakFrame=0;
  for(let i=0;i<w.frames;i++){for(let c=0;c<w.channels;c++)mag[i]=Math.max(mag[i],Math.abs(w.readAt(i,c)));if(mag[i]>peak){peak=mag[i];peakFrame=i;}}
  if(!peak)throw Error("Silent IR: no impulse response to normalize or inspect.");
  const th=peak*10**(thresholdDb/20);let start=0,end=w.frames;if(trimLeading)while(start<end-1&&mag[start]<th)start++;if(trimTrailing)while(end>start+1&&mag[end-1]<th)end--;
  const frames=end-start,gain=normalizeDb===null?1:10**(normalizeDb/20)/peak,src={sampleRate:w.sampleRate,channels:w.channels,frames,readAt:(i,c)=>w.readAt(i+start,c)*gain},fftSize=Math.max(2048,2**Math.ceil(Math.log2(frames))),responses=[];
  for(let c=0;c<w.channels;c++){const re=new Float64Array(fftSize),im=new Float64Array(fftSize);for(let i=0;i<frames;i++)re[i]=src.readAt(i,c);audio.fft(re,im);responses.push(Array.from({length:fftSize/2+1},(_,k)=>db(Math.hypot(re[k],im[k]))));}
  return {sourceFrames:w.frames,sourcePeakDbfs:db(peak),peakFrame,peakTimeMs:1000*peakFrame/w.sampleRate,trimmedStartFrames:start,trimmedEndFrames:w.frames-end,frames,sampleRate:w.sampleRate,channels:w.channels,appliedGainDb:db(gain),fftSize,binHz:w.sampleRate/fftSize,responses,output:encode(src,"wav24")};
 }
 function midiForge({bpm=120,bars=4,numerator=4,denominator=4,style="djent",seed=1,humanize=0}={}){
  if(!Number.isInteger(bpm)||bpm<40||bpm>240||!Number.isInteger(bars)||bars<1||bars>32||![4,5,6,7].includes(numerator)||![4,8].includes(denominator)||!["djent","thall","groove","straight"].includes(style)||!Number.isInteger(seed)||seed<0||seed>4294967295||!Number.isInteger(humanize)||humanize<0||humanize>20)throw Error("Invalid MIDI settings.");
  const ppq=480,steps=numerator*16/denominator,barTicks=steps*120,total=barTicks*bars,tempo=Math.round(60000000/bpm),events=[];let state=seed>>>0;
  const rng=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
  const add=(tick,note,velocity)=>{const off=humanize?Math.round((rng()*2-1)*humanize):0,t=Math.max(0,Math.min(total-61,tick+off)),v=Math.max(1,Math.min(127,velocity+(humanize?Math.round((rng()*2-1)*humanize/2):0)));events.push({t,order:1,data:[0x99,note,v]},{t:t+60,order:0,data:[0x89,note,0]});};
  for(let bar=0;bar<bars;bar++)for(let step=0;step<steps;step++){const t=bar*barTicks+step*120;if(step%2===0)add(t,42,step%4===0?89:70);if(style==="thall"?step===Math.floor(steps/2):step%8===4)add(t,38,110);if(style==="djent"?step%8===0||step%8===3||step%8===6:style==="thall"?step%11===0||step%11===5:style==="groove"?step%8===0||step%8===7||step%8===2:step%4===0)add(t,36,step===0?116:103);}
  events.sort((a,b)=>a.t-b.t||a.order-b.order||a.data[1]-b.data[1]);const vlq=n=>{const a=[n&127];for(n>>>=7;n;n>>>=7)a.unshift((n&127)|128);return a;};
  const track=[0,255,81,3,tempo>>16&255,tempo>>8&255,tempo&255,0,255,88,4,numerator,Math.log2(denominator),24,8];let last=0;for(const e of events){track.push(...vlq(e.t-last),...e.data);last=e.t;}track.push(...vlq(total-last),255,47,0);
  const b=new ArrayBuffer(22+track.length),d=new DataView(b);word(d,0,"MThd");d.setUint32(4,6);d.setUint16(8,0);d.setUint16(10,1);d.setUint16(12,ppq);word(d,14,"MTrk");d.setUint32(18,track.length);new Uint8Array(b,22).set(track);
  return {buffer:b,bpm,bars,numerator,denominator,style,seed,humanize,ppq,notes:events.length/2,totalTicks:total,hits:events.filter(e=>e.data[0]===0x99).map(e=>({tick:e.t,note:e.data[1]}))};
 }
 function sessionDoctor(entries,expectedText=""){
  if(!Array.isArray(entries)||entries.length>20000)throw Error("Session inventory limited to 20,000 files.");
  const norm=s=>String(s).replace(/\\/g,"/").replace(/^\.\//,"").normalize("NFC"),valid=p=>p&&p.length<=2048&&!p.startsWith("/")&&!/^[A-Za-z]:/.test(p)&&!p.split("/").some(x=>x===".."||x==="."||!x)&&!p.includes("\0");
  const exact=new Map(),folded=new Map(),names=new Map(),invalid=[];
  for(const e of entries){const p=norm(e.path);if(!valid(p)||!Number.isSafeInteger(e.size)||e.size<0){invalid.push(p);continue;}if(exact.has(p))throw Error("Duplicate inventory path: "+p);exact.set(p,e.size);const k=p.toLowerCase();if(!folded.has(k))folded.set(k,[]);folded.get(k).push(p);const name=p.split("/").at(-1).toLowerCase();if(!names.has(name))names.set(name,[]);names.get(name).push(p);}
  const expected=String(expectedText).split(/\r?\n/).map(s=>norm(s.trim())).filter(s=>s&&!s.startsWith("#"));if(expected.length>20000)throw Error("Expected manifest limited to 20,000 paths.");
  const found=[],missing=[],caseMismatches=[],invalidExpected=[];for(const p of new Set(expected)){if(!valid(p)){invalidExpected.push(p);continue;}if(exact.has(p))found.push(p);else if(folded.has(p.toLowerCase()))caseMismatches.push({expected:p,candidates:folded.get(p.toLowerCase())});else missing.push(p);}
  return {fileCount:exact.size,audioFileCount:Array.from(exact.keys()).filter(p=>/\.(wav|aif|aiff|flac|mp3|ogg|m4a|caf|bwf)$/i.test(p)).length,totalBytes:Array.from(exact.values()).reduce((a,b)=>a+b,0),zeroByteFiles:Array.from(exact).filter(([,s])=>s===0).map(([p])=>p),found,missing,caseMismatches,invalidExpected,invalidInventory:invalid,duplicateBasenames:Array.from(names.values()).filter(a=>a.length>1),caseCollisions:Array.from(folded.values()).filter(a=>a.length>1),inventory:Array.from(exact,([path,size])=>({path,size})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)};
 }
 function zipStore(entries){
  if(!Array.isArray(entries)||entries.length<1||entries.length>64)throw Error("ZIP requires 1–64 output files.");
  const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
  const crc32=a=>{let c=0xffffffff;for(const x of a)c=table[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
  const seen=new Set(),items=entries.map(e=>{const name=String(e.name);if(!/^[A-Za-z0-9_.-]{1,120}$/.test(name)||name==="."||name===".."||seen.has(name.toLowerCase())||!(e.buffer instanceof ArrayBuffer))throw Error("Invalid ZIP entry.");seen.add(name.toLowerCase());return {name,data:new Uint8Array(e.buffer)};});
  const localLen=items.reduce((s,e)=>s+30+e.name.length+e.data.length,0),centralLen=items.reduce((s,e)=>s+46+e.name.length,0);if(localLen+centralLen+22>MAX_OUTPUT)throw Error("ZIP exceeds 64 MiB output limit.");
  const b=new ArrayBuffer(localLen+centralLen+22),d=new DataView(b),u=new Uint8Array(b);let p=0,c=localLen;
  for(const e of items){const n=e.name.length,len=e.data.length,crc=crc32(e.data);d.setUint32(p,0x04034b50,true);d.setUint16(p+4,20,true);d.setUint16(p+12,33,true);d.setUint32(p+14,crc,true);d.setUint32(p+18,len,true);d.setUint32(p+22,len,true);d.setUint16(p+26,n,true);word(d,p+30,e.name);u.set(e.data,p+30+n);d.setUint32(c,0x02014b50,true);d.setUint16(c+4,20,true);d.setUint16(c+6,20,true);d.setUint16(c+14,33,true);d.setUint32(c+16,crc,true);d.setUint32(c+20,len,true);d.setUint32(c+24,len,true);d.setUint16(c+28,n,true);d.setUint32(c+42,p,true);word(d,c+46,e.name);p+=30+n+len;c+=46+n;}
  d.setUint32(c,0x06054b50,true);d.setUint16(c+8,items.length,true);d.setUint16(c+10,items.length,true);d.setUint32(c+12,centralLen,true);d.setUint32(c+16,localLen,true);return b;
 }
function browserBench({rate=48000,block=128,channels=2,calls=300,warmup=30,workload="biquad"}={},clock=()=>performance.now()){
 if(![44100,48000,88200,96000,192000].includes(rate)||![32,64,128,256,512,1024,2048].includes(block)||![1,2].includes(channels)||!Number.isInteger(calls)||calls<1||calls>1000||!Number.isInteger(warmup)||warmup<0||warmup>100||!["gain","biquad","fft"].includes(workload))throw Error("Invalid browser benchmark settings.");
 const input=Array.from({length:channels},(_,c)=>Float64Array.from({length:block},(_,i)=>.2*Math.sin(2*Math.PI*110*i/rate+.1*c)+.05*Math.sin(2*Math.PI*997*i/rate)));
 const output=Array.from({length:channels},()=>new Float64Array(block)),im=Array.from({length:channels},()=>new Float64Array(block));
 const omega=2*Math.PI*1000/rate,alpha=Math.sin(omega)/(2*Math.SQRT1_2),cos=Math.cos(omega),a0=1+alpha,b0=(1-cos)/(2*a0),b1=2*b0,b2=b0,a1=-2*cos/a0,a2=(1-alpha)/a0,z1=new Float64Array(channels),z2=new Float64Array(channels);
 function process(){
  for(let c=0;c<channels;c++){
   const x=input[c],y=output[c];
   if(workload==="gain"){for(let i=0;i<block;i++)y[i]=x[i]*.75;}
   else if(workload==="biquad"){for(let i=0;i<block;i++){const v=b0*x[i]+z1[c];z1[c]=b1*x[i]-a1*v+z2[c];z2[c]=b2*x[i]-a2*v;y[i]=v;}}
   else{y.set(x);im[c].fill(0);audio.fft(y,im[c]);}
  }
 }
 let checksum=0;
 function check(){for(let c=0;c<channels;c++)for(let i=0;i<block;i++){const v=output[c][i],w=workload==="fft"?im[c][i]:0;if(!Number.isFinite(v)||!Number.isFinite(w))throw Error("Nonfinite benchmark output.");checksum+=Math.abs(v)+Math.abs(w);}}
 for(let i=0;i<warmup;i++){process();check();}
 checksum=0;
 const times=[];
 for(let i=0;i<calls;i++){const start=clock();process();const end=clock();if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)throw Error("Invalid benchmark clock.");times.push(end-start);check();}
 const sorted=times.slice().sort((a,b)=>a-b),percentile=p=>sorted[Math.max(0,Math.ceil(p*calls)-1)],mean=times.reduce((s,v)=>s+v,0)/calls,budget=1000*block/rate,median=calls%2?sorted[(calls-1)/2]:(sorted[calls/2-1]+sorted[calls/2])/2;
 return {kind:"browser-dsp",workload,sample_rate:rate,block_size:block,channels,calls,warmup_calls:warmup,budget_ms:budget,mean_ms:mean,median_ms:median,p95_ms:percentile(.95),p99_ms:percentile(.99),max_ms:sorted.at(-1),mean_budget_percent:100*mean/budget,p95_budget_percent:100*percentile(.95)/budget,calls_over_budget:times.filter(v=>v>budget).length,zero_duration_calls:times.filter(v=>v===0).length,output_checksum:checksum,note:"Synthetic JavaScript main-thread processing time only; not audio callback, native plugin, DAW CPU, or latency. Timer resolution, JIT and device load affect results."};
}
function readBenchReport(report){
 if(!report||typeof report!=="object"||Array.isArray(report))throw Error("Expected a PluginBench JSON object.");
 const out={kind:"imported-native-report",plugin:typeof report.plugin==="string"?cleanName(report.plugin).slice(0,180):"Unnamed effect"};
 const fields=["sample_rate","block_size","channels","calls","warmup_calls","budget_ms","mean_ms","median_ms","p95_ms","p99_ms","max_ms","mean_budget_percent","p95_budget_percent","calls_over_budget","input_frames","output_frames","nonfinite_output_calls"];
 for(const key of fields){const v=report[key];if(typeof v!=="number"||!Number.isFinite(v)||v<0)throw Error("Invalid report field: "+key);out[key]=v;}
 for(const k of ["sample_rate","block_size","channels","calls","warmup_calls","calls_over_budget","input_frames","output_frames","nonfinite_output_calls"])if(!Number.isSafeInteger(out[k]))throw Error("Invalid integer field: "+k);
 if(out.sample_rate<1||out.block_size<1||![1,2].includes(out.channels)||out.calls<1||out.budget_ms<=0||out.calls_over_budget>out.calls||out.nonfinite_output_calls>out.calls||out.median_ms>out.max_ms||out.median_ms>out.p95_ms||Math.abs(out.budget_ms-1000*out.block_size/out.sample_rate)>.01*out.budget_ms||out.p95_ms>out.p99_ms||out.p99_ms>out.max_ms||out.mean_ms>out.max_ms)throw Error("Inconsistent benchmark report.");
 out.note="Imported local report; provenance and native measurements have not been independently verified.";
 return out;
}
function restore(buffer,{mode="reduce-center",amount=1,noiseStart=0,noiseEnd=.5,maxReductionDb=18}={}){
 const w=open(buffer);
 if(w.frames*w.channels>15000000)throw Error("Restoration supports up to 15 million channel samples.");
 if(!["reduce-center","center-only","mid-side","denoise"].includes(mode)||!Number.isFinite(amount)||amount<0||amount>1||!Number.isFinite(maxReductionDb)||maxReductionDb<0||maxReductionDb>40)throw Error("Invalid restoration settings.");
 const outputs=[],add=(name,src)=>{const rendered=encode(src,"wav32f");outputs.push({name,buffer:rendered.buffer,outOfRangeSamples:rendered.outOfRangeSamples});};
 const src=(readAt,channels=w.channels)=>({sampleRate:w.sampleRate,frames:w.frames,channels,readAt});
 // Validate all input samples, including channels not selected for export.
 for(let i=0;i<w.frames;i++)for(let c=0;c<w.channels;c++)w.readAt(i,c);
 if(mode!=="denoise"){
  if(w.channels!==2)throw Error("Center reduction and mid/side require a stereo WAV. For mono voices use AI separation.");
  const mid=i=>(w.readAt(i,0)+w.readAt(i,1))/2,side=i=>(w.readAt(i,0)-w.readAt(i,1))/2;
  if(mode==="reduce-center")add("center-reduced",src((i,c)=>w.readAt(i,c)-amount*mid(i)));
  else if(mode==="center-only")add("center-content",src((i,c)=>mid(i)));
  else{add("mid-center",src((i,c)=>mid(i)));add("side-difference",src((i,c)=>c?-side(i):side(i)));}
  return {mode,amount,frames:w.frames,sampleRate:w.sampleRate,channels:w.channels,outputs,note:"Stereo matrix only. Center content includes any centered bass, drums, instruments and speech; off-center vocals may remain. These are not AI stems."};
 }
 if(!Number.isFinite(noiseStart)||!Number.isFinite(noiseEnd)||noiseStart<0||noiseEnd<=noiseStart||noiseEnd>w.frames/w.sampleRate)throw Error("Choose a noise-only region within the recording.");
 const start=Math.round(noiseStart*w.sampleRate),end=Math.min(w.frames,Math.round(noiseEnd*w.sampleRate)),n=1024,hop=n/2;
 if(end-start<n)throw Error("Noise reference must contain at least 1024 samples.");
 const window=Float64Array.from({length:n},(_,i)=>Math.sin(Math.PI*(i+.5)/n)),minimum=10**(-maxReductionDb/20),result=[];
 for(let c=0;c<w.channels;c++){
  const re=new Float64Array(n),im=new Float64Array(n),noise=new Float64Array(n),out=new Float32Array(w.frames);
  const profileWindows=Math.min(128,1+Math.floor((end-start-n)/hop));
  function transform(offset){im.fill(0);for(let k=0;k<n;k++){const i=offset+k;re[k]=(i>=0&&i<w.frames?w.readAt(i,c):0)*window[k];}audio.fft(re,im);}
  for(let p=0;p<profileWindows;p++){const offset=profileWindows===1?start:start+Math.round(p*(end-start-n)/(profileWindows-1));transform(offset);for(let k=0;k<n;k++)noise[k]+=(re[k]*re[k]+im[k]*im[k])/profileWindows;}
  for(let offset=-hop;offset<w.frames;offset+=hop){
   transform(offset);
   for(let k=0;k<=n/2;k++){
    const power=re[k]*re[k]+im[k]*im[k],gain=amount===0||maxReductionDb===0?1:Math.sqrt(Math.max(minimum*minimum,power>0?1-amount*noise[k]/power:minimum*minimum));
    re[k]*=gain;im[k]*=-gain;
    if(k>0&&k<n/2){re[n-k]*=gain;im[n-k]*=-gain;}
   }
   audio.fft(re,im);
   for(let k=0;k<n;k++){const i=offset+k;if(i>=0&&i<w.frames){out[i]+=re[k]/n*window[k];}}
  }
  result.push(out);
 }
 add("noise-reduced",src((i,c)=>result[c][i]));
 add("removed-residual",src((i,c)=>w.readAt(i,c)-result[c][i]));
 return {mode,amount,maxReductionDb,noiseStart,noiseEnd,frames:w.frames,sampleRate:w.sampleRate,channels:w.channels,outputs,note:"Stationary spectral noise subtraction. Select a noise-only region; speech, music or changing background noises in the reference can damage wanted audio. Residual is not an isolated background source."};
}
// Clicks and Crackle. Each block gets a linear-prediction model. A run of samples counts as a click when replacing it
// (least-squares interpolation through that model) removes far more prediction error than the sound just before, inside
// and just after it still has. A drum hit keeps its error afterwards, so it stays. Suspected clicks are left out when the
// model is estimated, because a click would otherwise bend the model that judges it.
function removeClicks(x,rate,crackle,sensitivity){
 const n=x.length,p=crackle?12:32,side=crackle?12:24,back=crackle?2:4,scale=Math.max(.3,Math.min(96000,rate)/44100),longest=crackle?Math.round(8*Math.max(1,rate/48000)):Math.max(8,Math.round(30*scale));
 // `longest` is about 0.7 ms up to 96 kHz. Above that it stays at 65 samples, or the work would take minutes.
 const N=2048,hop=N/2,far=side*4,margin=longest+p+far+back+2,floor=1e-5,suspect=.3,y=Float64Array.from(x);
 let power=0;for(let i=0;i<n;i++)power+=x[i]*x[i];
 // Clicks quieter than this, compared with the whole recording, need more evidence. Very quiet ones belong to Crackle.
 const loud=(crackle?.2:2.7)*Math.sqrt(power/n);
 // Evidence needed for a run of L samples: long runs can also be a voice pulse.
 const limit=Float64Array.from({length:longest},(_,i)=>{const L=(i+1)/Math.max(1,scale);return crackle?15+12.8/(1+Math.exp(2*(4-L)))+4*Math.max(0,L-7):10+18*(1-Math.exp(-L/5));});
 const win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*(i+.5)/N)),buf=new Float64Array(N),r=new Float64Array(p+1),a=new Float64Array(p+1),old=new Float64Array(p+1),ra=new Float64Array(p+1);
 const M=new Float64Array(longest*longest),q=new Float64Array(longest),d=new Float64Array(longest),size=hop+2*margin,F=new Float64Array(size),G=new Float64Array(size),S=new Float64Array(size+1),best=new Float64Array(Math.ceil(n/hop)).fill(Infinity);
 let model=y;
 // Returns the largest evidence that was left alone in this block.
 function block(s,level,suspects){
  const s1=Math.min(n,s+hop),base=s-margin,len=s1-s+2*margin,from=s+hop/2-N/2;let left=0;
  for(let i=0;i<N;i++){const j=from+i;buf[i]=j>=0&&j<n?model[j]*win[i]:0;}
  for(let k=0;k<=p;k++){let v=0;for(let i=k;i<N;i++)v+=buf[i]*buf[i-k];r[k]=v;}
  if(r[0]<1e-10)return 0;
  r[0]=r[0]*(1+1e-7)+1e-9;a.fill(0);a[0]=1;
  for(let i=1,e=r[0];i<=p;i++){let v=r[i];for(let j=1;j<i;j++)v+=a[j]*r[i-j];const k=-v/e;old.set(a);for(let j=1;j<i;j++)a[j]=old[j]+k*old[i-j];a[i]=k;e*=1-k*k;}
  for(let k=0;k<=p;k++){let v=0;for(let i=k;i<=p;i++)v+=a[i]*a[i-k];ra[k]=v;}
  // Cholesky factor of the interpolation matrix. Its top left corner serves every shorter run too.
  for(let i=0;i<longest;i++)for(let j=0;j<=i;j++){let v=i-j<=p?ra[i-j]:0;for(let k=0;k<j;k++)v-=M[i*longest+k]*M[j*longest+k];M[i*longest+j]=i===j?Math.sqrt(Math.max(v,1e-12)):v/M[j*longest+j];}
  // F: prediction error. G: error filtered backwards. S: running energy of F.
  const measure=(u,v)=>{for(let i=Math.max(0,u);i<Math.min(len,v);i++){const t=base+i;if(t<p||t>=n-p){F[i]=G[i]=0;continue;}let f=y[t],g=ra[0]*y[t];for(let k=1;k<=p;k++){f+=a[k]*y[t-k];g+=ra[k]*(y[t-k]+y[t+k]);}F[i]=f;G[i]=g;}for(let i=Math.max(0,u);i<len;i++)S[i+1]=S[i]+F[i]*F[i];};
  measure(0,len);
  // Error level over the four windows from u on: the second quietest, so that one other click nearby does not count.
  const around=u=>{let low=Infinity,second=Infinity;for(let k=0;k<4;k++,u+=side){const v=S[u+side]-S[u];if(v<low){second=low;low=v;}else if(v<second)second=v;}return second/side;};
  const sorted=Float64Array.from(F.subarray(margin,margin+s1-s),Math.abs).sort(),quiet=Math.max(floor,sorted[sorted.length>>1]/1.349);
  for(let i=margin;i<margin+s1-s;i++){
   if(Math.abs(F[i])<4*Math.max(quiet,Math.sqrt(Math.max(0,S[i]-S[i-side])/side)))continue;
   let score=0,A=0,L=0;
   for(let b=i-back;b<=i;b++){
    if(base+b<far+p)continue;
    const before=around(b-far);let gain=0;
    for(let m=0;m<longest&&base+b+m<n-far-p;m++){
     let v=G[b+m];for(let k=0;k<m;k++)v-=M[m*longest+k]*q[k];v/=M[m*longest+m];q[m]=v;gain+=v*v;
     const end=b+m+p+1,inside=(S[end]-S[b]-gain)/p,after=around(end),ratio=Math.sqrt(gain/Math.max(quiet*quiet,before,inside,after))/limit[m];
     if(ratio>score){score=ratio;A=b;L=m+1;}
    }
   }
   if(score<suspect)continue;
   for(let m=0;m<L;m++){let v=G[A+m];for(let k=0;k<m;k++)v-=M[m*longest+k]*q[k];q[m]=v/M[m*longest+m];}
   let peak=0;for(let m=L-1;m>=0;m--){let v=q[m];for(let k=m+1;k<L;k++)v-=M[k*longest+m]*d[k];d[m]=v/M[m*longest+m];peak=Math.max(peak,Math.abs(d[m]));}
   score*=Math.min(1,peak/loud)**(L>8?2:1);
   // A click returns to where the wave was; the edge of a square wave does not.
   let slope=0;for(let k=1;k<=side;k++)slope+=Math.abs(y[base+A-k]-y[base+A-k-1])+Math.abs(y[base+A+L+k]-y[base+A+L+k-1]);
   if(peak<1.2*(Math.abs(y[base+A+L]-y[base+A-1])-(L+1)*slope/side/2))continue;
   // Silence before and sound after: a drum machine hit or a tone starting, not a click.
   const loudness=(u,v)=>{let e=0;for(let t=Math.max(0,u);t<Math.min(n,v);t++)e+=y[t]*y[t];return Math.sqrt(e/(v-u));},start=base+A,last=Math.max(loudness(start-64,start),loudness(start-256,start)),next=loudness(start+L,start+L+64);
   if(next>3*last&&peak<(next>30*last?12:crackle?3:4)*next)continue;
   if(score<suspect||(crackle?L>5&&score<1.4:L>3)&&repeats(base+A,L))continue;
   if(score<level){left=Math.max(left,score);suspects.push({at:base+A,score,d:d.slice(0,L)});continue;}
   for(let m=0;m<L;m++)y[base+A+m]-=d[m];
   measure(A-p,A+L+p);i=Math.max(i,A+L-1);left=Infinity;
  }
  return left;
 }
 // Voice pulses come in trains: the same shape twice more within about 23 ms, evenly spaced, means it is no click.
 function repeats(at,L){
  const reach=Math.round(1000*scale),m=L+8,error=t=>{if(t<p||t>=n)return 0;let v=x[t];for(let k=1;k<=p;k++)v+=a[k]*x[t-k];return v;};
  const near=Float64Array.from({length:2*reach+m},(_,k)=>error(at-reach+k));let energy=0;const found=[];
  for(let k=0;k<m;k++)energy+=near[reach+k]**2;
  for(let u=0,top=0;u<2*reach;u++){
   if(Math.abs(u-reach)<m)continue;
   let v=0;for(let k=0;k<m;k++)v+=near[reach+k]*near[u+k];
   if(v<=.35*energy)continue;
   if(!found.length||u-reach-found.at(-1)>m){found.push(u-reach);top=v;}else if(v>top){found[found.length-1]=u-reach;top=v;}
  }
  const same=(u,v)=>Math.abs(u-v)<=2+.03*Math.abs(v);
  return found.some(u=>found.some(v=>v!==u&&(same(u,-v)||same(u,2*v))));
 }
 // Start strict and loosen one step per sensitivity, so a higher setting only ever adds repairs.
 for(let step=1;step<=Math.floor(sensitivity);step++){
  const level=1.08**(3-step);
  for(let pass=0;pass<3;pass++){
   const suspects=[];let changed=false;
   for(let b=0;b<best.length;b++){best[b]=block(b*hop,level,suspects);changed||=best[b]===Infinity;}
   suspects.sort((u,v)=>v.score-u.score);model=Float64Array.from(y);const used=new Uint8Array(n);
   for(const {at,d} of suspects){if(d.some((_,k)=>used[at+k]))continue;for(let k=0;k<d.length;k++){used[at+k]=1;model[at+k]-=d[k];}}
   if(pass&&!changed)break;
  }
 }
 return y;
}
// What brings a peak past full scale back under it. `subject` starts the sentence shown to the person.
function lowering(peak,subject){
 const gain=peak>1?8388607/8388608/peak:1,loweredDb=20*Math.log10(gain);
 return {gain,loweredDb,loweredNote:gain<1?subject+" lowered by "+(loweredDb>-.05?"less than 0.1":(-loweredDb).toFixed(1))+" dB so nothing goes over full scale.":""};
}
function repair(buffer,{mode="dehum",amount=1,mainsHz=60,harmonics=5,q=35,sensitivity=3,clipLevel=.98,clipMax=32,essThreshold=-24,essReduction=8,bandLow=500,bandHigh=4000,start=0,end=null,bandReduction=18,fit=false}={}){
 const w=open(buffer),rate=w.sampleRate,frames=w.frames,channels=w.channels;
 if(frames*channels>15000000)throw Error("Repair limit: 15 million channel samples (about 2m50s stereo at 44.1 kHz).");
 if(rate<8000||rate>192000||!["dehum","declick","decrackle","declip","deess","dialogue","tail","spectral-region"].includes(mode)||!Number.isFinite(amount)||amount<0||amount>1)throw Error("Invalid repair settings.");
 const inRange=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 if(mode==="dehum"&&(![50,60].includes(mainsHz)||!Number.isInteger(harmonics)||!inRange(harmonics,1,12)||!inRange(q,5,100)))throw Error("Invalid hum settings.");
 if(["declick","decrackle"].includes(mode)&&!inRange(sensitivity,1,8))throw Error("Sensitivity must be 1–8.");
 if(mode==="declip"&&(!inRange(clipLevel,.1,1)||!Number.isInteger(clipMax)||!inRange(clipMax,2,256)))throw Error("Invalid clipping settings.");
 if(mode==="deess"&&(!inRange(essThreshold,-60,0)||!inRange(essReduction,0,24)))throw Error("Invalid de-ess settings.");
 end=end===null?frames/rate:end;
 if(mode==="spectral-region"&&(!inRange(start,0,frames/rate)||!inRange(end,0,frames/rate)||end<=start||!inRange(bandLow,0,rate/2)||!inRange(bandHigh,0,rate/2)||bandHigh<=bandLow||!inRange(bandReduction,0,60)))throw Error("Select a valid time and frequency region within the source.");
 const source=Array.from({length:channels},(_,c)=>Float32Array.from({length:frames},(_,i)=>w.readAt(i,c)));
 let edits=0,skipped=0;
 const filt=(kind,hz,Q=.707,gain=0)=>{
  const x=2*Math.PI*hz/rate,co=Math.cos(x),al=Math.sin(x)/(2*Q),A=10**(gain/40);
  let b0,b1,b2,a0,a1,a2;
  if(kind==="notch"){b0=1;b1=-2*co;b2=1;a0=1+al;a1=-2*co;a2=1-al;}
  else if(kind==="highpass"){b0=(1+co)/2;b1=-(1+co);b2=b0;a0=1+al;a1=-2*co;a2=1-al;}
  else if(kind==="bandpass"){b0=al;b1=0;b2=-al;a0=1+al;a1=-2*co;a2=1-al;}
  else{b0=1+al*A;b1=-2*co;b2=1-al*A;a0=1+al/A;a1=-2*co;a2=1-al/A;}
  let z1=0,z2=0;return v=>{const y=b0/a0*v+z1;z1=b1/a0*v-a1/a0*y+z2;z2=b2/a0*v-a2/a0*y;return y;};
 };
 const notes={dehum:"Narrow notch cascade at mains frequency and harmonics; may affect musical content at those frequencies.",declick:"Finds clicks up to about 0.7 ms long (0.3 ms in files above 96 kHz) with a short prediction model and rebuilds them from the sound around them. Clicks hidden under loud, noisy sound can remain.",decrackle:"The same method tuned for many small, short ticks. Not a neural crackle remover; ticks under loud, noisy sound can remain.",declip:"Short, flat clipped runs interpolated with bounded cubic estimates; lost waveform is not recoverable exactly. Long or edge runs remain untouched.",deess:"Dynamic attenuation of a high-frequency band, not vocal-specific detection.",dialogue:"High-pass, presence EQ and gentle peak compression; enhances clarity, not dialogue isolation.",tail:"Envelope-driven downward expansion of quiet sections; can attenuate tails but is not blind dereverberation.", "spectral-region":"Time-frequency attenuation via overlap-add, with smooth edges. Other sources occupying the region are also attenuated."};
 const result=source.map(x=>{
  const y=new Float32Array(x);
  if(!amount)return y;
  if(mode==="dehum"){
   const fs=[];for(let k=1;k<=harmonics&&k*mainsHz<rate*.48;k++)fs.push(filt("notch",k*mainsHz,q));
   for(let i=0;i<frames;i++){let v=x[i];for(const h of fs)v=h(v);y[i]=x[i]+amount*(v-x[i]);}
  }else if(mode==="declick"||mode==="decrackle"){
   const fixed=removeClicks(x,rate,mode==="decrackle",sensitivity);
   // A rebuilt sample can overshoot. Hold it at full scale, or at the input's own peak if that is higher.
   let most=1;for(let i=0;i<frames;i++)most=Math.max(most,Math.abs(x[i]));
   for(let i=0;i<frames;i++)if(Math.fround(fixed[i])!==x[i]){y[i]=x[i]+amount*(Math.max(-most,Math.min(most,fixed[i]))-x[i]);edits++;}
  }else if(mode==="declip"){
   for(let i=0;i<frames;){
    if(Math.abs(x[i])<clipLevel){i++;continue;}
    const sign=Math.sign(x[i]),a=i;while(i<frames&&sign*x[i]>=clipLevel)i++;
    const b=i-1,len=b-a+1;
    if(len<2||len>clipMax||a<2||b+2>=frames||Math.abs(x[a-1])>=clipLevel||Math.abs(x[b+1])>=clipLevel){skipped++;continue;}
    const left=x[a-1],right=x[b+1],distance=len+1,d0=(left-x[a-2])*distance,d1=(x[b+2]-right)*distance;
    for(let j=a;j<=b;j++){
     const u=(j-a+1)/distance,u2=u*u,u3=u2*u,v=(2*u3-3*u2+1)*left+(u3-2*u2+u)*d0+(-2*u3+3*u2)*right+(u3-u2)*d1;
     const bound=Math.max(Math.abs(x[j]),Math.min(clipLevel*2,Math.max(clipLevel,sign*v))),estimate=sign*bound;
     y[j]=x[j]+amount*(estimate-x[j]);edits++;
    }
   }
  }else if(mode==="deess"){
   const h=filt("bandpass",Math.min(6500,rate*.38),1.1),threshold=10**(essThreshold/20),attack=Math.exp(-1/(rate*.002)),release=Math.exp(-1/(rate*.06));let env=0;
   for(let i=0;i<frames;i++){const band=h(x[i]),v=Math.abs(band),k=v>env?attack:release;env=k*env+(1-k)*v;const reduction=Math.min(essReduction,Math.max(0,20*Math.log10(Math.max(env,1e-12)/threshold)));y[i]=x[i]+amount*band*(10**(-reduction/20)-1);}
  }else if(mode==="dialogue"){
   const hp=filt("highpass",80),presence=filt("peak",Math.min(2600,rate*.32),.85,3),attack=Math.exp(-1/(rate*.005)),release=Math.exp(-1/(rate*.09));let env=0;
   for(let i=0;i<frames;i++){const v=presence(hp(x[i])),a=Math.abs(v),k=a>env?attack:release;env=k*env+(1-k)*a;const g=10**(-Math.min(9,Math.max(0,20*Math.log10(Math.max(env,1e-12)/.15))*.5)/20);y[i]=x[i]+amount*(v*g-x[i]);}
  }else if(mode==="tail"){
   const attack=Math.exp(-1/(rate*.003)),release=Math.exp(-1/(rate*.08));let env=0;
   for(let i=0;i<frames;i++){const a=Math.abs(x[i]),k=a>env?attack:release;env=k*env+(1-k)*a;const atten=Math.min(18,Math.max(0,20*Math.log10(.025/Math.max(env,1e-12))*.7));y[i]=x[i]*(1-amount+amount*10**(-atten/20));}
  }else{
   const n=2048,hop=n/2,win=Float64Array.from({length:n},(_,i)=>Math.sin(Math.PI*(i+.5)/n)),re=new Float64Array(n),im=new Float64Array(n),gain=1-amount*(1-10**(-bandReduction/20));y.fill(0);
   const edge=Math.max(.005,n/rate/2),df=rate/n;
   for(let off=-hop;off<frames;off+=hop){
    const center=(off+n/2)/rate,tw=Math.max(0,Math.min(1,(center-start)/edge,(end-center)/edge));
    im.fill(0);for(let k=0;k<n;k++){const i=off+k;re[k]=(i>=0&&i<frames?x[i]:0)*win[k];}audio.fft(re,im);
    for(let k=0;k<=n/2;k++){const hz=k*df,fw=Math.max(0,Math.min(1,(hz-bandLow)/df,(bandHigh-hz)/df)),g=1-tw*fw*(1-gain);re[k]*=g;im[k]*=-g;if(k>0&&k<n/2){re[n-k]*=g;im[n-k]*=-g;}}
    audio.fft(re,im);
    for(let k=0;k<n;k++){const i=off+k;if(i>=0&&i<frames)y[i]+=re[k]/n*win[k];}
   }
  }
  return y;
 });
 // Rebuilt peaks may pass full scale. With `fit`, both files are lowered by one amount, so they still add up.
 let peak=0;if(fit&&mode==="declip")for(let c=0;c<channels;c++)for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(result[c][i]),Math.abs(source[c][i]-result[c][i]));
 const {gain,loweredDb,loweredNote}=lowering(peak,"Both files were");
 const outputs=[];
 for(const [name,readAt] of [[mode+"-repaired",(i,c)=>result[c][i]*gain],["removed-residual",(i,c)=>(source[c][i]-result[c][i])*gain]]){
  const o=encode({sampleRate:rate,channels,frames,readAt},"wav32f");outputs.push({name,buffer:o.buffer,outOfRangeSamples:o.outOfRangeSamples});
 }
 return {mode,amount,frames,sampleRate:rate,channels,edits,skipped,outputs,loweredDb,loweredNote,note:notes[mode]+(loweredNote&&" "+loweredNote)};
}
function spectrogramPreview(buffer,{columns=160,rows=80}={}){
 const w=open(buffer);
 if(!Number.isInteger(columns)||columns<8||columns>240||!Number.isInteger(rows)||rows<16||rows>128||w.sampleRate<8000||w.sampleRate>192000)throw Error("Invalid spectrogram settings.");
 const n=1024,win=Float64Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n)),re=new Float64Array(n),im=new Float64Array(n),p=new Float64Array(n/2+1),pixels=new Uint8Array(columns*rows);
 for(let x=0;x<columns;x++){
  const center=Math.round(x*(w.frames-1)/(columns-1));p.fill(0);
  for(let c=0;c<w.channels;c++){im.fill(0);for(let i=0;i<n;i++){const j=center+i-n/2;re[i]=(j>=0&&j<w.frames?w.readAt(j,c):0)*win[i];}audio.fft(re,im);for(let k=0;k<=n/2;k++)p[k]+=(re[k]*re[k]+im[k]*im[k])/(w.channels*(n/4)**2);}
  for(let y=0;y<rows;y++){const lo=Math.floor(y*(n/2+1)/rows),hi=Math.max(lo+1,Math.floor((y+1)*(n/2+1)/rows));let power=0;for(let k=lo;k<hi;k++)power=Math.max(power,p[k]);const d=power>0?10*Math.log10(power):-100;pixels[(rows-1-y)*columns+x]=Math.round(255*Math.max(0,Math.min(1,(d+100)/100)));}
 }
 return {columns,rows,pixels,durationSeconds:w.frames/w.sampleRate,nyquistHz:w.sampleRate/2, note:"Sampled 1024-point FFT, linear frequency, approximate -100 to 0 dB display; not a full-resolution spectrogram."};
}
function floatWriter(frames,channels,sampleRate,maxBytes=256*1048576){
 const bytes=56+frames*channels*4;
 if(!Number.isSafeInteger(frames)||frames<1||![1,2].includes(channels)||!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>192000||!Number.isSafeInteger(maxBytes)||maxBytes<56||maxBytes>256*1048576||bytes>maxBytes)throw Error('Float WAV exceeds the permitted output size or format.');
 const header=new ArrayBuffer(56),h=new DataView(header),word=(p,s)=>{for(let i=0;i<s.length;i++)h.setUint8(p+i,s.charCodeAt(i));};
 word(0,'RIFF');h.setUint32(4,bytes-8,true);word(8,'WAVE');word(12,'fmt ');h.setUint32(16,16,true);h.setUint16(20,3,true);h.setUint16(22,channels,true);h.setUint32(24,sampleRate,true);h.setUint32(28,sampleRate*channels*4,true);h.setUint16(32,channels*4,true);h.setUint16(34,32,true);word(36,'fact');h.setUint32(40,4,true);h.setUint32(44,frames,true);word(48,'data');h.setUint32(52,bytes-56,true);
 const parts=[header],blockFrames=32768;let count=0,view=null,pos=0,outOfRangeSamples=0;
 function write(l,r){
  if(count>=frames)throw Error('WAV output contains too many frames.');
  if(count%blockFrames===0){const b=new ArrayBuffer(Math.min(blockFrames,frames-count)*channels*4);parts.push(b);view=new DataView(b);pos=0;}
  function put(x){if(!Number.isFinite(x)||Math.abs(x)>3.4028234663852886e38)throw Error('Nonfinite or overflowing WAV sample.');if(Math.abs(x)>1)outOfRangeSamples++;view.setFloat32(pos,x,true);pos+=4;}
  put(l);if(channels===2)put(r);count++;
 }
 function finish(){if(count!==frames)throw Error('WAV output frame count mismatch.');return {parts,bytes,frames,channels,sampleRate,format:'wav32f',outOfRangeSamples};}
 return {write,finish};
}
function packFloatWav(src,maxBytes=256*1048576){
 const w=floatWriter(src.frames,src.channels,src.sampleRate,maxBytes);
 for(let i=0;i<src.frames;i++)w.write(src.readAt(i,0),src.channels===2?src.readAt(i,1):0);
 return w.finish();
}
// Reads only the headers of a WAV, however large. Null when it is not a mono/stereo PCM or float WAV.
// File names end up in exported reports: drop control and text-direction characters.
const cleanName=name=>String(name).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'');
// Not every browser plays every WAV or AIFF. A 16-bit copy is made for listening then; downloads stay untouched.
function aiffSource(buffer){
 const d=new DataView(buffer),id=p=>String.fromCharCode(...new Uint8Array(buffer,p,4));
 if(buffer.byteLength<12||id(0)!=='FORM'||id(8)!=='AIFF')return null;
 let channels=0,frames=0,bits=0,sampleRate=0,data=0;
 for(let at=12;at+8<=buffer.byteLength;){
  const name=id(at),size=d.getUint32(at+4);
  if(name==='COMM'){channels=d.getUint16(at+8);frames=d.getUint32(at+10);bits=d.getUint16(at+14);sampleRate=Math.round(d.getUint32(at+18)*2**((d.getUint16(at+16)&0x7fff)-16383-31));}
  else if(name==='SSND')data=at+16+d.getUint32(at+8);
  at+=8+size+(size&1);
 }
 const width=bits/8;
 if(!data||channels<1||channels>2||!sampleRate||![2,3].includes(width)||data+frames*channels*width>buffer.byteLength)return null;
 return {frames,channels,sampleRate,readAt:(i,c)=>{const p=data+(i*channels+c)*width;return width===2?d.getInt16(p)/32768:(d.getInt16(p)*256+d.getUint8(p+2))/8388608;}};
}
async function pcm16Copy(blob){
 const bytes=await blob.arrayBuffer(),w=aiffSource(bytes)||audio.openWav(bytes,256*1048576),{frames,channels,sampleRate}=w,size=frames*channels*2,out=new DataView(new ArrayBuffer(44+size));
 const text=(at,s)=>{for(let i=0;i<s.length;i++)out.setUint8(at+i,s.charCodeAt(i));};
 text(0,'RIFF');out.setUint32(4,36+size,true);text(8,'WAVE');text(12,'fmt ');out.setUint32(16,16,true);out.setUint16(20,1,true);out.setUint16(22,channels,true);out.setUint32(24,sampleRate,true);out.setUint32(28,sampleRate*channels*2,true);out.setUint16(32,channels*2,true);out.setUint16(34,16,true);text(36,'data');out.setUint32(40,size,true);
 for(let i=0,p=44;i<frames;i++)for(let c=0;c<channels;c++,p+=2)out.setInt16(p,Math.round(Math.max(-1,Math.min(1,w.readAt(i,c)))*32767),true);
 return new Blob([out.buffer],{type:'audio/wav'});
}
const COPY_NOTE='This browser cannot play this file as it is, so the preview is a 16-bit copy. Download saves the real file.';
const NO_PREVIEW_NOTE='This browser cannot play this format. Download saves the file.';
// Swaps in the copy only if the player cannot open the original, and says so. With no file, only tidies up.
function previewFallback(player,blob){
 const mine=player.previewRun=(player.previewRun||0)+1;
 if(player.fallbackUrl){URL.revokeObjectURL(player.fallbackUrl);player.fallbackUrl=null;}
 player.copyNote?.remove();player.copyNote=null;player.onerror=null;
 if(!blob)return;
 player.preload='metadata';
 const say=text=>{if(typeof document==='undefined')return;const note=player.copyNote=document.createElement('small');note.className='preview-note';note.textContent=text;player.after(note);};
 player.onerror=async()=>{
  player.onerror=null;
  try{const url=URL.createObjectURL(await pcm16Copy(blob));if(mine!==player.previewRun)return URL.revokeObjectURL(url);player.fallbackUrl=url;player.src=url;say(COPY_NOTE);}
  catch{if(mine!==player.previewRun)return;say(NO_PREVIEW_NOTE);player.dispatchEvent(new Event('unplayable'));}
 };
}
// A result is played only when the visitor asks, and the player's own menu offers no second way to save it.
function previewButton(player){
 player.setAttribute('controlsList','nodownload');
 const button=document.createElement('button');button.type='button';button.className='preview-btn secondary';
 const face=()=>{button.textContent=player.paused?'Preview':'Pause';};
 button.addEventListener('click',()=>{if(!player.paused)return player.pause();for(const other of document.querySelectorAll('audio'))if(other!==player)other.pause();player.play().catch(()=>{button.textContent='Cannot play';});});
 player.addEventListener('play',face);player.addEventListener('pause',face);player.addEventListener('unplayable',()=>{button.disabled=true;});face();
 return button;
}
// One finished sound: Preview, then whatever saves it.
function resultActions(player,...saves){const row=document.createElement('div');row.className='result-actions';row.append(previewButton(player),...saves);return row;}
async function wavInfo(blob){
 const read=async(at,n)=>new DataView(await blob.slice(at,at+n).arrayBuffer()),id=(d,p)=>String.fromCharCode(d.getUint8(p),d.getUint8(p+1),d.getUint8(p+2),d.getUint8(p+3));
 const head=await read(0,12);if(head.byteLength<12||id(head,0)!=='RIFF'||id(head,8)!=='WAVE')return null;
 let at=12,fmt=null;
 for(let chunk=0;chunk<1000&&at+8<=blob.size;chunk++){
  const h=await read(at,8),name=id(h,0),len=h.getUint32(4,true);
  if(name==='fmt '){
   const f=await read(at+8,Math.min(len,40));if(f.byteLength<16)return null;
   const tag=f.getUint16(0,true);let code=tag;
   if(tag===65534){
    // Refuse foreign subtypes and packed bit depths. Some writers leave these fields zero, which is accepted.
    if(f.byteLength<40||f.getUint16(16,true)<22)return null;
    const valid=f.getUint16(18,true),tail=[0,0,16,0,128,0,0,170,0,56,155,113].map((v,i)=>[f.getUint8(28+i),v]);
    if(valid&&valid!==f.getUint16(14,true)||tail.some(([x,v])=>x!==v)&&tail.some(([x])=>x!==0))return null;
    code=f.getUint32(24,true);
   }
   fmt={float:code===3,code,channels:f.getUint16(2,true),rate:f.getUint32(4,true),blockAlign:f.getUint16(12,true),bits:f.getUint16(14,true)};
  }else if(name==='data'){
   if(!fmt)return null;
   const {code,channels,rate,blockAlign,bits,float}=fmt;
   if(![1,2].includes(channels)||rate<8000||rate>384000||blockAlign!==channels*bits/8||!(code===1&&[8,16,24,32].includes(bits)||code===3&&[32,64].includes(bits)))return null;
   const frames=Math.floor(Math.min(len,blob.size-at-8)/blockAlign);
   return frames>0?{channels,rate,bits,float,blockAlign,dataStart:at+8,frames,seconds:frames/rate}:null;
  }
  at+=8+len+len%2;
 }
 return null;
}
// Reads one sample of any WAV layout wavInfo accepts, as -1..1.
function sampleReader({bits,float}){
 return float?(bits===32?(d,p)=>d.getFloat32(p,true):(d,p)=>d.getFloat64(p,true))
  :bits===8?(d,p)=>(d.getUint8(p)-128)/128:bits===16?(d,p)=>d.getInt16(p,true)/32768
  :bits===24?(d,p)=>(d.getUint8(p)|d.getUint8(p+1)<<8|d.getInt8(p+2)<<16)/8388608:(d,p)=>d.getInt32(p,true)/2147483648;
}
// Converts a WAV of any size to a float WAV at toRate, holding only one block of the source at a time.
async function shrinkWav(blob,info,toRate,{onProgress=()=>{}}={}){
 const {channels,rate,bits,blockAlign,dataStart,frames}=info;
 if(info.seconds>600)throw Error('This recording is '+(info.seconds/60).toFixed(1)+' minutes; the limit is 10 minutes. Trim it and choose it again.');
 const total=Math.max(1,Math.round(frames*toRate/rate)),writer=floatWriter(total,channels,toRate),width=bits/8;
 const same=rate===toRate,radius=same?0:32,phases=256,cutoff=.94*Math.min(1,toRate/rate),table=[];
 if(!same)for(let p=0;p<phases;p++){
  const a=new Float64Array(radius*2);let sum=0;
  for(let k=0;k<a.length;k++){const x=k-radius+1-p/phases,s=cutoff*x;a[k]=Math.abs(x)<radius?cutoff*(s===0?1:Math.sin(Math.PI*s)/(Math.PI*s))*(.5+.5*Math.cos(Math.PI*x/radius)):0;sum+=a[k];}
  for(let k=0;k<a.length;k++)a[k]/=sum;table.push(a);
 }
 const sample=sampleReader(info);
 for(let start=0;start<total;start+=65536){
  onProgress(start,total);
  const end=Math.min(total,start+65536),first=Math.max(0,Math.floor(start*rate/toRate)-radius),last=Math.min(frames-1,Math.floor((end-1)*rate/toRate)+radius);
  const view=new DataView(await blob.slice(dataStart+first*blockAlign,dataStart+(last+1)*blockAlign).arrayBuffer()),count=last-first+1;
  const source=Array.from({length:channels},(_,c)=>{const x=new Float32Array(count);for(let i=0;i<count;i++){const v=sample(view,i*blockAlign+c*width);if(!Number.isFinite(v))throw Error('Nonfinite audio sample.');x[i]=v;}return x;});
  const value=(x,i)=>{
   if(same)return x[i-first];
   const at=i*rate/toRate,base=Math.floor(at),a=table[Math.min(phases-1,Math.floor((at-base)*phases))];let v=0;
   for(let k=0;k<a.length;k++){const j=base-radius+1+k-first;if(j>=0&&j<count)v+=x[j]*a[k];}
   return v;
  };
  for(let i=start;i<end;i++)writer.write(value(source[0],i),channels===2?value(source[1],i):0);
 }
 onProgress(total,total);
 return new Blob(writer.finish().parts,{type:'audio/wav'});
}
// Turns a whole WAV up or down so its loudest sample sits at targetDb. Reads in blocks; writes 24-bit at the source rate.
async function peakNormalize(blob,info,targetDb,{onProgress=()=>{},live=()=>true}={}){
 const {channels,rate,bits,blockAlign,dataStart,frames}=info,width=bits/8,sample=sampleReader(info),step=65536,len=frames*channels*3;
 if(!Number.isFinite(targetDb)||targetDb>0||targetDb< -60)throw Error('Normalization target must be -60 to 0 dBFS.');
 if(len+44>512*1048576)throw Error('The 24-bit result would exceed 512 MiB. Use a shorter selection or a lower sample rate.');
 const block=async start=>new DataView(await blob.slice(dataStart+start*blockAlign,dataStart+Math.min(frames,start+step)*blockAlign).arrayBuffer());
 let peak=0;
 for(let start=0;start<frames;start+=step){
  if(!live())return null;onProgress(start,2*frames);const view=await block(start);
  for(let p=0;p+width<=view.byteLength;p+=width)peak=Math.max(peak,Math.abs(finite(sample(view,p))));
 }
 if(peak<1e-9)throw Error('This recording is silent, so there is nothing to adjust.');
 const gain=10**(targetDb/20)/peak,header=new DataView(new ArrayBuffer(44)),parts=[header.buffer];
 word(header,0,'RIFF');header.setUint32(4,36+len+len%2,true);word(header,8,'WAVE');word(header,12,'fmt ');header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,channels,true);header.setUint32(24,rate,true);header.setUint32(28,rate*channels*3,true);header.setUint16(32,channels*3,true);header.setUint16(34,24,true);word(header,36,'data');header.setUint32(40,len,true);
 for(let start=0;start<frames;start+=step){
  if(!live())return null;onProgress(frames+start,2*frames);const view=await block(start),out=new Uint8Array(view.byteLength/width*3);
  for(let p=0,o=0;p+width<=view.byteLength;p+=width,o+=3){const v=Math.min(8388607,Math.max(-8388608,Math.round(sample(view,p)*gain*8388608)));out[o]=v;out[o+1]=v>>8;out[o+2]=v>>16;}
  parts.push(out);
 }
 if(len%2)parts.push(new Uint8Array(1));
 onProgress(2*frames,2*frames);
 return {blob:new Blob(parts,{type:'audio/wav'}),sourcePeakDbfs:20*Math.log10(peak),gainDb:20*Math.log10(gain)};
}
function longRestorePlan(frames,channels,sampleRate,mode){
 if(!Number.isSafeInteger(frames)||frames<1||![1,2].includes(channels)||!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>192000)throw Error('Full-song repair accepts mono/stereo WAV at 8–192 kHz.');
 if(!['denoise','reduce-center','center-only'].includes(mode))throw Error('Unknown full-song repair mode.');
 if(mode!=='denoise'&&channels!==2)throw Error('Stereo center processing requires stereo audio. Use AI speech or music separation for mono voices.');
 const seconds=frames/sampleRate,bytes=56+frames*channels*4,budget=256*1048576;
 if(seconds>600)throw Error('Recording is '+(seconds/60).toFixed(2)+' minutes; this method supports up to 10 minutes. Choose a shorter selection in Format Lab.');
 if(bytes>budget)throw Error('The full-resolution result would exceed 256 MiB. Choose a lower sample rate or shorter selection in Format Lab.');
 return {bytes,seconds,residual:mode==='denoise'&&2*bytes<=budget,budget};
}
// The quietest steady half second that sits well below the loud parts, or null when there is none.
function findNoiseRegion(read,frames,channels,rate){
 const step=Math.round(rate*.05),span=10,count=Math.floor(frames/step),silent=1e-10;
 const energy=Float64Array.from({length:count},(_,f)=>{let sum=0;for(let i=f*step;i<(f+1)*step;i++)for(let c=0;c<channels;c++){const v=read(i,c);sum+=v*v;}return sum/(step*channels);});
 const audible=energy.filter(e=>e>silent).sort();
 if(!audible.length)return null;
 const loud=audible[Math.floor(.9*(audible.length-1))];
 let best=null,quiet=loud/10**1.2; // at least 12 dB under the loud parts
 for(let f=0;f+span<=count;f++){
  let sum=0,low=Infinity,high=0;
  for(let k=f;k<f+span;k++){sum+=energy[k];low=Math.min(low,energy[k]);high=Math.max(high,energy[k]);}
  if(low>silent&&high<=low*4&&sum/span<=quiet){quiet=sum/span;best=f;} // steady within 6 dB
 }
 return best===null?null:{start:best*step/rate,end:(best+span)*step/rate};
}
function restoreLong(buffer,{mode='denoise',amount=1,noiseStart=0,noiseEnd=.5,noiseAuto=false,maxReductionDb=18,onProgress=()=>{}}={}){
 const w=audio.openWav(buffer,256*1048576),{frames,channels,sampleRate:rate}=w,plan=longRestorePlan(frames,channels,rate,mode);
 if(!Number.isFinite(amount)||amount<0||amount>1||!Number.isFinite(maxReductionDb)||maxReductionDb<0||maxReductionDb>40)throw Error('Invalid restoration settings.');
 const read=(i,c)=>{const v=w.readAt(i,c);if(!Number.isFinite(v))throw Error('Nonfinite source sample.');return v;};
 const main=floatWriter(frames,channels,rate),residual=plan.residual?floatWriter(frames,channels,rate):null;
 let name=mode==='reduce-center'?'center-reduced':mode==='center-only'?'center-content':'noise-reduced',note;
 if(mode!=='denoise'){
  for(let i=0;i<frames;i++){
   const l=read(i,0),r=read(i,1),mid=(l+r)/2;
   if(mode==='reduce-center')main.write(l-amount*mid,r-amount*mid);else main.write(mid,mid);
   if(i%65536===0)onProgress(i,frames);
  }
  note='Stereo matrix only. Centered instruments are also affected; off-center voices may remain. Not AI separation.';
 }else{
  if(noiseAuto){
   const found=findNoiseRegion(read,frames,channels,rate);
   if(!found)throw Error('No moment with only noise was found, so nothing was changed. For a song, press “Remove or isolate vocals” at the top. For hiss or fan noise, untick “Find the noise automatically” and enter a time range where only the noise is heard.');
   noiseStart=found.start;noiseEnd=found.end;
  }
  if(!Number.isFinite(noiseStart)||!Number.isFinite(noiseEnd)||noiseStart<0||noiseEnd<=noiseStart||noiseEnd>frames/rate)throw Error('Choose a noise-only region within the recording.');
  const n=1024,hop=n/2,start=Math.round(noiseStart*rate),end=Math.min(frames,Math.round(noiseEnd*rate));
  if(end-start<n)throw Error('Noise reference must contain at least 1024 samples.');
  const window=Float64Array.from({length:n},(_,i)=>Math.sin(Math.PI*(i+.5)/n)),minimum=10**(-maxReductionDb/20),profileWindows=Math.min(128,1+Math.floor((end-start-n)/hop));
  const states=Array.from({length:channels},()=>({re:new Float64Array(n),im:new Float64Array(n),noise:new Float64Array(n),tail:new Float32Array(hop),emit:new Float32Array(hop)}));
  function transform(s,c,offset){s.im.fill(0);for(let k=0;k<n;k++){const i=offset+k;s.re[k]=(i>=0&&i<frames?read(i,c):0)*window[k];}audio.fft(s.re,s.im);}
  for(let c=0;c<channels;c++){
   const s=states[c];
   for(let p=0;p<profileWindows;p++){const offset=profileWindows===1?start:start+Math.round(p*(end-start-n)/(profileWindows-1));transform(s,c,offset);for(let k=0;k<n;k++)s.noise[k]+=(s.re[k]*s.re[k]+s.im[k]*s.im[k])/profileWindows;}
  }
  // Each window contributes two half-windows. Keep only the previous overlap;
  // samples become final after the current window and are written once.
  for(let off=-hop;off<frames;off+=hop){
   for(let c=0;c<channels;c++){
    const s=states[c],{re,im,noise,tail,emit}=s;transform(s,c,off);
    for(let k=0;k<=n/2;k++){
     const power=re[k]*re[k]+im[k]*im[k],g=amount===0||maxReductionDb===0?1:Math.sqrt(Math.max(minimum*minimum,power>0?1-amount*noise[k]/power:minimum*minimum));
     re[k]*=g;im[k]*=-g;if(k>0&&k<n/2){re[n-k]*=g;im[n-k]*=-g;}
    }
    audio.fft(re,im);
    for(let k=0;k<hop;k++){emit[k]=tail[k]+re[k]/n*window[k];tail[k]=re[k+hop]/n*window[k+hop];}
   }
   if(off>=0){
    const count=Math.min(hop,frames-off);
    for(let k=0;k<count;k++){
     const l=states[0].emit[k],r=channels===2?states[1].emit[k]:0;main.write(l,r);
     if(residual)residual.write(read(off+k,0)-l,channels===2?read(off+k,1)-r:0);
    }
    if(off%(hop*128)===0)onProgress(off,frames);
   }
  }
  note='Stationary spectral noise subtraction with a shared noise profile across the full recording. Use a noise-only reference; wanted sound can be affected. '+(residual?'Removed residual is an estimate, not an isolated background source.':'Only cleaned audio is exported because both float WAVs would exceed the 256 MiB combined output budget.');
  note='Noise sample: '+noiseStart.toFixed(2)+'–'+noiseEnd.toFixed(2)+' s. '+note;
 }
 onProgress(frames,frames);
 const outputs=[{name,...main.finish()}];if(residual)outputs.push({name:'removed-residual',...residual.finish()});
 return {mode,frames,sampleRate:rate,channels,outputs,note};
}
 return {lowering,loudness,interpolatedPeak,convert,irLab,midiForge,sessionDoctor,zipStore,browserBench,readBenchReport,restore,repair,spectrogramPreview,encode,packFloatWav,wavInfo,sampleReader,shrinkWav,cleanName,pcm16Copy,previewFallback,previewButton,resultActions,COPY_NOTE,NO_PREVIEW_NOTE,peakNormalize,longRestorePlan,restoreLong,MAX_OUTPUT,MAX_IR,PEAK_LIMIT};
})(typeof module!=='undefined'&&module.exports?require('./analyzer.js'):root.TLAudio);if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLTools=api;})(typeof globalThis!=='undefined'?globalThis:this);
