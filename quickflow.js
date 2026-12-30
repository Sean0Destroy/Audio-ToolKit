/* QuickFlow: task-first homepage and the Remove vocals flow. All audio work is done by the existing local engines. */
(function(root){const F=(function flowFactory(){
 'use strict';
 const clock=s=>{s=Math.max(0,Math.floor(s||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
 const megabytes=b=>(b/1e6).toFixed(b<1e7?1:0)+' MB';
 // "My Song.mp3" + "instrumental" -> "My Song - instrumental.wav", safe on every desktop file system.
 function outputName(source,kind){
  const base=String(source).replace(/\.[a-z0-9]{1,5}$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/^[\s.]+|[\s.]+$/g,'').slice(0,80).trim();
  return (base||'song')+' - '+kind+'.wav';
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
 return {clock,megabytes,outputName,describe,peaks,progressView};
})();if(typeof module!=='undefined'&&module.exports)module.exports=F;else{root.TLFlow=F;(function flowPage(F,Q,T){
 'use strict';
 const {clock}=F,$=id=>document.getElementById(id),flow=$('flow'),calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const KINDS={instrumental:{title:'Instrumental',ready:'Your instrumental is ready',run:'Remove vocals'},vocals:{title:'Vocals only',ready:'Your vocal track is ready',run:'Keep only the vocals'},both:{title:'',ready:'Your two tracks are ready',run:'Split vocals and music'}};
 let file=null,fileInfo=null,filePeaks=null,blocked='',state='setup',token=0,picked=0,decoding=false;
 let worker=null,helper=null,started=0,ticker=0,ratio=null,results=[],decks=[],sourceUrl='',sourceDeck=null;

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
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.append(path);button.append(svg);
  const name=document.createElement('strong');name.textContent=title;const time=document.createElement('span');time.className='deck-time';
  const wave=document.createElement('div');wave.className='deck-wave';const canvas=document.createElement('canvas');canvas.setAttribute('aria-hidden','true');
  const seek=document.createElement('input');seek.type='range';seek.min=0;seek.max=1000;seek.value=0;seek.setAttribute('aria-label','Position in '+title);wave.append(canvas,seek);
  const audio=document.createElement('audio');audio.preload='metadata';audio.volume=.7;audio.src=url;
  el.append(button,name,time,wave,audio);
  const length=()=>Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:seconds;
  const draw=()=>{const n=length(),at=n?audio.currentTime/n:0;paint(canvas,data,at,tone);if(document.activeElement!==seek||!audio.paused)seek.value=Math.round(at*1000);seek.setAttribute('aria-valuetext',clock(audio.currentTime)+' of '+clock(n));time.textContent=audio.currentTime>0?clock(audio.currentTime)+' / '+clock(n):n?clock(n):'';};
  const face=()=>{path.setAttribute('d',audio.paused?ICON.play:ICON.pause);button.setAttribute('aria-label',(audio.paused?'Play ':'Pause ')+title);};
  let frame=0;const loop=()=>{draw();if(!audio.paused)frame=requestAnimationFrame(loop);};
  button.addEventListener('click',()=>{if(audio.paused){for(const d of decks)if(d!==api)d.audio.pause();audio.play().catch(()=>{});}else audio.pause();});
  audio.addEventListener('play',()=>{face();cancelAnimationFrame(frame);loop();});audio.addEventListener('pause',()=>{face();draw();});
  audio.addEventListener('loadedmetadata',draw);audio.addEventListener('seeked',draw);
  audio.addEventListener('error',()=>{button.disabled=seek.disabled=true;el.classList.add('silent');time.textContent=seconds?clock(seconds):'';button.setAttribute('aria-label','This browser cannot preview '+title);api.failed?.();});
  seek.addEventListener('input',()=>{const n=length();if(n)audio.currentTime=seek.value/1000*n;draw();});
  canvas.repaint=draw;sizes.observe(canvas);face();draw();
  const api={el,audio,setData(d,s){data=d;if(s)seconds=s;draw();},drop(){audio.pause();audio.removeAttribute('src');audio.load();sizes.unobserve(canvas);el.remove();decks=decks.filter(d=>d!==api);}};
  decks.push(api);return api;
 }

 /* ---- Setup step ---- */
 const method=()=>document.querySelector('input[name=flow-keep]:checked').value;
 function say(text,bad=false){$('flow-message').textContent=text;$('flow-message').classList.toggle('bad',bad);}
 function refresh(){$('flow-run').disabled=!file||!!blocked;$('flow-run-label').textContent=KINDS[method()].run;$('flow-back-results').hidden=!results.length;}
 function show(next){
  state=next;flow.dataset.state=next;for(const el of flow.querySelectorAll('[data-step]'))el.hidden=el.dataset.step!==next;
  Q.busy.vocals=next==='working';for(const d of decks)d.audio.pause();strip();refresh();
 }
 function forget(){if(sourceDeck)sourceDeck.drop();sourceDeck=null;if(sourceUrl)URL.revokeObjectURL(sourceUrl);sourceUrl='';file=null;fileInfo=filePeaks=null;blocked='';picked++;$('flow-file').hidden=true;$('flow-drop').hidden=false;$('flow-input').value='';$('flow-convert-row').hidden=true;$('flow-convert').checked=false;}
 function dropResults(){for(const r of results){r.deck.drop();URL.revokeObjectURL(r.url);}results=[];$('flow-decks').replaceChildren();$('flow-downloads').replaceChildren();}
 async function choose(f){
  if(state==='working'||!f)return;
  dropResults();forget();show('setup');
  if(!Number.isSafeInteger(f.size)||f.size<12){say('That file is empty. Choose another one.',true);return;}
  file=f;const mine=++picked;
  $('flow-drop').hidden=true;$('flow-file').hidden=false;$('flow-name').textContent=f.name;$('flow-meta').textContent=F.megabytes(f.size);
  sourceUrl=URL.createObjectURL(f);sourceDeck=deck({title:'your song',url:sourceUrl,tone:'source'});sourceDeck.el.classList.add('bare');$('flow-source').replaceChildren(sourceDeck.el);
  const block=text=>{blocked=text;say(text,true);refresh();};
  sourceDeck.failed=()=>{if(mine===picked&&!blocked)say('This browser cannot play this file type, but it may still be able to process it.');};
  sourceDeck.audio.addEventListener('loadedmetadata',()=>{const s=sourceDeck?.audio.duration;if(mine!==picked||!Number.isFinite(s))return;if(s>600)block(Q.tooLong(s));else if(!fileInfo)$('flow-meta').textContent=F.clock(s)+' · '+F.megabytes(f.size);});
  say('');refresh();
  let info=null;try{info=await T.wavInfo(f);}catch{}
  if(mine!==picked)return;
  fileInfo=info;const problem=Q.pickProblem(f,info);
  if(info)$('flow-meta').textContent=[...F.describe(info),F.megabytes(f.size)].join(' · ');
  if(problem){block(problem);return;}
  if(info&&f.size>256*1048576)say('This is a large WAV. It will be converted in pieces as it loads.');
  try{const r=await F.peaks(f,T,360,()=>mine===picked);if(r){filePeaks=r.peaks;sourceDeck.setData(r.peaks,r.info.seconds);}}catch{}
 }

 /* ---- Working step ---- */
 const STEPS=['Read your song','Load the separation model','Separate the vocals'];
 let step=-1;
 function progress(view){
  const busy=$('flow-ring');ratio=view.step===2?view.ratio:null;
  if(view.step!==step){step=view.step;$('flow-live').textContent=STEPS[step];}
  [...$('flow-steps').children].forEach((li,i)=>{li.className=i<step?'done':i===step?'now':'';li.querySelector('small').textContent=i===step?view.detail:i<step?'Done':'';});
  busy.classList.toggle('spin',view.ratio===null);$('flow-arc').style.strokeDashoffset=view.ratio===null?75:100-100*view.ratio;
  $('flow-percent').textContent=view.percent===null?'':view.percent+'%';$('flow-caption').textContent=view.percent===null?'Working':view.caption;
  if(view.percent===null)busy.removeAttribute('aria-valuenow');else busy.setAttribute('aria-valuenow',view.percent);busy.setAttribute('aria-valuetext',STEPS[step]+(view.detail?', '+view.detail:''));
  paintWork();strip();
 }
 const paintWork=()=>paint($('flow-work-wave'),filePeaks,ratio||0,'result');
 $('flow-work-wave').repaint=paintWork;sizes.observe($('flow-work-wave'));
 function endWork({keepWorker=false}={}){token++;clearInterval(ticker);if(helper)helper.terminate();helper=null;if(worker&&!keepWorker){worker.terminate();worker=null;}}
 function fail(error){
  endWork();show('setup');
  if(error.needsConverter)$('flow-convert-row').hidden=false;
  say(error.needsConverter?'This browser cannot read this file type on its own. Allow the converter above, then try again.':error.message.replace(/[^.!?]$/,'$&.')+' Your song is unchanged.',true);
  if(location.hash==='#remove-vocals')(error.needsConverter?$('flow-convert'):$('flow-run')).focus();
 }
 async function run(){
  if(state==='working'||!file||blocked)return;
  if(decoding){say('The previous file is still being released from memory. Try again in a moment.');return;}
  const keep=method();let plan;
  try{
   if(!$('flow-consent').checked){say('Allow the model download first, then press the button again.',true);$('flow-consent').focus();return;}
   if(Q.busy.clean)throw Error('Clean up audio is still working. Let it finish or cancel it first.');
   plan=Q.plan({task:'voice',method:keep,consent:true,cache:$('flow-cache').checked});Q.checkEngine(plan);
  }catch(e){say(e.message,true);return;}
  dropResults();say('');show('working');step=-1;started=performance.now();const mine=++token,live=()=>mine===token;
  $('flow-work-name').textContent=file.name;progress({step:0,ratio:null,percent:null,detail:''});
  const tick=()=>{$('flow-elapsed').textContent=F.clock((performance.now()-started)/1000);};tick();clearInterval(ticker);ticker=setInterval(tick,1000);
  $('flow-work-title').focus({preventScroll:true});scrollTo(0,0);
  try{
   const working=await Q.workingFile(file,plan,{tools:T,decode:Q.browserDecoder(),live,decoding:v=>{decoding=v;},
    status:text=>progress({step:0,ratio:null,percent:null,detail:/^Decoding/.test(text)?'Decoding':/^Converting to WAV/.test(text)?'Converting to WAV':''}),
    progress:(i,n)=>progress(F.progressView({stage:'prepare',progress:i,max:n})),
    convert:$('flow-convert').checked?f=>Q.convertToWav(f,{started:w=>{helper=w;},status:text=>progress({step:0,ratio:null,percent:null,detail:text})}).catch(()=>{throw Error('This file could not be read. It may be damaged, or not be an audio file.');}):null});
   if(!live())return;
   if(!filePeaks)F.peaks(working,T,360,live).then(r=>{if(r&&live()){filePeaks=r.peaks;sourceDeck?.setData(r.peaks,r.info.seconds);paintWork();}}).catch(()=>{});
   if(!worker)worker=new Worker(plan.script);
   worker.onerror=e=>{if(live())fail(Error((e.message||'The separation engine stopped, often because memory ran out')+'. Close other tabs or try a shorter song.'));};
   worker.onmessage=e=>{if(!live())return;const m=e.data;
    if(m.type==='status')progress(F.progressView(m));
    else if(m.type==='error')fail(Error(m.message));
    else if(m.type==='done')finish(m,keep).catch(fail);
   };
   worker.postMessage({type:'run',audioFile:working,...plan.options});
  }catch(e){if(live())fail(e);}
 }

 /* ---- Results step ---- */
 async function finish(m,keep){
  if(!Array.isArray(m.outputs)||!m.outputs.length)throw Error('The engine returned no audio.');
  const took=(performance.now()-started)/1000;endWork({keepWorker:true});
  const items=[...m.outputs].sort((a,b)=>(a.name==='vocals')-(b.name==='vocals'));
  show('done');
  $('flow-done-title').textContent=KINDS[keep].ready;$('flow-done-sub').textContent='Finished in '+F.clock(took)+'. Listen, then download.';
  const original=deck({title:'Original',url:sourceUrl,tone:'source',data:filePeaks,seconds:m.meta.frames/m.meta.sampleRate});$('flow-decks').append(original.el);results.push({deck:original,url:''});
  let clipped=0,bytes=0;
  items.forEach((item,i)=>{
   const title=KINDS[item.name]?.title||item.name,url=URL.createObjectURL(item.blob),d=deck({title,url,tone:'result',seconds:m.meta.frames/m.meta.sampleRate});
   results.push({deck:d,url});$('flow-decks').append(d.el);clipped+=item.clippedSamples||0;bytes=item.blob.size;
   F.peaks(item.blob,T).then(r=>{if(r)d.setData(r.peaks);}).catch(()=>{});
   const a=document.createElement('a');a.className='qf-btn'+(i?' ghost':'');a.href=url;a.download=F.outputName(file.name,item.name);a.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-4.5 5 5 5-5M4.5 19.5h15"/></svg>';a.append('Download '+(item.name==='vocals'?'vocals':item.name));$('flow-downloads').append(a);
  });
  const facts=[['Format','WAV, 24-bit'],['Quality','44.1 kHz stereo'],['Length',F.clock(m.meta.frames/m.meta.sampleRate)],['Size',F.megabytes(bytes)+(items.length>1?' each':'')]];
  $('flow-facts').replaceChildren(...facts.flatMap(([k,v])=>{const a=document.createElement('dt'),b=document.createElement('dd');a.textContent=k;b.textContent=v;return [a,b];}));
  $('flow-clipped').hidden=!clipped;$('flow-clipped').textContent=clipped+(clipped===1?' sample':' samples')+' went over full scale and were limited to it.';
  if(location.hash==='#remove-vocals'){$('flow-done-title').focus({preventScroll:true});scrollTo(0,0);}
 }

 /* ---- Homepage: file picked first, job strip, routes ---- */
 let waiting=null;
 function hold(f){waiting=f||null;$('home').classList.toggle('has-file',!!waiting);$('home-file-bar').hidden=!waiting;if(!waiting){$('home-input').value='';return;}$('home-file-name').textContent=waiting.name;$('tasks').scrollIntoView({block:'start',behavior:calm?'auto':'smooth'});$('tasks').focus({preventScroll:true});}
 function hand(id){if(!waiting)return;const d=new DataTransfer();d.items.add(waiting);$(id).files=d.files;$(id).dispatchEvent(new Event('change'));hold(null);}
 function strip(){
  const on=state==='working'||state==='done';$('home-strip').hidden=!on;if(!on||!file)return;
  $('home-strip-text').textContent=(state==='done'?$('flow-done-title').textContent:STEPS[Math.max(0,step)]+(ratio!==null?' · '+Math.floor(ratio*100)+'%':''))+' · '+file.name;$('home-strip-link').textContent=state==='done'?'Open results':'View progress';
 }
 const TITLES={home:'Tone Legion | AudioToolkit','remove-vocals':'Remove vocals | AudioToolkit','quick-clean':'Clean up audio | AudioToolkit'};
 let view='';
 function route(){
  const hash=location.hash.slice(1),next=hash==='remove-vocals'||hash==='quick-clean'?hash:'home',moved=view&&view!==next;view=next;
  for(const el of document.querySelectorAll('[data-view]'))el.hidden=el.dataset.view!==next;
  for(const a of document.querySelectorAll('.site-nav a'))if(a.getAttribute('href')==='#home'){if(next==='home')a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  document.title=TITLES[next];for(const p of document.querySelectorAll('audio'))p.pause();
  if(next==='remove-vocals'&&waiting&&state!=='working'){const f=waiting;hold(null);choose(f);}
  if(next==='quick-clean')hand('quick-file');
  if(next!=='home'){scrollTo(0,0);if(moved)document.querySelector('[data-view="'+next+'"] h1').focus({preventScroll:true});}
  else if(hash&&hash!=='home')document.getElementById(hash)?.scrollIntoView();else if(moved)scrollTo(0,0);
 }
 addEventListener('hashchange',route);
 document.querySelector('.skip').addEventListener('click',e=>{e.preventDefault();document.querySelector('[data-view="'+view+'"] h1').focus();});
 $('home-input').addEventListener('change',()=>hold($('home-input').files[0]));$('home-file-clear').addEventListener('click',()=>hold(null));
 $('card-levels').addEventListener('click',e=>{e.preventDefault();$('tools').open=true;$('batch-normalize').checked=true;hand('batch-files');$('nav-batch').click();});
 $('flow-input').addEventListener('change',()=>choose($('flow-input').files[0]));
 $('flow-replace').addEventListener('click',()=>$('flow-input').click());
 // Accept a drop anywhere on this screen: missing the box would otherwise make the browser leave the page.
 flow.addEventListener('dragover',e=>{e.preventDefault();if(state==='setup')flow.classList.add('dragging');});flow.addEventListener('dragleave',e=>{if(!flow.contains(e.relatedTarget))flow.classList.remove('dragging');});
 flow.addEventListener('drop',e=>{e.preventDefault();flow.classList.remove('dragging');if(state==='setup')choose(e.dataTransfer.files[0]);});
 for(const r of document.querySelectorAll('input[name=flow-keep]'))r.addEventListener('change',refresh);
 $('flow-run').addEventListener('click',run);
 $('flow-cancel').addEventListener('click',()=>{endWork();show('setup');say('Cancelled. Your song is unchanged.');$('flow-run').focus();});
 $('flow-another').addEventListener('click',()=>{dropResults();forget();show('setup');say('');if(worker){worker.terminate();worker=null;}$('flow-title').focus({preventScroll:true});scrollTo(0,0);});
 $('flow-adjust').addEventListener('click',()=>{show('setup');say('');scrollTo(0,0);$('flow-title').focus({preventScroll:true});});
 $('flow-back-results').addEventListener('click',()=>show('done'));
 addEventListener('beforeunload',e=>{if(state==='working')e.preventDefault();});
 show('setup');route();
})(F,root.TLQuick,root.TLTools);}})(typeof globalThis!=='undefined'?globalThis:this);
