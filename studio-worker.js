importScripts('analyzer.js','tools.js','studio.js');
let busy=false;
const status=(message,progress=null,max=null)=>self.postMessage({type:'status',message,progress,max});
function named(file,i){return String(i+1).padStart(2,'0')+'-'+(file.name.replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,70)||'audio')+'-restored.wav';}
async function read(file,max=128*1048576){if(!file||file.size>max)throw Error('Missing file or input byte limit exceeded.');return file.arrayBuffer();}
self.onmessage=async event=>{
 if(busy)return;busy=true;const m=event.data;
 try{
  if(m.type==='scan'){status('Scanning selected source…');const r=TLStudio.analyzeRepair(await read(m.file));self.postMessage({type:'scan',report:r});}
  else if(m.type==='chain'||m.type==='batch'){
   const files=m.type==='chain'?[m.file]:m.files,stages=TLStudio.validateChain(m.stages);
   if(!Array.isArray(files)||!files.length||files.length>16||files.some(f=>!f)||files.reduce((s,f)=>s+f.size,0)>128*1048576)throw Error('Choose 1–16 WAVs, maximum 128 MiB total input.');
   const outputs=[],reports=[];let bytes=0;
   for(let i=0;i<files.length;i++){
    const f=files[i];
    try{
     const r=TLStudio.chain(await read(f),stages,{onProgress:(j,n,mode)=>status('File '+(i+1)+' / '+files.length+' · '+mode+' · '+j+' / '+n,i*n+j,files.length*n)});
     if(bytes+r.buffer.byteLength>128*1048576)throw Error('Batch output budget exceeded (128 MiB). Process fewer files per batch.');
     const name=named(f,i),{buffer,...report}=r;bytes+=buffer.byteLength;outputs.push({name,blob:new Blob([buffer],{type:'audio/wav'})});reports.push({source:TLTools.cleanName(f.name),output:name,ok:true,...report});
    }catch(err){reports.push({source:TLTools.cleanName(f.name),ok:false,error:String(err.message||err)});}
   }
   self.postMessage({type:'done',outputs,meta:{operation:m.type,files:reports,successful:outputs.length,total:files.length,outputBytes:bytes}});
  }else if(m.type==='mix'){
   if(!Array.isArray(m.tracks)||m.tracks.length<1||m.tracks.length>8||m.tracks.reduce((s,t)=>s+t.file.size,0)>384*1048576)throw Error('Choose 1–8 aligned WAVs, maximum 384 MiB total input.');
   status('Reading aligned stems…');
   const tracks=[];for(const t of m.tracks){const {file,...settings}=t;tracks.push({...settings,buffer:await read(file,256*1048576)});}
   status('Rendering offline mix with peak headroom protection…');
   const r=TLStudio.mixer(tracks,m.options),{buffer,...meta}=r;self.postMessage({type:'done',outputs:[{name:'tone-legion-custom-mix.wav',blob:new Blob([buffer],{type:'audio/wav'})}],meta:{operation:'mix',...meta}});
  }else throw Error('Unknown studio task.');
 }catch(err){self.postMessage({type:'error',message:String(err.message||err)});}
 finally{busy=false;}
};
