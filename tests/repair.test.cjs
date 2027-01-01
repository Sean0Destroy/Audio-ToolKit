'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const a=require('../analyzer.js'),t=require('../tools.js');
function repairTests(test,assert,a,t){
 const wav=(x,rate=48000)=>t.encode({sampleRate:rate,frames:x.length,channels:1,readAt:i=>x[i]},"wav32f").buffer;
 const render=(x,opt,rate=48000)=>{const r=t.repair(wav(x,rate),opt);return {r,y:a.openWav(r.outputs[0].buffer),z:a.openWav(r.outputs[1].buffer)};};
 const close=(x,y,e=2e-6)=>assert.ok(Math.abs(x-y)<e,`${x} != ${y}`);
 test("zero-strength repair is transparent across every mode",()=>{const x=Array.from({length:480},(_,i)=>.2*Math.sin(i/10));for(const mode of ["dehum","declick","decrackle","declip","deess","dialogue","tail","spectral-region"]){const {y}=render(x,{mode,amount:0,end:.01});for(let i=0;i<x.length;i++)close(y.readAt(i,0),x[i]);}});
 test("dehum rejects 60 Hz while retaining 1 kHz",()=>{const n=48000,x=Array.from({length:n},(_,i)=>.1*Math.sin(2*Math.PI*60*i/48000)+.2*Math.sin(2*Math.PI*1000*i/48000)),{y}=render(x,{mode:"dehum",harmonics:5,q:25});let p=0,q=0;for(let i=24000;i<n;i++){p+=y.readAt(i,0)*Math.sin(2*Math.PI*60*i/48000);q+=y.readAt(i,0)*Math.sin(2*Math.PI*1000*i/48000);}assert.ok(Math.abs(p)<120);assert.ok(Math.abs(q)>2200);});
 test("isolated spike repaired and smooth signal retained",()=>{const x=Array.from({length:512},(_,i)=>.1*Math.sin(i*.04)),original=x[250];x[250]=.9;const {r,y}=render(x,{mode:"declick"});assert.ok(r.edits>=1);close(y.readAt(250,0),original,.002);close(y.readAt(200,0),x[200]);});
 test("short clipping plateau estimated, edges preserved",()=>{const x=[0,.3,.7,.98,.98,.98,.7,.3,0],{r,y}=render(x,{mode:"declip",clipLevel:.97});assert.equal(r.edits,3);assert.ok(y.readAt(4,0)>.98);close(y.readAt(1,0),.3);});
 test("long clipping plateau left alone",()=>{const x=[0,.5,...Array(100).fill(1),.5,0],{r,y}=render(x,{mode:"declip",clipMax:16});assert.equal(r.edits,0);assert.ok(r.skipped>0);close(y.readAt(30,0),1);});
 test("spectral region attenuates target tone and retains distant tone",()=>{const n=8192,rate=8192,x=Array.from({length:n},(_,i)=>.2*Math.sin(2*Math.PI*512*i/rate)+.2*Math.sin(2*Math.PI*2048*i/rate)),{y,z}=render(x,{mode:"spectral-region",start:.1,end:.9,bandLow:400,bandHigh:650,bandReduction:36},rate);let p=0,q=0;for(let i=3200;i<5000;i++){p+=y.readAt(i,0)*Math.sin(2*Math.PI*512*i/rate);q+=y.readAt(i,0)*Math.sin(2*Math.PI*2048*i/rate);close(y.readAt(i,0)+z.readAt(i,0),x[i]);}assert.ok(Math.abs(p)<30);assert.ok(Math.abs(q)>160);});
 test("invalid settings rejected",()=>{const b=wav([0,.1,0]);assert.throws(()=>t.repair(b,{mode:"dehum",mainsHz:55}),/Invalid hum/);assert.throws(()=>t.repair(b,{mode:"spectral-region",end:2}),/valid time/);});
 test("spectrogram has expected geometry and tone location",()=>{const rate=8192,n=4096,x=Array.from({length:n},(_,i)=>.5*Math.sin(2*Math.PI*1024*i/rate)),s=t.spectrogramPreview(wav(x,rate),{columns:16,rows:64});assert.equal(s.pixels.length,1024);assert.equal(s.nyquistHz,4096);let row=0,v=0;for(let i=0;i<s.rows;i++)if(s.pixels[i*s.columns+8]>v){v=s.pixels[i*s.columns+8];row=i;}assert.ok(Math.abs(row-47)<=1);assert.ok(v>200);});
 test("de-ess reduces strong high-band material",()=>{const x=Array.from({length:24000},(_,i)=>.5*Math.sin(2*Math.PI*6500*i/48000)),{y}=render(x,{mode:"deess",essThreshold:-30,essReduction:12});let p=0;for(let i=12000;i<x.length;i++)p+=y.readAt(i,0)**2;assert.ok(Math.sqrt(p/12000)<.2);});
 test("dialogue filter attenuates DC and tail mode attenuates quiet signal",()=>{const {y}=render(Array(12000).fill(.1),{mode:"dialogue"});assert.ok(Math.abs(y.readAt(11000,0))<.002);const q=render(Array(12000).fill(.002),{mode:"tail"}).y;assert.ok(Math.abs(q.readAt(11000,0))<.001);});
 // Clicks and Crackle on synthesized signals with fixed seeds.
 const random=(s=7)=>()=>(s=(s*16807)%2147483647)/2147483647,n=24000;
 const voice=()=>{const r=random();return Array.from({length:n},(_,i)=>{let v=(r()-.5)*.002;for(let k=1;k<=8;k++)v+=.12/k*Math.sin(2*Math.PI*180*k*i/48000+k);return v;});};
 const shapes={ring:(k,w)=>Math.exp(-3*k/w)*Math.cos(k*2.4),bump:(k,w)=>Math.sin(Math.PI*(k+1)/(w+1)),burst:(k,w,r)=>r()*2-1};
 const clicked=(clean,width,shape,level,every)=>{const x=clean.slice(),r=random(100+width),starts=[];for(let at=500;at<n-500;at+=every+Math.floor(r()*every/4)){const v=(r()<.5?-1:1)*level*(.5+r()/2);starts.push(at);for(let k=0;k<width;k++)x[at+k]+=v*shapes[shape](k,width,r);}return {x,starts};};
 for(const [mode,widths,level,every,found,less] of [["declick",[1,2,3,5,10,20],.45,3000,.9,10],["decrackle",[1,2,3,5],.06,480,.7,6]])
  test(`${mode} repairs clicks ${widths.join(", ")} samples wide in three shapes`,()=>{const clean=voice();for(const width of widths)for(const shape of Object.keys(shapes)){if(width===1&&shape!=="bump")continue;
   const {x,starts}=clicked(clean,width,shape,level,every),{y}=render(x,{mode});let hit=0,before=0,after=0;
   for(const at of starts)for(let k=0;k<width;k++)if(Math.abs(y.readAt(at+k,0)-x[at+k])>.002){hit++;break;}
   for(let i=0;i<n;i++){before+=(x[i]-clean[i])**2;after+=(y.readAt(i,0)-clean[i])**2;}
   assert.ok(hit>=found*starts.length,`${width} ${shape}: found ${hit} of ${starts.length}`);assert.ok(10*Math.log10(before/after)>=less,`${width} ${shape}: only ${(10*Math.log10(before/after)).toFixed(1)} dB better`);}});
 const untouched={
  "a sharp percussive hit":()=>{const r=random(11),x=Array.from({length:n},()=>(r()-.5)*2e-4);for(const [at,noise,body] of [[3000,.7,.3],[9000,.9,0],[15000,.25,.6]])for(let k=0;at+k<n;k++)x[at+k]+=noise*Math.exp(-k/700)*(r()*2-1)+body*Math.exp(-k/4000)*Math.cos(2*Math.PI*190*k/48000);return x;},
  "drum machine hits from silence":()=>Array.from({length:n},(_,i)=>{const t=i%8000,k=t-3000;return .8*Math.exp(-t/2000)*Math.sin(2*Math.PI*(50*t/48000+8*(1-Math.exp(-t/400))))+(k<0?0:.6*Math.exp(-k/90)*Math.sin(k*.22+1));}),
  "a rimshot from silence":()=>{const r=random(9);return Array.from({length:n},(_,i)=>{const t=i%9000;return .7*Math.exp(-t/90)*Math.sin(t*.22)+.3*Math.exp(-t/25)*(r()*2-1);});},
  "a square-wave edge":()=>Array.from({length:n},(_,i)=>i%480<240?.5:-.5),
  "a sibilant noise burst":()=>{const r=random(5);let last=0;return voice().map((v,i)=>{const w=r()*2-1,h=w-last,t=(i-8000)/6000;last=w;return v*.3+(t>0&&t<1?.2*Math.min(1,t*20,(1-t)*20)*h:0);});}};
 for(const [name,make] of Object.entries(untouched))test(`click tools leave ${name} untouched`,()=>{const x=make();for(const mode of ["declick","decrackle"]){const {r,y}=render(x,{mode});assert.equal(r.edits,0,mode);for(let i=0;i<n;i++)assert.equal(y.readAt(i,0),Math.fround(x[i]));}});
 test("higher sensitivity never finds fewer clicks",()=>{const {x}=clicked(voice(),3,"burst",.05,300);for(const mode of ["declick","decrackle"]){let last=[];for(let sensitivity=1;sensitivity<=8;sensitivity++){const {r,y}=render(x,{mode,sensitivity}),now=[];for(let i=0;i<n;i++)if(y.readAt(i,0)!==Math.fround(x[i]))now.push(i);const set=new Set(now);assert.ok(last.every(i=>set.has(i)),`${mode} ${sensitivity}`);assert.ok(r.edits>=last.length);last=now;}assert.ok(last.length>0,mode);}});
 test("click repair scales with strength and both outputs add up to the input",()=>{const {x}=clicked(voice(),5,"bump",.45,3000),full=render(x,{mode:"declick"}),half=render(x,{mode:"declick",amount:.5});assert.ok(full.r.edits>0);for(let i=0;i<n;i++){close(full.y.readAt(i,0)+full.z.readAt(i,0),x[i]);close(half.y.readAt(i,0),(x[i]+full.y.readAt(i,0))/2);}});
 test("clicks of 0.65 ms are found from 8 to 96 kHz, and of 0.3 ms up to 192 kHz",()=>{for(const rate of [8000,16000,44100,48000,96000,176400,192000]){
  const r=random(),count=rate,width=Math.round(rate*(rate>96000?.0003:.00065)),clean=Array.from({length:count},(_,i)=>{let v=(r()-.5)*.002;for(let k=1;k<=8;k++)v+=.06/k*Math.sin(2*Math.PI*180*k*i/rate+k);return v;});
  for(const shape of Object.keys(shapes)){const x=clean.slice(),starts=[],h=random(3);for(let at=Math.round(rate*.05);at<count*.95;at+=Math.round(rate*(.08+.02*h()))){const v=(h()<.5?-1:1)*(.25+.2*h());starts.push(at);
    for(let k=0;k<width;k++)x[at+k]+=v*(shape==="ring"?Math.exp(-3*k/width)*Math.cos(k*2.4*Math.min(1,44100/rate)):shapes[shape](k,width,h));}
   const {y}=render(x,{mode:"declick"},rate);let hit=0,before=0,after=0;
   for(const at of starts)for(let k=0;k<width;k++)if(Math.abs(y.readAt(at+k,0)-x[at+k])>.002){hit++;break;}
   for(let i=0;i<count;i++){before+=(x[i]-clean[i])**2;after+=(y.readAt(i,0)-clean[i])**2;}
   const gain=10*Math.log10(before/after);assert.ok(hit>=.9*starts.length&&gain>=10,`${rate} Hz ${shape}, ${width} samples: found ${hit} of ${starts.length}, ${gain.toFixed(1)} dB better`);}}});
 test("a repaired sample never passes the larger of the input peak and full scale",()=>{const x=Array.from({length:n},(_,i)=>1.08*Math.exp(-(((i-12000)/500)**2))*Math.cos((i-12000)*.02)+1e-4*Math.sin(i*1.7));for(let k=-4;k<=4;k++)x[12000+k]-=.9;
  const limit=Math.max(1,...x.map(Math.abs));for(const amount of [1,.5]){const {r,y}=render(x,{mode:"declick",amount});assert.ok(r.edits>0);for(let i=0;i<n;i++)assert.ok(Math.abs(y.readAt(i,0))<=Math.fround(limit),`${i}: ${y.readAt(i,0)} over ${limit}`);}});
 test("a click in one channel leaves the other channel exactly as it was",()=>{const clean=voice();for(const [mode,width,level,every] of [["declick",5,.45,3000],["decrackle",3,.06,480]])for(const side of [0,1]){const {x}=clicked(clean,width,"bump",level,every),pair=side?[clean,x]:[x,clean];
  const file=t.encode({sampleRate:48000,frames:n,channels:2,readAt:(i,c)=>pair[c][i]},"wav32f").buffer,r=t.repair(file,{mode}),y=a.openWav(r.outputs[0].buffer),alone=render(x,{mode});assert.ok(r.edits>0);assert.equal(r.edits,alone.r.edits);
  for(let i=0;i<n;i++){assert.equal(y.readAt(i,1-side),Math.fround(clean[i]));assert.equal(y.readAt(i,side),alone.y.readAt(i,0));}}});
 test("half strength repairs the same samples as full strength at every sensitivity",()=>{const {x}=clicked(voice(),3,"burst",.2,300);for(const mode of ["declick","decrackle"])for(let sensitivity=1;sensitivity<=8;sensitivity++){const full=render(x,{mode,sensitivity}),half=render(x,{mode,sensitivity,amount:.5});assert.ok(full.r.edits>0);assert.equal(half.r.edits,full.r.edits);for(let i=0;i<n;i++)close(half.y.readAt(i,0),(x[i]+full.y.readAt(i,0))/2);}});
}
repairTests(test,assert,a,t);
