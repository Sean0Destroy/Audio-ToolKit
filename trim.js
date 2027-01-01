/* Trim audio: open a file at its own sample rate, pick ranges, keep or cut them, save a WAV. */
(function(root){const api=(function trimFactory(){
 'use strict';
 const MiB=1048576,MAX_SECONDS=600;
 const needsConverter=message=>Object.assign(Error(message),{needsConverter:true});
 // The sample rate written in the file. The browser decoder would otherwise resample to its own.
 async function fileRate(blob){
  const bytes=async(at,n)=>new Uint8Array(await blob.slice(at,at+n).arrayBuffer());
  const text=(b,at,n=4)=>String.fromCharCode(...b.subarray(at,at+n)),be=(b,at,n=4)=>{let v=0;for(let i=0;i<n;i++)v=v*256+b[at+i];return v;},le=(b,at)=>(b[at]|b[at+1]<<8|b[at+2]<<16|b[at+3]<<24)>>>0;
  let at=0,head=await bytes(0,12);
  if(text(head,0,3)==='ID3'){at=10+((head[6]&127)<<21|(head[7]&127)<<14|(head[8]&127)<<7|head[9]&127)+(head[5]&16?10:0);head=await bytes(at,12);}
  if(head.length<8)return null;
  // SBR streams announce half the rate they play at, so a low AAC rate cannot be trusted.
  const aac=rate=>rate>24000?{rate}:null;
  // A damaged file can state a rate of nothing.
  const found=rate=>rate>0&&Number.isFinite(rate)?{rate}:null;
  if(text(head,0)==='fLaC'){const d=await bytes(at+18,4);return d.length<4?null:{rate:d[0]<<12|d[1]<<4|d[2]>>4,bits:((d[2]&1)<<4|d[3]>>4)+1};}
  if(text(head,0)==='OggS'){const page=await bytes(at,400),p=27+page[26];if(text(page,p+1,6)==='vorbis')return page.length<p+16?null:found(le(page,p+12));return text(page,p,8)==='OpusHead'?{rate:48000}:null;}
  if(text(head,0)==='RIFF'||text(head,0)==='FORM'){
   const riff=text(head,0)==='RIFF';
   for(let p=at+12,n=0;n<1000&&p+8<=blob.size;n++){
    const h=await bytes(p,26),len=riff?le(h,4):be(h,4);
    if(riff&&text(h,0)==='fmt ')return h.length<16?null:found(le(h,12));
    // AIFF stores the rate as an 80-bit float.
    if(!riff&&text(h,0)==='COMM')return h.length<22?null:found(Math.round(be(h,18)*2**((be(h,16,2)&32767)-16383-31)));
    p+=8+len+len%2;
   }
   return null;
  }
  if(text(head,4)==='ftyp'){
   const find=async(from,to,name)=>{const out=[];for(let p=from,n=0;n<1000&&p+8<=to;n++){const h=await bytes(p,16);let len=be(h,0),skip=8;if(len===1){len=be(h,8,8);skip=16;}if(!len)len=to-p;if(len<skip)break;if(text(h,4)===name)out.push([p+skip,Math.min(to,p+len)]);p+=len;}return out;};
   const inner=async(box,name)=>box&&(await find(...box,name))[0];
   for(const moov of await find(0,blob.size,'moov'))for(const trak of await find(...moov,'trak')){
    const mdia=await inner(trak,'mdia'),hdlr=await inner(mdia,'hdlr'),mdhd=await inner(mdia,'mdhd');
    if(!hdlr||!mdhd||text(await bytes(hdlr[0]+8,4),0)!=='soun')continue;
    const d=await bytes(mdhd[0],24);if(d.length<(d[0]===1?24:16))return null;
    const rate=be(d,d[0]===1?20:12),stsd=await inner(await inner(await inner(mdia,'minf'),'stbl'),'stsd');
    return stsd&&text(await bytes(stsd[0]+12,4),0)==='mp4a'?aac(rate):found(rate);
   }
   return null;
  }
  if(head[0]===255&&(head[1]&246)===240)return aac([96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350][head[2]>>2&15]);
  // MP3: two frame headers in a row that agree.
  const scan=await bytes(at,65536);
  const frame=p=>{
   const version=scan[p+1]>>3&3,layer=scan[p+1]>>1&3,bit=scan[p+2]>>4,index=scan[p+2]>>2&3;
   if(scan[p]!==255||(scan[p+1]&224)!==224||version===1||!layer||!bit||bit===15||index===3)return null;
   const rate=[44100,48000,32000][index]/(version===3?1:version===2?2:4),v1=version===3;
   const kbps=(v1?[[32,40,48,56,64,80,96,112,128,160,192,224,256,320],[32,48,56,64,80,96,112,128,160,192,224,256,320,384],[32,64,96,128,160,192,224,256,288,320,352,384,416,448]]:[[8,16,24,32,40,48,56,64,80,96,112,128,144,160],[8,16,24,32,40,48,56,64,80,96,112,128,144,160],[32,48,56,64,80,96,112,128,144,160,176,192,224,256]])[layer-1][bit-1];
   const pad=scan[p+2]>>1&1;
   return {rate,length:layer===3?(Math.floor(12000*kbps/rate)+pad)*4:Math.floor((layer===1&&!v1?72000:144000)*kbps/rate)+pad};
  };
  for(let p=0;p+4<scan.length;p++){const a=frame(p);if(a&&frame(p+a.length)?.rate===a.rate)return {rate:a.rate};}
  return null;
 }
 function wavSource(blob,info,tools){
  const {channels,rate,bits,float,blockAlign,dataStart,frames}=info,sample=tools.sampleReader(info),width=bits/8;
  return {frames,rate,channels,bits,float,format:float?'wav32f':bits<=16?'wav16':'wav24',raw:{blob,dataStart,blockAlign,bits,float},
   async read(from,count){
    const view=new DataView(await blob.slice(dataStart+from*blockAlign,dataStart+(from+count)*blockAlign).arrayBuffer());
    return Array.from({length:channels},(_,c)=>{const x=new Float32Array(count);for(let i=0,p=c*width;i<count;i++,p+=blockAlign)x[i]=sample(view,p);return x;});
   }};
 }
 const limits=source=>{
  if(source.rate<8000||source.rate>192000)throw Error('Selecting ranges works from 8 to 192 kHz; this file is '+source.rate/1000+' kHz.');
  if(source.frames/source.rate>MAX_SECONDS)throw Error('This recording is '+(source.frames/source.rate/60).toFixed(1)+' minutes; the limit is 10 minutes.');
  return source;
 };
 // A picked file as samples at its own rate. convert is passed only once the user has allowed the converter.
 async function open(file,{tools,decode,convert=null,busy={}}){
  const info=await tools.wavInfo(file);
  if(info)return limits(wavSource(file,info,tools));
  if(convert){const wav=await convert(file),made=await tools.wavInfo(wav);if(!made)throw Error('The converter could not read this file.');return limits(wavSource(wav,made,tools));}
  if(file.size>128*MiB)throw Error('Files of this type can be up to 128 MB. WAV files can be any size.');
  const found=await fileRate(file);
  if(!found||!decode||found.rate<8000||found.rate>192000)throw needsConverter('This browser cannot read this file at its original sample rate on its own.');
  if(busy.decoding)throw Error('The previous file is still being released from memory. Try again in a moment.');
  let audio;busy.decoding=true;
  try{audio=await decode(await file.arrayBuffer(),found.rate);}catch{throw needsConverter('This browser cannot read this file type on its own.');}finally{busy.decoding=false;}
  if(audio.sampleRate!==found.rate)throw needsConverter('This browser would change the sample rate of this file.');
  const channels=audio.numberOfChannels;if(channels!==1&&channels!==2)throw Error('This file has '+channels+' channels. Mono and stereo work here.');
  const data=Array.from({length:channels},(_,c)=>audio.getChannelData(c)),bits=found.bits===16?16:24;
  return limits({frames:audio.length,rate:audio.sampleRate,channels,bits:found.bits||null,float:false,decoded:true,format:bits===16?'wav16':'wav24',
   async read(from,count){return data.map(x=>x.subarray(from,from+count));}});
 }

 /* ---- The Trim screen ---- */
 function screen({template,host,icon,F,Q,T,E,R}){
  const flow=template.content.firstElementChild.cloneNode(true),el=name=>flow.querySelector('[data-el="'+name+'"]');
  const clock=(f,rate)=>R.formatTime(f,rate);
  let file=null,source=null,picker=null,history=null,converter=null,token=0,edits=0,state='setup',url='';
  flow.querySelector('.qf-flow-head').prepend(icon);
  el('input').id='trim-input';el('pick').htmlFor='trim-input';
  const say=(name,text,bad=false)=>{el(name).textContent=text;el(name).classList.toggle('bad',bad);};
  const mode=()=>flow.querySelector('input[name=trim-mode]:checked').value;
  const fadeMs=()=>{const v=Number(el('fade').value);return Number.isFinite(v)?Math.min(50,Math.max(0,v)):5;};
  const fadeFrames=()=>Math.round(source.rate*fadeMs()/1000);
  const parts=()=>E.segments(mode(),picker.ranges,source.frames,source.rate);

  function stale(){if(url)URL.revokeObjectURL(url);url='';el('result').hidden=true;const a=el('result-audio');a.pause();T.previewFallback(a,null);a.removeAttribute('src');el('download').removeAttribute('href');}
  function update(){
   edits++;stale();say('message','');
   let text,ok=false;
   try{const list=parts(),total=list.reduce((n,s)=>n+s.end-s.start,0);ok=true;text='Result: '+clock(total,source.rate)+' of '+clock(source.frames,source.rate)+(list.length>1?', joined from '+list.length+' parts':'')+'.';}
   catch(e){text=!picker.ranges.length?'Select at least one range.':/entire/.test(e.message)?'That would cut the whole recording. Select less.':e.message;}
   say('readout',text,!ok);
   el('save').disabled=el('play-result').disabled=!ok||state==='working';
   el('undo').disabled=!history.canUndo;el('redo').disabled=!history.canRedo;
  }
  const snapshot=()=>({mode:mode(),fade:fadeMs(),ranges:picker.ranges});
  function record(){const now=snapshot();if(JSON.stringify(now)!==JSON.stringify(history.current))history.push(now);update();}
  function restore(value,done){
   flow.querySelector('input[name=trim-mode][value='+value.mode+']').checked=true;el('fade').value=value.fade;picker.tone(value.mode);picker.set(value.ranges);update();say('message',done);
  }

  function forget(){
   token++;converter?.terminate();converter=null;stale();picker?.destroy();picker=source=history=file=null;el('panel').hidden=true;el('hint').hidden=true;el('convert-row').hidden=true;el('convert').checked=false;el('input').value='';
  }
  function reset(){forget();el('work').hidden=true;el('drop').hidden=false;say('status','');}
  async function load(){
   const mine=++token,live=()=>mine===token,f=file;
   el('convert-row').hidden=true;say('status','Reading your file…');
   try{
    if(f.size<12)throw Error('That file is empty. Choose another one.');
    const convert=el('convert').checked?input=>Q.convertToWav(input,{started:w=>{converter=w;},status:t=>{if(live())say('status',/^Downloading/.test(t)?'Downloading the converter…':'Converting to WAV…');}}):null;
    const opened=await open(f,{tools:T,decode:Q.browserDecoder(),convert,busy:Q.busy});if(!live())return;
    const peaks=await R.summarize(opened,{live,onProgress:(i,n)=>{if(live())say('status','Drawing the waveform: '+Math.floor(100*i/n)+'%');}});if(!peaks||!live())return;
    source=opened;say('status','');
    el('meta').textContent=[F.clock(source.frames/source.rate),source.channels===1?'Mono':'Stereo',source.rate/1000+' kHz',source.bits?source.bits+'-bit'+(source.float?' float':''):'',F.megabytes(f.size)].filter(Boolean).join(' · ');
    const ranges=[{start:Math.round(source.frames/4),end:Math.max(Math.round(source.frames/4)+1,Math.round(source.frames*3/4))}];
    el('panel').hidden=false;el('hint').hidden=false;
    el('format').value=source.format;
    picker=R.create(el('picker'),{source,peaks,editor:E,ranges,multi:true,tone:mode(),name:'Selection',onChange:update,onCommit:record});
    history=E.history(snapshot());update();
   }catch(e){
    if(!live())return;
    if(e.needsConverter){el('convert-row').hidden=false;say('status',e.message+' Allow the converter to open it.',true);}
    else say('status',el('convert').checked?'The converter could not open this file. '+e.message:e.message,true);
   }
  }
  function choose(f){
   if(state==='working'||!f)return;
   forget();file=f;el('drop').hidden=true;el('work').hidden=false;el('name').textContent=f.name;el('meta').textContent=F.megabytes(f.size);load();
  }

  async function save(){
   if(!source||state==='working')return;
   const mine=token,live=()=>mine===token;picker.pause();stale();
   const busy=v=>{state=v?'working':'setup';for(const x of flow.querySelectorAll('[data-el="panel"] button,[data-el="panel"] input,[data-el="panel"] select,[data-el="replace"]'))x.disabled=v;};
   try{
    const list=parts(),fade=fadeFrames(),format=el('format').value,made=edits;busy(true);say('message','Preparing the file…');
    const out=await E.renderSegments(source,list,{fade,format,live,onProgress:(i,n)=>say('message','Preparing: '+Math.floor(100*i/n)+'%')});
    busy(false);if(!out||!live())return;
    // The waveform stays usable while saving, so the selection may have moved on.
    const changed=made!==edits;update();if(changed)return say('message','The selection changed meanwhile. Press “Make the trimmed file” again.');
    url=URL.createObjectURL(out.blob);
    const audio=el('result-audio');audio.src=url;T.previewFallback(audio,out.blob);
    el('download').href=url;el('download').download=F.outputName(file.name,'trimmed');
    el('facts').textContent=[clock(out.frames,out.rate),out.rate/1000+' kHz',out.channels===1?'mono':'stereo',{wav16:'16-bit',wav24:'24-bit',wav32f:'32-bit float'}[format],F.megabytes(out.blob.size)].join(' · ')+(out.clippedSamples?' · '+out.clippedSamples+' samples went over full scale and were limited to it':'')+'. Your original file is unchanged.';
    el('result').hidden=false;say('message','Your trimmed audio is ready. Nothing is saved yet.');el('download').focus({preventScroll:true});el('result').scrollIntoView({block:'nearest'});
   }catch(e){busy(false);if(live()){update();say('message',e.message,true);}}
  }

  el('download').before?.(T.previewButton(el('result-audio')));
  el('input').addEventListener('change',()=>choose(el('input').files[0]));
  el('replace').addEventListener('click',()=>el('input').click());
  el('another').addEventListener('click',()=>{if(state!=='working'){reset();el('title').focus({preventScroll:true});scrollTo(0,0);}});
  el('convert').addEventListener('change',()=>{if(el('convert').checked&&file)load();});
  flow.addEventListener('dragover',e=>{e.preventDefault();flow.classList.add('dragging');});flow.addEventListener('dragleave',e=>{if(!flow.contains(e.relatedTarget))flow.classList.remove('dragging');});
  flow.addEventListener('drop',e=>{e.preventDefault();flow.classList.remove('dragging');choose(e.dataTransfer.files[0]);});
  for(const radio of flow.querySelectorAll('input[name=trim-mode]'))radio.addEventListener('change',()=>{picker.tone(mode());picker.pause();record();});
  el('fade').addEventListener('change',()=>{el('fade').value=fadeMs();record();});
  el('format').addEventListener('change',()=>{stale();say('message','');});
  el('undo').addEventListener('click',()=>{restore(history.undo(),'Undone.');});
  el('redo').addEventListener('click',()=>{restore(history.redo(),'Redone.');});
  el('play-result').addEventListener('click',()=>picker.play(parts(),fadeFrames()));
  el('save').addEventListener('click',save);
  // Listen on the page: a button that has just been disabled drops the focus there.
  document.addEventListener('keydown',e=>{
   if(flow.hidden||!(e.ctrlKey||e.metaKey)||!history||state==='working'||e.target.matches('input[type=text],input[type=number]'))return;
   const key=e.key.toLowerCase(),redo=key==='y'||key==='z'&&e.shiftKey;if(key!=='z'&&!redo)return;
   e.preventDefault();restore(redo?history.redo():history.undo(),redo?'Redone.':'Undone.');
  });
  host.append(flow);
  return {choose,get state(){return state;},summary:()=>''};
 }
 return {fileRate,wavSource,open,screen};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLTrim=api;})(typeof globalThis!=='undefined'?globalThis:this);
