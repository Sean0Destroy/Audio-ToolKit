/* QuickFlow: task-first homepage and the Remove vocals flow. All audio work is done by the existing local engines. */
(function(root){const F=(function flowFactory(){
 'use strict';
 const clock=s=>{s=Math.max(0,Math.floor(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
 const megabytes=b=>(b/1e6).toFixed(b<1e7?1:0)+' MB';
 // "My Song.mp3" + "instrumental" -> "My Song - instrumental.wav", safe on every desktop file system.
 function outputName(source,kind,ext='wav'){
  const T=typeof require==='function'?require('./tools.js'):globalThis.TLTools;
  const base=T.cleanName(source).replace(/\.[a-z0-9]{1,5}$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/^[\s.]+|[\s.]+$/g,'').slice(0,80).trim();
  return (base||'audio')+' - '+kind+'.'+ext;
 }
 function describe(info){return [clock(info.seconds),info.channels===1?'Mono':'Stereo',(info.rate/1000)+' kHz',info.bits+'-bit'+(info.float?' float':'')];}
 // Real peaks of a WAV of any size: one short read per bar, so a 600 MB file costs no more than a small one.
 async function peaks(blob,tools,bars=360,live=()=>true){
  const info=await tools.wavInfo(blob);if(!info||!info.frames)return null;
  const count=Math.min(bars,info.frames),out=new Float32Array(count),sample=tools.sampleReader(info),width=info.bits/8;
  for(let b=0;b<count;b++){
   if(!live())return null;
   const from=Math.floor(b*info.frames/count),n=Math.min(2048,Math.max(1,Math.floor((b+1)*info.frames/count)-from)),at=info.dataStart+from*info.blockAlign;
   const view=new DataView(await blob.slice(at,at+n*info.blockAlign).arrayBuffer());let top=0;
   for(let i=0;i+width<=view.byteLength;i+=width){const v=Math.abs(sample(view,i));if(v>top)top=v;}
   out[b]=Math.min(1,top);
  }
  return {peaks:out,info};
 }
 // What the working screen shows for one status report. A percentage appears only when the engine reported one.
 function progressView(m){
  const known=m.max>0&&Number.isFinite(m.progress),ratio=known?Math.min(1,m.progress/m.max):null,step={prepare:0,model:1,separate:2}[m.stage]??0;
  let detail='';
  if(step===1)detail=known?megabytes(m.progress)+' of '+megabytes(m.max):/verif|integrity/i.test(m.message)?'Checking the download':/initializ/i.test(m.message)?'Starting the model':/reusing/i.test(m.message)?'Already loaded':/runtime/i.test(m.message)?'Loading the runtime':'Connecting';
  else if(step===2&&known)detail=m.progress+' of '+m.max+(m.max===1?' part done':' parts done');
  return {step,ratio,percent:known?Math.floor(ratio*100):null,detail,caption:known?(step===1?'downloaded':step===2?'separated':'converted'):''};
 }
 // The words on each task's screen. The engines they call are in flowPage below.
 const model=(mb,thing)=>['Allow the model download (about '+mb+' MB)','The AI model comes from Hugging Face and its engine from jsDelivr. Your '+thing+' is not sent anywhere.'];
 const CONVERTER=['Allow the converter download (about 10 MB)','FFmpeg, from jsDelivr. Your file is converted on your device and not sent anywhere.'];
 const TASKS={
  trim:{name:'Trim audio',advanced:['editor.html','Advanced'],screen:true},
  'remove-vocals':{name:'Remove vocals',
   best:{label:'Best quality (experimental)',text:'A larger AI model. Cleaner than Fast in our small test (test mixes, one Windows computer). For a desktop computer with a graphics chip and plenty of memory. 464 MB download.',
    consent:['Allow the Best quality download (about 470 MB)',['Runs on your graphics chip.','In our test, on one Windows computer with one 2-minute song, Chrome used up to 7.7 GB of memory (5.9 GB in use at once) and 3.6 GB of graphics memory.','On our test Mac a 3:12 song took 1 minute 32, download included. Your computer may take much longer.','Tick “Keep the model” below to avoid downloading it again, if there is room.','The AI model (464 MB, by Kimberley Jensen, MIT; ONNX by audiojs) comes from Hugging Face and its engine from jsDelivr. Your song is not sent anywhere.'].join('\n')]},intro:'Turn a song into an instrumental, or keep only the voice.',noun:'song',legend:'What do you want to keep?',
   choices:[['instrumental','The music','An instrumental without the vocals.','Remove vocals','Your instrumental is ready'],['vocals','The vocals','Only the voice, without the music.','Keep only the vocals','Your vocal track is ready'],['both','Both, as two files','One instrumental and one vocal track.','Split vocals and music','Your two tracks are ready']],
   consent:()=>model(166,'song'),cache:true,steps:()=>['Read your song','Load the separation model','Separate the vocals'],advanced:['stem-separator.html','Advanced'],
   fine:'Fast and Fastest run on your processor: on our test Mac that took about twice the length of the song. Best on a computer: phones can run out of memory.',note:'AI separation is an estimate. Traces of the vocal or small artifacts can remain, so listen before you use it.'},
  separate:{name:'Separate instruments',
   best:{label:'Best quality (experimental)',only:'4',text:'Four parts only. Each part gets its own fine-tuned model (HTDemucs FT): about four times longer.',
    consent:['Allow the Best quality download (about 660 MB)','Four HTDemucs FT models (Meta; ONNX by StemSplitio, MIT) from Hugging Face and their engine from jsDelivr. Your song is not sent anywhere.']},intro:'Split a song into its parts: vocals, drums, bass and more.',noun:'song',legend:'How many parts?',
   choices:[['4','Four parts','Vocals, drums, bass and everything else.','Separate into 4 parts','Your four parts are ready'],['6','Six parts','Also pulls out guitar and piano. Piano is the weakest.','Separate into 6 parts','Your six parts are ready']],
   consent:c=>model(c==='6'?136:166,'song'),cache:true,steps:()=>['Read your song','Load the separation model','Separate the parts'],advanced:['stem-separator.html','Advanced'],
   fine:'Runs on your processor, which takes longer than the song itself. Long songs are saved as 16-bit so the files fit. Best on a computer: phones can run out of memory.',note:'AI separation is an estimate. Parts can bleed into each other, so listen before you use them.'},
  clean:{name:'Clean up audio',intro:'Reduce hiss, hum and fan noise, or clean up speech.',noun:'recording',legend:'What needs cleaning?',
   choices:[['steady','Steady noise','Hiss, hum or a fan. Nothing to download.','Reduce the noise','Your cleaned audio is ready'],['speech','A spoken recording','AI noise removal for voice. Not for music.','Clean up the speech','Your cleaned speech is ready'],['dpdfnet','A spoken recording, newer model (experimental)','DPDFNet, a newer model. It scored higher than the one above in our one synthetic test.','Clean up the speech','Your cleaned speech is ready'],['restore','Rebuild a damaged voice (experimental)','For muffled or echoing speech. It re-creates the voice, so it can change how someone sounds.','Rebuild the voice','Your rebuilt audio is ready']],
   consent:c=>c==='speech'?['Allow the speech engine download (about 11 MB)','From jsDelivr. Your recording is not sent anywhere.']:c==='dpdfnet'?['Allow the speech model download (about 26 MB)','DPDFNet by Ceva-IP (Apache-2.0) from Hugging Face and its engine from jsDelivr. Your recording is not sent anywhere.']:c==='restore'?['Allow the restoration model download (about 425 MB)','VoiceFixer by Haohe Liu (CC BY 4.0, doi:10.5281/zenodo.5600188; exported to ONNX by stellars) from Hugging Face, and its engine from jsDelivr. Mono, up to 3 minutes, desktop only. Your recording is not sent anywhere.']:null,
   steps:c=>c==='restore'?['Read your recording','Load the restoration model','Rebuild the voice']:c==='speech'||c==='dpdfnet'?['Read your recording','Load the speech engine','Clean the speech']:['Read your recording','Find and reduce the noise'],advanced:['#quick-clean','More options'],
   fine:'Best on a computer for long recordings.',note:'Noise reduction can also affect sound you want to keep, so compare it with the original.'},
  levels:{name:'Improve levels',intro:'Turn a whole recording up or down to a set peak level.',noun:'recording',legend:'How high should the loudest peak be?',
   choices:[['-1','-1 dBFS','As loud as is sensible without touching full scale.','Set the peak level','Your adjusted audio is ready'],['-3','-3 dBFS','Leaves a little more headroom.','Set the peak level','Your adjusted audio is ready'],['-6','-6 dBFS','Headroom for further mixing.','Set the peak level','Your adjusted audio is ready']],
   consent:()=>null,steps:()=>['Read your recording','Set the level'],advanced:['#tools','Batch tools'],
   fine:'This sets the peak level. It is not a loudness (LUFS) master.',note:'Quiet and loud parts keep the same balance. Only the overall level changed.'},
  video:{name:'Audio from video',intro:'Take the sound out of a video.',noun:'video',legend:'Save the sound as',compact:true,
   choices:[['original','Original','No quality loss'],['m4a','M4A','AAC 256 kbps'],['mp3','MP3','320 kbps'],['wav16','WAV','16-bit, for editing']].map(([v,n,d])=>[v,n,d,'Get the audio','Your audio is ready']),
   consent:()=>CONVERTER,steps:()=>['Load the converter','Take out the sound'],advanced:['media-lab.html','Advanced'],
   fine:'Videos up to 4 GB; the video is not changed or uploaded. The audio can be up to 256 MB: about 25 minutes as WAV, far longer as MP3 or Original.',note:'Only the first sound track is taken. Tags are not copied.'},
  convert:{name:'Convert audio',intro:'Change an audio file to another format.',noun:'file',legend:'Convert to',compact:true,
   choices:[['wav24','WAV 24-bit','Lossless'],['wav16','WAV 16-bit','Lossless'],['flac','FLAC','Lossless, smaller'],['mp3','MP3','320 kbps'],['m4a','M4A','AAC 256 kbps'],['aiff24','AIFF 24-bit','Lossless'],['ogg','OGG','Vorbis']].map(([v,n,d])=>[v,n,d,'Convert to '+n,'Your '+n+' file is ready']),
   consent:()=>CONVERTER,steps:()=>['Load the converter','Convert your file'],advanced:['media-lab.html','Advanced'],
   fine:'Up to 128 MB and 10 minutes. In stereo, MP3, M4A and OGG fit about 6 minutes, 24-bit and FLAC about 8.',note:'Tags and artwork are not copied. MP3, M4A and OGG lose some quality.'},
  repair:{name:'Repair audio',intro:'Fix mains hum, clicks, crackle or clipped peaks.',noun:'clip',legend:'What is wrong with it?',
   choices:[['hum60','Mains hum, 60 Hz','The Americas and some of Asia.'],['hum50','Mains hum, 50 Hz','Europe and most other places.'],['declick','Clicks','Short clicks and pops, up to about 0.7 ms (0.3 ms in files above 96 kHz).'],['decrackle','Crackle','Many small ticks, as on vinyl.'],['declip','Clipped peaks','Short flat tops from recording too hot.']].map(([v,n,d])=>[v,n,d,'Repair it','Your repaired audio is ready']),
   consent:()=>null,steps:()=>['Read your clip','Repair it'],advanced:['restoration-studio.html','Advanced'],
   fine:'For short clips: up to about 2 minutes 50 seconds of stereo. Click and crackle repair can take a minute or more on long or high-rate files.',note:'Automatic repair can mistake sharp notes for clicks, and cannot recover lost detail exactly. Listen before you use it.'}
 };
 const REPAIR_SAMPLES=15000000,REPAIR_LIMIT='Repair works on short clips, up to about 2 minutes 50 seconds of stereo. ';
 // The converter's own envelope (formats.js): decoded size at the output rate must stay under 128 MiB.
 function convertSeconds(choice,{rate,channels}){const lossy=['mp3','m4a','ogg'].includes(choice),width={wav16:2,wav24:3,aiff24:3,flac:3}[choice]||4,out=lossy&&rate!==44100&&rate!==48000?48000:rate;return (128*1048576-65536)/(out*channels*width);}
 // Why a picked file cannot work for this task. Empty when it is fine.
 function problem(key,{size,seconds=null,info=null},choice,quick){
  // A video is only read for its sound, so the length limit of the audio tools does not apply.
  if(key==='video')return size>4096*1048576?'Videos up to 4 GB can be read; this one is '+(size/1073741824).toFixed(1)+' GB.':'';
  if(seconds>600)return quick.tooLong(seconds);
  if(key==='convert'){
   if(size>128*1048576)return 'The converter takes files up to 128 MB; this one is '+Math.ceil(size/1048576)+' MB.';
   const fits=info&&convertSeconds(choice,info);
   return fits&&info.seconds>fits?'This format fits about '+clock(fits)+' of this recording; it is '+clock(info.seconds)+'. Choose WAV 16-bit, or trim it.':'';
  }
  if(key==='separate'&&choice==='6'&&seconds>500)return 'Six parts fits recordings up to 8 minutes 20 seconds. Choose four parts, or trim the song.';
  if(key==='repair'&&info&&info.seconds*info.channels*Math.min(info.rate,size>64*1048576?44100:info.rate)>REPAIR_SAMPLES)return REPAIR_LIMIT+'This one is '+clock(info.seconds)+'. Trim it, or select a shorter part.';
  if(key==='repair'&&!info&&seconds>REPAIR_SAMPLES/44100)return REPAIR_LIMIT+'This one is '+clock(seconds)+'. Trim it, or select a shorter part.';
  return quick.pickProblem({size},info);
 }
 return {clock,megabytes,outputName,describe,peaks,progressView,TASKS,problem,convertSeconds};
})();if(typeof module!=='undefined'&&module.exports)module.exports=F;else{root.TLFlow=F;(function flowPage(F,Q,T){
 'use strict';
 const {clock,TASKS}=F,S=root.TLStemRun,$=id=>document.getElementById(id),calm=matchMedia('(prefers-reduced-motion: reduce)').matches,MiB=1048576;
 const PARTS={vocals:'Vocals',instrumental:'Instrumental',drums:'Drums',bass:'Bass',other:'Everything else',guitar:'Guitar',piano:'Piano'};
 let decks=[],latest=null;
 const engine=S.create({make:()=>new Worker('stem-worker.js')});
 const flows={};

 /* ---- Waveform player ---- */
 function paint(canvas,data,done,tone){
  const w=canvas.clientWidth,h=canvas.clientHeight,k=devicePixelRatio||1;if(!w||!h)return;
  if(canvas.width!==Math.round(w*k)||canvas.height!==Math.round(h*k)){canvas.width=Math.round(w*k);canvas.height=Math.round(h*k);}
  const c=canvas.getContext('2d');c.setTransform(k,0,0,k,0,0);c.clearRect(0,0,w,h);
  const colors=tone==='source'?['#55656f','#dfe8ec']:['#2c7377','#72e5e7'];
  if(!data){c.fillStyle='#30434d';c.fillRect(0,h/2-1,w,2);c.fillStyle=colors[1];c.fillRect(0,h/2-1,w*done,2);return;}
  const bars=Math.floor(w/3);
  for(let i=0;i<bars;i++){
   const a=Math.floor(i*data.length/bars),b=Math.max(a+1,Math.floor((i+1)*data.length/bars));let v=0;for(let j=a;j<b;j++)v=Math.max(v,data[j]);
   const size=Math.max(2,v*(h-4));c.fillStyle=(i+.5)/bars<=done?colors[1]:colors[0];c.fillRect(i*3,(h-size)/2,2,size);
  }
 }
 const sizes=new ResizeObserver(list=>{for(const x of list)x.target.repaint?.();});
 const ICON={play:'M8 5.2v13.6L19 12z',pause:'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z'};
 function deck({title,url,tone,data=null,seconds=0}){
  const el=document.createElement('div');el.className='deck '+tone;
  const button=document.createElement('button');button.type='button';button.className='deck-play';
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.append(path);const word=document.createElement('span');word.className='deck-word';button.append(svg,word);
  const name=document.createElement('strong');name.textContent=title;const time=document.createElement('span');time.className='deck-time';
  const wave=document.createElement('div');wave.className='deck-wave';const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');
  const seek=document.createElement('input');seek.type='range';seek.min=0;seek.max=1000;seek.value=0;seek.setAttribute('aria-label','Position in '+title);wave.append(canvas,seek);
  const audio=document.createElement('audio');audio.preload='metadata';audio.volume=.7;audio.src=url;
  el.append(button,name,time,wave,audio);
  const length=()=>Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:seconds;
  const draw=()=>{const n=length(),at=n?audio.currentTime/n:0;paint(canvas,data,at,tone);if(document.activeElement!==seek||!audio.paused)seek.value=Math.round(at*1000);seek.setAttribute('aria-valuetext',clock(audio.currentTime)+' of '+clock(n));time.textContent=audio.currentTime>0?clock(audio.currentTime)+' / '+clock(n):n?clock(n):'';};
  const face=()=>{path.setAttribute('d',audio.paused?ICON.play:ICON.pause);word.textContent=audio.paused?'Preview':'Pause';button.setAttribute('aria-label',word.textContent+' '+title);};
  let frame=0;const loop=()=>{draw();if(!audio.paused)frame=requestAnimationFrame(loop);};
  button.addEventListener('click',()=>{if(audio.paused){for(const d of decks)if(d!==api)d.audio.pause();audio.play().catch(()=>{});}else audio.pause();});
  audio.addEventListener('play',()=>{face();cancelAnimationFrame(frame);loop();});audio.addEventListener('pause',()=>{face();draw();});
  audio.addEventListener('loadedmetadata',draw);audio.addEventListener('seeked',draw);
  audio.addEventListener('error',()=>{button.disabled=seek.disabled=true;el.classList.add('silent');time.textContent=seconds?clock(seconds):'';button.setAttribute('aria-label','This browser cannot preview '+title);api.failed?.();});
  seek.addEventListener('input',()=>{const n=length();if(n)audio.currentTime=seek.value/1000*n;draw();});
  canvas.repaint=draw;sizes.observe(canvas);face();draw();
  const api={el,audio,setData(d,s){data=d;if(s)seconds=s;draw();},use(other){audio.src=other;button.disabled=seek.disabled=false;el.classList.remove('silent');face();draw();},note(text){const p=document.createElement('small');p.className='preview-note';p.textContent=text;el.append(p);},drop(){audio.pause();audio.removeAttribute('src');audio.load();sizes.unobserve(canvas);el.remove();decks=decks.filter(d=>d!==api);}};
  decks.push(api);return api;
 }

 /* ---- The engines, one per task. Each returns what to show, or null when cancelled. ---- */
 const ask=(job,worker,message,onStatus)=>new Promise((resolve,reject)=>{
  worker.onerror=e=>reject(Error((e.message||'The engine stopped, often because memory ran out')+'. Close other tabs or try a shorter file.'));
  worker.onmessage=e=>{const m=e.data;if(!job.live())return;if(m.type==='status')onStatus(m);else if(m.type==='error')reject(Error(m.message));else if(m.type==='done'){if(m.outputs?.length)resolve(m);else reject(Error(m.report?.files?.[0]?.error||'The engine returned no audio.'));}};
  worker.postMessage(message);
 });
 // Turn the picked file into a WAV the engine can read.
 const read=(job,plan)=>job.peek(Q.workingFile(job.file,plan,{tools:T,decode:Q.browserDecoder(),live:job.live,
  status:t=>job.show({step:0,detail:/^Decoding/.test(t)?'Decoding':/^Converting/.test(t)?'Converting to WAV':''}),
  progress:(i,n)=>job.show({step:0,ratio:i/n,caption:'converted'}),
  convert:job.converter?f=>Q.convertToWav(f,{started:w=>job.hold(w),status:t=>job.show({step:0,detail:/^Loading/.test(t)?'Downloading the converter':'Converting to WAV'})}).catch(e=>{throw Error('The converter could not read this file. '+(/Codec operation failed/.test(e.message)?'It may be damaged, or not be audio.':e.message));}):null}));
 const local=decodeRate=>({engine:'dsp',limit:256*MiB,maxSeconds:600,decodeRate});
 const header=async blob=>{const info=await T.wavInfo(blob);if(!info)throw Error('This WAV uses a layout that cannot be read here. Export it as a 16- or 24-bit WAV and try again.');return info;};

 async function separate(job,plan){
  Q.checkEngine(plan);const working=await read(job,plan);if(!working)return null;
  const options={...plan.options};
  if(options.mode==='stems'&&((await header(working)).seconds*44100*6+4096)*options.rows>options.budgetMiB*MiB)options.format='pcm16';
  if(!job.live())return null;
  const shown=s=>job.show({...F.progressView(s),device:s.device,left:s.left,notice:s.notice});
  let m;
  if(job.speed==='best'&&options.model==='vocals'){
   // Graphics chip only, in its own worker, which is ended (freeing its memory) when the job stops.
   const blocked=await S.bestBlocker();if(!job.live())return null;if(blocked)throw Error(blocked);
   m={...await ask(job,job.hold(new Worker('roformer-worker.js')),{type:'run',audioFile:working,mode:options.mode,useCache:options.useCache},shown),device:'gpu'};
  }else{
   job.separating();
   const bag=job.speed==='best'?{model:'ft4',rows:4}:{};
   m=await engine.run({type:'run',audioFile:working,...options,...bag,provider:'cpu',fast:job.speed==='fastest'},shown);
  }
  if(!job.live())return null;
  const order=['instrumental','vocals','drums','bass','guitar','piano','other'];
  return {device:m.device,message:[m.fellBack?'The graphics chip did not work, so your processor did the separation.':m.meta?.warning,m.meta?.loweredDb&&S.loweredNote(m.meta.loweredDb,m.outputs.length)].filter(Boolean).join(' '),items:[...m.outputs].sort((a,b)=>order.indexOf(a.name)-order.indexOf(b.name)).map(x=>({kind:x.name,title:PARTS[x.name]||x.name,blob:x.blob,clipped:x.clippedSamples}))};
 }
 const ENGINES={
  'remove-vocals':job=>separate(job,Q.plan({task:'voice',method:job.choice,consent:true,cache:job.cache})),
  separate:job=>separate(job,Q.plan({task:'stems',method:job.choice,consent:true,cache:job.cache})),
  async clean(job){
   if(job.choice==='speech'){
    const plan=Q.plan({task:'noise',method:'speech',consent:true});Q.checkEngine(plan);
    const working=await read(job,plan);if(!working)return null;
    const m=await ask(job,job.hold(new Worker(plan.script)),{type:'run',file:working},s=>job.show(s.max>0?{step:2,ratio:s.progress/s.max,caption:'cleaned'}:/Download/.test(s.message)?{step:1,detail:'Downloading'}:{step:0}));
    return {items:[{kind:'cleaned',title:'Cleaned speech',blob:m.outputs[0].blob}]};
   }
   if(job.choice==='dpdfnet'){
    const plan=Q.plan({task:'noise',method:'speech',consent:true});Q.checkEngine(plan);
    const working=await read(job,plan);if(!working)return null;
    const m=await ask(job,job.hold(new Worker('dpdfnet-worker.js')),{type:'run',file:working},s=>job.show(s.max>0?{step:2,ratio:s.progress/s.max,caption:'cleaned',left:s.left}:/Download/.test(s.message)?{step:1,detail:'Downloading'}:{step:s.message==='Reading your recording…'?0:1}));
    return {device:'cpu',items:[{kind:'cleaned',title:'Cleaned speech',blob:m.outputs[0].blob}]};
   }
   if(job.choice==='restore'){
    // Hundreds of megabytes of model: the same devices are refused as for other large models.
    if(/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||navigator.deviceMemory&&navigator.deviceMemory<8)throw Error('Rebuilding a voice needs a desktop computer with at least 8 GB of memory');
    const plan=Q.plan({task:'noise',method:'speech',consent:true});Q.checkEngine(plan);
    const working=await read(job,plan);if(!working)return null;
    const m=await ask(job,job.hold(new Worker('restore-worker.js')),{type:'run',file:working,useCache:job.cache},s=>job.show(s.message==='Rebuilding the voice'?{step:2,ratio:s.progress/s.max,caption:'rebuilt',left:s.left}:/Downloading model:/.test(s.message)?{step:1,ratio:s.progress/s.max,caption:'downloaded'}:{step:s.message==='Reading your recording…'?0:1}));
    return {device:'cpu',message:'This voice was rebuilt by VoiceFixer (Haohe Liu, CC BY 4.0). Compare it carefully with the original.',items:[{kind:'restored',title:'Rebuilt voice',blob:m.outputs[0].blob}]};
   }
   const [from,to]=job.range,auto=from===''&&to==='';
   if(!auto&&(from===''||to===''))throw Error('Enter both noise times, or leave both empty.');
   const plan=Q.plan({task:'noise',method:'steady',noiseAuto:auto,...(auto?{}:{noiseStart:Number(from),noiseEnd:Number(to)})});Q.checkEngine(plan);
   const working=await read(job,plan);if(!working)return null;
   let m;
   try{m=await ask(job,job.hold(Q.localWorker()),{file:working,options:plan.options},s=>job.show({step:1,ratio:s.progress/s.max,caption:'cleaned'}));}
   catch(e){if(/No moment with only noise/.test(e.message))throw Error('No moment with only noise was found, so nothing was changed. Enter a time range where only the noise is heard. To remove vocals from a song, use Remove vocals instead.');throw e;}
   return {items:m.outputs.map(x=>x.name==='removed-residual'?{kind:'removed noise',title:'What was removed',blob:x.blob}:{kind:'cleaned',title:'Cleaned audio',blob:x.blob}),message:m.meta.note.match(/^Noise sample: [^.]+\.[^.]+\.[^.]*s\./)?.[0]||''};
  },
  async levels(job){
   let source=job.file,info=await T.wavInfo(source);
   if(!info){source=await read(job,local(44100));if(!source)return null;info=await header(source);}
   if(info.seconds>600)throw Error(Q.tooLong(info.seconds));
   const r=await T.peakNormalize(source,info,Number(job.choice),{live:job.live,onProgress:(i,n)=>job.show({step:1,ratio:i/n,caption:'done'})});if(!r)return null;
   return {items:[{kind:'peak '+job.choice+' dB',title:'Adjusted',blob:r.blob}],message:'The loudest peak was '+r.sourcePeakDbfs.toFixed(1)+' dBFS. '+(Math.abs(r.gainDb)<.05?'It was already at that level.':'The level was turned '+(r.gainDb<0?'down':'up')+' by '+Math.abs(r.gainDb).toFixed(1)+' dB.')};
  },
  async video(job){
   let m;
   try{m=await ask(job,job.hold(new Worker('media-worker.js')),{type:'extract',consent:true,file:job.file,format:job.choice},s=>job.show(/^(Loading|Downloading)/.test(s.message)?{step:0,detail:'Downloading'}:{step:1,detail:s.message.replace('…','')}));}
   catch(e){throw /No audio stream/.test(e.message)?Error('This video has no sound.'):/Codec operation failed|Invalid media probe/.test(e.message)?Error('This video could not be read. It may be damaged, or not be a video.'):e;}
   const r=m.report;
   return {items:[{kind:'audio',title:'Audio',blob:m.outputs[0].blob,ext:r.ext}],format:r.label,actual:r.actual,message:r.notes.join(' ')};
  },
  async convert(job){
   let m;
   try{m=await ask(job,job.hold(new Worker('media-worker.js')),{type:'convert',consent:true,files:[job.file],options:{profile:job.choice}},s=>job.show(/^Loading/.test(s.message)?{step:0,detail:'Downloading'}:{step:1,detail:/^Encoding/.test(s.message)?'Encoding':'Reading the file'}));}
   catch(e){throw /Codec operation failed/.test(e.message)?Error('The converter could not read or write this file. It may be damaged, or not be audio.'):/Estimated audio exceeds/.test(e.message)?Error('This recording is too long for this format here. Choose WAV 16-bit, or trim it.'):e;}
   const r=m.report.files[0];
   return {items:[{kind:'converted',title:'Converted',blob:m.outputs[0].blob,ext:r.plan.ext}],format:TASKS.convert.choices.find(c=>c[0]===job.choice)[1],actual:r.actual,message:r.plan.notes.join(' ')};
  },
  async repair(job){
   const tooBig=Error('Repair works on short clips, up to about 2 minutes 50 seconds of stereo. Trim it and choose it again.');
   const working=await read(job,{...local(44100),limit:64*MiB}).catch(e=>{throw /processing budget/.test(e.message)?tooBig:e;});if(!working)return null;
   const info=await header(working);if(info.frames*info.channels>15000000)throw tooBig;
   if(!job.live())return null;
   job.show({step:1});
   const hum=job.choice.startsWith('hum');
   const m=await ask(job,job.hold(Q.localWorker()),{file:working,options:hum?{job:'repair',mode:'dehum',mainsHz:Number(job.choice.slice(3))}:{job:'repair',mode:job.choice,fit:true}},()=>{});
   if(!hum&&!m.meta.edits)return {items:[],message:'Nothing of that kind was found, so your audio was not changed.'};
   const [fixed,removed]=m.outputs;
   return {items:[{kind:'repaired',title:'Repaired',blob:fixed.blob},{kind:'removed',title:'What was removed',blob:removed.blob}],message:hum?'':[m.meta.edits.toLocaleString('en-US')+(m.meta.edits===1?' sample was':' samples were')+' repaired.',m.meta.loweredNote].filter(Boolean).join(' ')};
  }
 };

 /* ---- One task screen ---- */
 function makeFlow(key){
  const task=TASKS[key],card=document.querySelector('.task-card[href="#'+key+'"]');
  const flow=$('flow-template').content.firstElementChild.cloneNode(true),el=name=>flow.querySelector('[data-el="'+name+'"]');
  flow.dataset.view=key;
  let checking=false,shown='',file=null,info=null,peaks=null,seconds=null,state='setup',token=0,picked=0;
  let held=[],separating=false,started=0,ticker=0,ratio=null,step=-1,steps=[],results=[],sourceUrl='',sourceDeck=null;
  // The selected part and the noise sample share one reading of the file and the range picker from Trim audio.
  let loaded=null,reading=0,partPicker=null,noisePicker=null,marking=false;
  const E=root.TLEditor,R=root.TLRange,partOn=()=>el('part').checked,steady=()=>key==='clean'&&chosen()[0]==='steady';
  const note=(text,bad=false)=>{el('part-note').textContent=text;el('part-note').classList.toggle('bad',bad);};
  function waveform(){
   const mine=picked,live=()=>mine===picked;
   return loaded||=(async()=>{
    const source=await root.TLTrim.open(file,{tools:T,decode:Q.browserDecoder(),busy:Q.busy});
    const summary=await R.summarize(source,{live,onProgress:(i,n)=>{if(live())note('Drawing the waveform: '+Math.floor(100*i/n)+'%');}});
    return summary&&{source,peaks:summary};
   })().catch(e=>{if(live())loaded=null;throw e;});
  }
  // Times typed into the noise boxes, as frames. Empty when they do not describe a range.
  function typedNoise(source){
   const a=el('from').value.trim(),b=el('to').value.trim(),start=Math.round(Number(a)*source.rate),end=Math.min(source.frames,Math.round(Number(b)*source.rate));
   return a!==''&&b!==''&&start>=0&&end>start?[{start,end}]:[];
  }
  function layout(){
   const noise=marking&&steady();
   el('part-picker').hidden=!partOn()||!partPicker;el('noise-picker').hidden=!noise||!noisePicker;
   el('source').hidden=partOn()&&!!partPicker||noise&&!!noisePicker;el('mark').setAttribute('aria-expanded',String(noise));
   if(el('part-picker').hidden)partPicker?.pause();if(el('noise-picker').hidden)noisePicker?.pause();
   refresh();
  }
  async function pickers(){
   const mine=picked;note('');layout();
   if(!file||!(partOn()&&!partPicker||marking&&steady()&&!noisePicker))return;
   reading++;refresh();
   try{
    const found=await waveform();if(!found||mine!==picked)return;
    const {source,peaks:summary}=found,quarter=Math.round(source.frames/4);
    if(partOn()&&!partPicker)partPicker=R.create(el('part-picker'),{source,peaks:summary,editor:E,ranges:[{start:quarter,end:Math.max(quarter+1,3*quarter)}],tone:'keep',name:'Part to process',onChange:refresh,onCommit:()=>{outdated();refresh();}});
    if(marking&&steady()&&!noisePicker){
     // Whole ten-thousandths, rounded inwards, so the end never passes the end of the file.
     const write=list=>{const r=list[0];el('from').value=r?String(Math.ceil(r.start/source.rate*1e4)/1e4):'';el('to').value=r?String(Math.floor(r.end/source.rate*1e4)/1e4):'';};
     noisePicker=R.create(el('noise-picker'),{source,peaks:summary,editor:E,ranges:typedNoise(source),tone:'noise',name:'Noise sample',onChange:write,onCommit:r=>{outdated();write(r);}});
    }
    note('');
   }catch(e){
    if(mine!==picked)return;
    el('part').checked=false;marking=false;
    note(e.needsConverter?'A part cannot be selected for this file type here. Open it in Trim audio, save a WAV, and use that.':e.message,true);
   }finally{reading--;if(mine===picked)layout();}
  }
  // The format a selected part is handed to the engines in: the file's own, or float for decoded audio.
  const partFormat=source=>source.decoded&&source.format!=='wav16'?'wav32f':source.format;
  // What will be processed, described the way the limits expect a picked file.
  function target(){
   const range=partOn()&&partPicker?.ranges[0];if(!range)return {size:file.size,seconds,info};
   const {rate,channels,format}=partPicker.source,width={wav16:2,wav24:3,wav32f:4}[partFormat(partPicker.source)],frames=range.end-range.start,length=frames/rate;
   return {size:frames*channels*width+56,seconds:length,info:{rate,channels,bits:width*8,seconds:length,float:width===4}};
  }

  flow.querySelector('.qf-flow-head').prepend(card.querySelector('.task-icon').cloneNode(true));
  el('title').textContent=task.name;el('intro').textContent=task.intro;el('legend').textContent=task.legend;el('fine').textContent=task.fine;el('note').textContent=task.note+' Your original file is unchanged.';
  el('advanced').href=task.advanced[0];el('advanced').textContent=task.advanced[1];
  el('drop-title').textContent='Drop your '+task.noun+' here';el('another').textContent='Process another '+task.noun;
  el('input').id=key+'-input';el('pick').htmlFor=key+'-input';
  if(key==='convert')el('limits').textContent='Up to 10 minutes and 128 MB. Long recordings fit fewer formats.';
  if(key==='video'){
   el('input').accept='video/*,.mp4,.mov,.m4v,.mkv,.webm,.avi';el('limits').textContent='Videos up to 4 GB.';
   flow.querySelector('.qf-part').hidden=true;
   flow.querySelectorAll('[data-el="drop"] li').forEach((li,i)=>li.textContent=['MP4','MOV','MKV','WEBM'][i]);
  }
  if(key==='repair')el('limits').textContent='Short clips: up to about 2 minutes 50 seconds of stereo.';
  const choices=el('choices');choices.classList.toggle('compact',!!task.compact);
  for(const [value,name,note] of task.choices){
   const label=document.createElement('label');label.className='qf-choice';
   const radio=document.createElement('input');radio.type='radio';radio.name='keep-'+key;radio.value=value;radio.checked=value===task.choices[0][0];
   const copy=document.createElement('span'),a=document.createElement('strong'),b=document.createElement('small');a.textContent=name;b.textContent=note;copy.append(a,b);label.append(radio,copy);choices.append(label);
   radio.addEventListener('change',()=>{say('');ask_consent();pickers();});
  }
  const chosen=()=>task.choices.find(c=>c[0]===choices.querySelector('input:checked').value);
  // Fastest, Fast (the default) and, where there is a larger model, Best quality.
  let fastNote=null,bestRadio=null,bestNote=null,noBest='';
  const speed=()=>task.best?el('speeds').querySelector('input:checked').value:'fast';
  const pickSpeed=value=>{el('retry').hidden=true;el('speeds').querySelector('input[value="'+value+'"]').checked=true;ask_consent();refresh();};
  if(task.best)for(const [value,name,text] of [['fastest','Fastest',''],['fast','Fast','The standard setting.'],['best',task.best.label,task.best.text]]){
   const label=document.createElement('label');label.className='qf-choice';
   const radio=document.createElement('input');radio.type='radio';radio.name='speed-'+key;radio.value=value;radio.checked=value==='fast';
   const copy=document.createElement('span'),a=document.createElement('strong'),b=document.createElement('small');a.textContent=name;b.textContent=text;copy.append(a,b);label.append(radio,copy);el('speeds').append(label);
   if(value==='fastest')fastNote=b;if(value==='best'){bestRadio=radio;bestNote=b;}
   radio.addEventListener('change',async()=>{
    say('');el('retry').hidden=true;ask_consent();refresh();
    // The vocal model needs a capable graphics chip: say so before anything large is downloaded.
    if(value!=='best'||key!=='remove-vocals')return;
    const blocked=await S.bestBlocker();if(blocked&&speed()==='best'){pickSpeed('fast');say(blocked+' Fast is selected instead.',true);}
   });
  }
  // Ask for a download only when the chosen method needs one, and again only when the download changes.
  function ask_consent(){
   if(bestRadio){bestRadio.disabled=!!noBest||!!task.best.only&&chosen()[0]!==task.best.only;if(bestRadio.disabled&&bestRadio.checked)el('speeds').querySelector('input[value="fast"]').checked=true;}
   const c=speed()==='best'?task.best.consent:task.consent(chosen()[0]);el('consent-box').hidden=!c;el('speed-row').hidden=!task.best;el('cache-row').hidden=!(task.cache||chosen()[0]==='restore');el('range').hidden=!(key==='clean'&&chosen()[0]==='steady');if(!c)return;if(el('consent-title').textContent!==c[0])el('consent').checked=false;el('consent-title').textContent=c[0];el('consent-note').textContent=c[1];}

  function say(text,bad=false){el('message').textContent=text;el('message').classList.toggle('bad',bad);}
  const why=()=>!file||checking?'':partOn()&&partPicker&&!partPicker.ranges.length?'Select a part on the waveform, or untick “Only process a selected part”.':F.problem(key,target(),chosen()[0],Q);
  function refresh(){
   if(fastNote)fastNote.textContent=S.speedNote(file&&!checking?target().seconds:null);
   const blocked=why();el('run').disabled=!file||checking||!!reading||!!blocked;el('mark').disabled=!file;el('run-label').textContent=chosen()[3];el('back-results').hidden=!results.length;
   if(blocked)say(shown=blocked,true);else if(shown&&el('message').textContent===shown)say('');
  }
  function show(next){
   state=next;flow.dataset.state=next;for(const x of flow.querySelectorAll('[data-step]'))x.hidden=x.dataset.step!==next;
   if(next==='working')Q.busy.flow=key;else if(Q.busy.flow===key)Q.busy.flow='';
   for(const d of decks)d.audio.pause();partPicker?.pause();noisePicker?.pause();strip();refresh();
  }
  function forget(){el('retry').hidden=true;partPicker?.destroy();noisePicker?.destroy();partPicker=noisePicker=loaded=null;marking=false;el('part').checked=false;el('part-picker').hidden=el('noise-picker').hidden=true;el('source').hidden=false;el('mark').setAttribute('aria-expanded','false');note('');if(sourceDeck)sourceDeck.drop();sourceDeck=null;if(sourceUrl)URL.revokeObjectURL(sourceUrl);sourceUrl='';file=info=peaks=seconds=null;picked++;el('file').hidden=true;el('drop').hidden=false;el('input').value='';el('convert-row').hidden=true;el('convert').checked=false;}
  function outdated(){if(state!=='setup'||!results.length)return;dropResults();refresh();strip();}
  function dropResults(){for(const r of results){r.deck.drop();if(r.url)URL.revokeObjectURL(r.url);if(r.copy)URL.revokeObjectURL(r.copy);}results=[];el('decks').replaceChildren();el('downloads').replaceChildren();if(latest===key)latest=null;}
  async function choose(f){
   if(state==='working'||!f)return;
   dropResults();forget();show('setup');say('');
   if(!Number.isSafeInteger(f.size)||f.size<12){say('That file is empty. Choose another one.',true);return;}
   file=f;checking=true;const mine=++picked;
   el('drop').hidden=true;el('file').hidden=false;el('name').textContent=f.name;el('meta').textContent=F.megabytes(f.size);
   sourceUrl=URL.createObjectURL(f);sourceDeck=deck({title:'your '+task.noun,url:sourceUrl,tone:'source'});sourceDeck.el.classList.add('bare');el('source').replaceChildren(sourceDeck.el);
   sourceDeck.failed=()=>{if(mine===picked&&!why())say('This browser cannot play this file type, but it may still be able to process it.');};
   sourceDeck.audio.addEventListener('loadedmetadata',()=>{const s=sourceDeck?.audio.duration;if(mine!==picked||!Number.isFinite(s)||info)return;seconds=s;el('meta').textContent=clock(s)+' · '+F.megabytes(f.size);refresh();});
   refresh();
   let found=null;try{found=await T.wavInfo(f);}catch{}
   if(mine!==picked)return;
   info=found;checking=false;if(info){seconds=info.seconds;el('meta').textContent=[...F.describe(info),F.megabytes(f.size)].join(' · ');}
   refresh();if(why())return;
   if(info&&f.size>256*MiB)say('This is a large WAV. It will be read in pieces.');
   try{const r=await F.peaks(f,T,360,()=>mine===picked);if(r){peaks=r.peaks;sourceDeck.setData(r.peaks,r.info.seconds);}}catch{}
  }

  function progress({step:at,ratio:r=null,detail='',caption='',device='',left=null,notice=''}){
   if(device)el('device').textContent=device==='gpu'?'Using your graphics chip.':'Using your processor.';
   if(notice&&el('notice').textContent!==notice){el('notice').textContent=notice;el('notice').hidden=false;}
   el('left').textContent=at===2?S.timeLeft(left):'';
   const ring=el('ring'),percent=r===null?null:Math.floor(100*Math.min(1,r));ratio=r;
   if(at!==step){step=at;el('live').textContent=steps[step];}
   [...el('steps').children].forEach((li,i)=>{li.className=i<step?'done':i===step?'now':'';li.querySelector('small').textContent=i===step?detail:i<step?'Done':'';});
   ring.classList.toggle('spin',r===null);el('arc').style.strokeDashoffset=r===null?75:100-100*Math.min(1,r);
   el('percent').textContent=percent===null?'':percent+'%';el('caption').textContent=percent===null?'Working':caption;
   if(percent===null)ring.removeAttribute('aria-valuenow');else ring.setAttribute('aria-valuenow',percent);ring.setAttribute('aria-valuetext',steps[step]+(detail?', '+detail:''));
   strip();
  }
  function stop(){token++;clearInterval(ticker);for(const w of held)w.terminate();held=[];separating=false;}
  function release(){if(!Q.busy.flow)engine.stop();}
  // A running separation can only be stopped by ending its worker.
  function cancel(){if(separating)engine.stop();stop();}
  function fail(error){
   cancel();show('setup');
   if(error.needsConverter)el('convert-row').hidden=false;
   const reason=/Failed to fetch|NetworkError|Load failed|importScripts/.test(error.message)?'A download did not finish. Check your connection and try again.':error.message.replace(/[^.!?]$/,'$&.');
   el('retry').hidden=!(key==='remove-vocals'&&speed()==='best'&&!error.needsConverter);
   say(error.needsConverter?'This browser cannot read this file type on its own. Allow the converter above, then try again.':reason+' Your '+task.noun+' is unchanged.',true);
   if(view===key)el(error.needsConverter?'convert':'run').focus();
  }
  async function run(){
   if(state==='working'||!file||checking||reading||why())return;
   if(Q.busy.decoding){say('The previous file is still being released from memory. Try again in a moment.');return;}
   const choice=chosen()[0];
   if(task.consent(choice)&&!el('consent').checked){say('Allow the download first, then press the button again.',true);el('consent').focus();return;}
   if(Q.busy.flow){say(TASKS[Q.busy.flow].name+' is still working. Let it finish or cancel it first.',true);return;}
   if(Q.busy.clean){say('The older cleanup panel is still working. Let it finish or cancel it first.',true);return;}
   dropResults();say('');el('retry').hidden=true;partPicker?.pause();noisePicker?.pause();
   const part=partOn()&&partPicker?partPicker.ranges[0]:null;
   steps=task.steps(choice);el('steps').replaceChildren(...steps.map(text=>{const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('small');a.textContent=text;li.append(a,b);return li;}));
   for(const name of ['device','left','notice'])el(name).textContent='';el('notice').hidden=true;
   show('working');step=-1;started=performance.now();const mine=++token,live=()=>mine===token;
   el('work-name').textContent=file.name;progress({step:0});
   const tick=()=>{el('elapsed').textContent=S.duration((performance.now()-started)/1000);};tick();clearInterval(ticker);ticker=setInterval(tick,1000);
   el('work-title').focus({preventScroll:true});scrollTo(0,0);
   const job={file,choice,live,speed:speed(),separating:()=>{separating=true;},cache:el('cache').checked,converter:el('convert').checked,range:[el('from').value.trim(),el('to').value.trim()],
    hold:w=>{if(w)held.push(w);return w;},show:v=>{if(live())progress(v);}};
   // Files the browser had to decode get their waveform from the working WAV.
   job.peek=async pending=>{const w=await pending;if(w&&!peaks&&!part&&live())F.peaks(w,T,360,live).then(r=>{if(r&&live()){peaks=r.peaks;sourceDeck?.setData(r.peaks,r.info.seconds);}}).catch(()=>{});return w;};
   try{
    let original=null;
    if(part){
     // Cut the selection out first; the engines then treat it like any other file.
     const {source}=partPicker,out=await E.renderSegments(source,[part],{format:partFormat(source),live});if(!out||!live())return;
     job.file=new File([out.blob],file.name.replace(/\.[a-z0-9]{1,5}$/i,'')+' (part).wav',{type:'audio/wav'});
     if(steady()&&job.range.every(x=>x!=='')){
      const [a,b]=job.range.map(Number),from=part.start/source.rate,to=part.end/source.rate;
      if(a<from-.001||b>to+.001)throw Error('Mark the noise inside the selected part, or leave the noise times empty');
      job.range=[String(Math.max(0,a-from)),String(Math.min(out.duration,b-from))];
     }
     const found=await F.peaks(job.file,T,360,live);if(!live())return;original={blob:job.file,peaks:found?.peaks||null};
    }
    const r=await ENGINES[key](job);if(r&&live())await finish(r,chosen(),live,original);
   }
   catch(e){if(live())fail(e);}
  }

  async function finish(r,choice,live,part){
   const took=(performance.now()-started)/1000,items=r.items;
   const first=items.length&&!r.actual?await T.wavInfo(items[0].blob):null;if(!live())return;
   stop();latest=key;show('done');
   const length=first?first.seconds:r.actual?.duration??seconds;
   el('done-title').textContent=items.length?choice[4]:'Nothing needed fixing';el('done-sub').textContent=(took<1?'Finished in under a second.':'Finished in '+S.duration(took)+'.')+(items.length?' Preview first: nothing is saved until you tap Download.':'');
   el('done').classList.toggle('empty',!items.length);
   if(items.length){const url=part?URL.createObjectURL(part.blob):'',original=deck({title:part?'Selected part':'Original',url:url||sourceUrl,tone:'source',data:part?part.peaks:peaks,seconds:length});el('decks').append(original.el);results.push({deck:original,url});}
   let clipped=0,bytes=0;
   items.forEach((item,i)=>{
    const url=URL.createObjectURL(item.blob),d=deck({title:item.title,url,tone:'result',seconds:length});
    const entry={deck:d,url};results.push(entry);el('decks').append(d.el);
    // A format this browser cannot play is previewed from a copy where one can be made, and the page says which.
    d.failed=async()=>{d.failed=null;let copy='';try{copy=URL.createObjectURL(await T.pcm16Copy(item.blob));}catch{}
     if(!results.includes(entry)){if(copy)URL.revokeObjectURL(copy);return;}
     if(copy){entry.copy=copy;d.use(copy);d.note(T.COPY_NOTE);}else d.note(T.NO_PREVIEW_NOTE);};clipped+=item.clipped||0;bytes=Math.max(bytes,item.blob.size);
    F.peaks(item.blob,T,360,()=>results.some(x=>x.deck===d)).then(x=>{if(x)d.setData(x.peaks);}).catch(()=>{});
    const a=document.createElement('a');a.className='qf-btn'+(i?' ghost':'');a.href=url;a.download=F.outputName(file.name,item.kind,item.ext);a.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-4.5 5 5 5-5M4.5 19.5h15"/></svg>';a.append('Download '+item.title.toLowerCase());el('downloads').append(a);
   });
   const out=first||r.actual,facts=!out?[]:[['Format',r.format||'WAV, '+(first.float?'32-bit float':first.bits+'-bit')],['Quality',(out.rate/1000)+' kHz '+(out.channels===1?'mono':'stereo')],['Length',clock(length)],[items.length>1?'Largest file':'Size',F.megabytes(bytes)],...(r.device?[['Separated on',r.device==='gpu'?'Graphics chip':'Processor']]:[])];
   el('facts').replaceChildren(...facts.flatMap(([k,v])=>{const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=k;b.textContent=v;return [a,b];}));
   const notes=[r.message,clipped?clipped+(clipped===1?' sample':' samples')+' went over full scale and were limited to it.':''].filter(Boolean).join(' ');
   el('result-note').hidden=!notes;el('result-note').textContent=notes;
   strip();
   if(view===key){el('done-title').focus({preventScroll:true});scrollTo(0,0);}
  }

  el('input').addEventListener('change',()=>choose(el('input').files[0]));
  el('replace').addEventListener('click',()=>el('input').click());
  el('part').addEventListener('change',()=>{say('');pickers();});
  el('mark').addEventListener('click',()=>{marking=!marking;pickers();});
  for(const name of ['from','to'])el(name).addEventListener('change',()=>{if(noisePicker)noisePicker.set(typedNoise(noisePicker.source));});
  // Accept a drop anywhere on this screen: missing the box would otherwise make the browser leave the page.
  flow.addEventListener('dragover',e=>{e.preventDefault();if(state==='setup')flow.classList.add('dragging');});flow.addEventListener('dragleave',e=>{if(!flow.contains(e.relatedTarget))flow.classList.remove('dragging');});
  flow.addEventListener('drop',e=>{e.preventDefault();flow.classList.remove('dragging');if(state==='setup')choose(e.dataTransfer.files[0]);});
  // A changed setting takes the old result away: nothing out of date stays behind a Download button.
  flow.addEventListener('change',e=>{if(![el('consent'),el('cache'),el('input')].includes(e.target))outdated();});
  el('run').addEventListener('click',run);
  // Switches to the standard model. Its download is allowed and started by the person, not by this button.
  el('retry').addEventListener('click',()=>{pickSpeed('fast');el('consent').checked=false;say('Fast is selected. Tick “'+el('consent-title').textContent+'” above, then press “'+chosen()[3]+'”.');el('consent').focus();});
  el('cancel').addEventListener('click',()=>{cancel();show('setup');say('Cancelled. Your '+task.noun+' is unchanged.');el('run').focus();});
  el('another').addEventListener('click',()=>{dropResults();forget();say('');show('setup');release();el('title').focus({preventScroll:true});scrollTo(0,0);});
  el('adjust').addEventListener('click',()=>{say('');show('setup');scrollTo(0,0);el('title').focus({preventScroll:true});});
  el('back-results').addEventListener('click',()=>show('done'));
  // A device that cannot run the large vocal model is told so when this screen first opens, and is never offered its download.
  // Not at page load: asking for the graphics chip starts the browser's graphics process, which the other tools do not need.
  let asked=false;
  const opened=()=>{if(asked||key!=='remove-vocals')return;asked=true;S.bestBlocker().then(why=>{if(!why)return;noBest=why;bestNote.textContent=why+' Use Fast.';if(speed()==='best')pickSpeed('fast');else{ask_consent();refresh();}});};
  $('flows').append(flow);
  flows[key]={choose,opened,get state(){return state;},summary:()=>(state==='done'?el('done-title').textContent:steps[Math.max(0,step)]+(ratio!==null?' · '+Math.floor(ratio*100)+'%':''))+' · '+(file?.name||'')};
  ask_consent();show('setup');
 }

 /* ---- Homepage: file picked first, job strip, routes ---- */
 let waiting=null,view='';
 function hold(f){waiting=f||null;$('home').classList.toggle('has-file',!!waiting);$('home-file-bar').hidden=!waiting;if(!waiting){$('home-input').value='';return;}$('home-file-name').textContent=waiting.name;$('tasks').scrollIntoView({block:'start',behavior:calm?'auto':'smooth'});$('tasks').focus({preventScroll:true});}
 function hand(id){if(!waiting||Q.busy.clean)return;const d=new DataTransfer();d.items.add(waiting);$(id).files=d.files;$(id).dispatchEvent(new Event('change'));hold(null);}
 function strip(){
  const key=Q.busy.flow||latest,flow=flows[key];$('home-strip').hidden=!flow;if(!flow)return;
  $('home-strip-text').textContent=TASKS[key].name+': '+flow.summary();$('home-strip-link').textContent=Q.busy.flow?'View progress':'Open results';$('home-strip-link').href='#'+key;
 }
 function route(){
  const hash=location.hash.slice(1),next=Object.hasOwn(TASKS,hash)||hash==='quick-clean'?hash:'home',moved=view&&view!==next;view=next;
  for(const x of document.querySelectorAll('[data-view]'))x.hidden=x.dataset.view!==next;
  for(const a of document.querySelectorAll('.site-nav a'))if(a.getAttribute('href')==='#home'){if(next==='home')a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  document.title=next==='home'?'Tone Legion | AudioToolkit':(TASKS[next]?.name||'Clean up audio: more options')+' | AudioToolkit';for(const p of document.querySelectorAll('audio'))p.pause();
  if(flows[next]&&waiting&&flows[next].state!=='working'){const f=waiting;hold(null);flows[next].choose(f);}
  flows[next]?.opened?.();
  if(next==='quick-clean')hand('quick-file');
  if(next!=='home'){scrollTo(0,0);if(moved)document.querySelector('[data-view="'+next+'"] h1').focus({preventScroll:true});}
  else if(hash&&hash!=='home')document.getElementById(hash)?.scrollIntoView();else if(moved)scrollTo(0,0);
  // A task screen that was hidden has no size until now.
  for(const c of document.querySelectorAll('[data-view="'+next+'"] canvas'))c.repaint?.();
 }
 for(const key of Object.keys(TASKS))if(!TASKS[key].screen)makeFlow(key);
 // Trim has its own screen: it edits on the page instead of running a job.
 flows.trim=root.TLTrim.screen({template:$('trim-template'),host:$('flows'),icon:document.querySelector('.task-card[href="#trim"] .task-icon').cloneNode(true),F,Q,T,E:root.TLEditor,R:root.TLRange});
 addEventListener('hashchange',route);
 document.querySelector('.skip').addEventListener('click',e=>{e.preventDefault();document.querySelector('[data-view="'+view+'"] h1').focus();});
 $('home-input').addEventListener('change',()=>{const f=$('home-input').files[0];hold(f);if(f&&(/^video\//.test(f.type)||/\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(f.name)))location.hash='video';});$('home-file-clear').addEventListener('click',()=>hold(null));
 addEventListener('beforeunload',e=>{if(Q.busy.flow)e.preventDefault();});
 route();
})(F,root.TLQuick,root.TLTools);}})(typeof globalThis!=='undefined'?globalThis:this);
