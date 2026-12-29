const $=id=>document.getElementById(id);
const RUNTIME="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/";
let busy=false,cancelled=false,urls=[],outputs=[],session=null;
const status=s=>{$('status').textContent=s;};
function clear(){for(const u of urls)URL.revokeObjectURL(u);urls=[];outputs=[];$('tracks').replaceChildren();$('zip').disabled=true;$('progress').value=0;}
function download(buffer,name,type){const url=URL.createObjectURL(new Blob([buffer],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function setBusy(v){busy=v;for(const id of ['run','clear','model-kind','model-file','audio-file','mode','consent'])$(id).disabled=v;$('cancel').disabled=!v;}
function track(item){const row=document.createElement('div');row.className='track';const label=document.createElement('strong');label.textContent=item.name+' · '+item.outOfRangeSamples+' out-of-range samples';const player=document.createElement('audio');player.controls=true;player.preload='none';player.src=URL.createObjectURL(new Blob([item.buffer],{type:'audio/wav'}));urls.push(player.src);const button=document.createElement('button');button.className='secondary';button.textContent='Save '+item.name+'.wav';button.addEventListener('click',()=>download(item.buffer,item.name+'.wav','audio/wav'));row.append(label,player,button);$('tracks').append(row);}
$('clear').addEventListener('click',()=>{if(!busy){clear();status('Results cleared.');}});
$('cancel').addEventListener('click',()=>{cancelled=true;status('Cancellation requested; waiting for current model operation.');});
$('zip').addEventListener('click',()=>{if(busy||!outputs.length)return;try{download(TLTools.zipStore(outputs.map(x=>({name:x.name+'.wav',buffer:x.buffer}))),'tone-legion-stems.zip','application/zip');}catch(e){status('ZIP unavailable: '+e.message+'. Use individual WAV exports.');}});
$('run').addEventListener('click',async()=>{
 if(busy)return;clear();cancelled=false;setBusy(true);
 try{
  const model=$('model-file').files[0],audio=$('audio-file').files[0],rows=Number($('model-kind').value),mode=$('mode').value;
  if(!model||!audio)throw Error('Choose the ONNX model and WAV file first.');
  if(!$('consent').checked)throw Error('Allow the runtime download to continue.');
  const names={4:'htdemucs_fp16weights.onnx',6:'htdemucs_6s_fp16weights.onnx'};
  if(![4,6].includes(rows)||model.name!==names[rows]||model.size<1000000||model.size>350000000)throw Error('Choose the exact all-stem model named '+names[rows]+'. This filename check is not cryptographic verification.');
  if(audio.size>128*1024*1024)throw Error('WAV exceeds 128 MiB.');
  status('Loading pinned ONNX Runtime Web (third-party download) …');
  const ort=await import(RUNTIME+'ort.min.mjs');
  ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths=RUNTIME;
  if(cancelled)throw Error('Separation cancelled.');
  status('Initializing the local model. This may use substantial memory …');
  session=await ort.InferenceSession.create(new Uint8Array(await model.arrayBuffer()),{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  if(!session.inputNames.includes('mix')||!session.outputNames.includes('stems'))throw Error('Incompatible model: expected mix input and stems output.');
  if(cancelled)throw Error('Separation cancelled.');
  status('Preparing local audio at 44.1 kHz …');
  const prepared=TLStems.prepare(await audio.arrayBuffer());
  const result=await TLStems.separate(prepared.mix,rows,async(chunk,dims)=>{
   const tensor=new ort.Tensor('float32',chunk,dims);let out;
   try{out=await session.run({mix:tensor});if(!out.stems)throw Error('Missing model stems output.');return {data:new Float32Array(out.stems.data),dims:Array.from(out.stems.dims)};}
   finally{if(typeof tensor.dispose==='function')tensor.dispose();if(out)for(const t of Object.values(out))if(typeof t.dispose==='function')t.dispose();}
  },{onProgress:(i,n)=>{$('progress').max=n;$('progress').value=i-1;status('Running local model: segment '+i+' / '+n+' …');},isCancelled:()=>cancelled});
  if(cancelled)throw Error('Separation cancelled.');
  outputs=TLStems.outputs(result,mode);outputs.forEach(track);
  const bytes=outputs.reduce((s,x)=>s+x.buffer.byteLength,0);
  $('zip').disabled=bytes>TLTools.MAX_OUTPUT-65536;$('progress').value=$('progress').max;
  status(outputs.length+' output(s) · '+result.chunks+' segment(s) · 44.1 kHz stereo float WAV. '+($('zip').disabled?'Individual downloads only (ZIP limit).':'Ready for export.')+'\nExperimental model estimates; not independently validated.');
 }catch(err){clear();status('Error: '+(err.message||String(err)));}
 finally{if(session){try{await session.release();}catch{}session=null;}setBusy(false);}
});
