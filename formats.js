/* Original bounded audio conversion planning and validation. */
(function(root){const api=(function formatFactory(){
 'use strict';
 const MiB=1048576,MAX_INPUT=128*MiB,MAX_OUTPUT=128*MiB,MAX_DURATION=600;
 const profiles={
 wav16:{label:'WAV PCM 16-bit',ext:'wav',mux:'wav',codec:'pcm_s16le',width:2,mime:'audio/wav'},
 wav24:{label:'WAV PCM 24-bit',ext:'wav',mux:'wav',codec:'pcm_s24le',width:3,mime:'audio/wav'},
 wav32f:{label:'WAV float32 (restoration working format)',ext:'wav',mux:'wav',codec:'pcm_f32le',width:4,mime:'audio/wav'},
 aiff16:{label:'AIFF PCM 16-bit',ext:'aiff',mux:'aiff',codec:'pcm_s16be',width:2,mime:'audio/aiff'},
 aiff24:{label:'AIFF PCM 24-bit',ext:'aiff',mux:'aiff',codec:'pcm_s24be',width:3,mime:'audio/aiff'},
 flac:{label:'FLAC 24-bit lossless',ext:'flac',mux:'flac',codec:'flac',width:3,extra:['-sample_fmt','s32','-bits_per_raw_sample','24'],mime:'audio/flac'},
 mp3:{label:'MP3 320 kbps',ext:'mp3',mux:'mp3',codec:'libmp3lame',rates:[44100,48000],extra:['-b:a','320k'],mime:'audio/mpeg'},
 m4a:{label:'M4A AAC 256 kbps',ext:'m4a',mux:'ipod',codec:'aac',rates:[44100,48000],extra:['-b:a','256k'],mime:'audio/mp4'},
 aac:{label:'Raw AAC ADTS 256 kbps',ext:'aac',mux:'adts',codec:'aac',rates:[44100,48000],extra:['-b:a','256k'],mime:'audio/aac'},
 alac:{label:'M4A ALAC lossless',ext:'m4a',mux:'ipod',codec:'alac',width:3,extra:['-sample_fmt','s32p'],mime:'audio/mp4'},
 ogg:{label:'Ogg Vorbis quality 6',ext:'ogg',mux:'ogg',codec:'libvorbis',rates:[44100,48000],extra:['-q:a','6'],mime:'audio/ogg'},
 opus:{label:'Ogg Opus 160 kbps',ext:'opus',mux:'opus',codec:'libopus',rates:[48000],extra:['-b:a','160k'],mime:'audio/ogg'},
 wma:{label:'WMA v2 192 kbps',ext:'wma',mux:'asf',codec:'wmav2',rates:[44100,48000],extra:['-b:a','192k'],mime:'audio/x-ms-wma'},
 caf:{label:'CAF PCM 24-bit',ext:'caf',mux:'caf',codec:'pcm_s24le',width:3,mime:'audio/x-caf'},
 au:{label:'AU PCM 16-bit',ext:'au',mux:'au',codec:'pcm_s16be',width:2,mime:'audio/basic'}
 };
 const rates=[8000,11025,12000,16000,22050,24000,32000,44100,48000,88200,96000,176400,192000];
 function probeSummary(raw){
  if(!raw||!Array.isArray(raw.streams))throw Error('Invalid media probe response.');
  const a=raw.streams.find(s=>s.codec_type==='audio');if(!a)throw Error('No audio stream found.');
  const rate=Number(a.sample_rate),channels=Number(a.channels),duration=Number(a.duration)>0?Number(a.duration):Number(raw.format?.duration);
  if(!Number.isSafeInteger(rate)||rate<1||rate>768000||!Number.isSafeInteger(channels)||channels<1||channels>64)throw Error('Unsupported source stream metadata.');
  return {codec:String(a.codec_name||'unknown'),container:String(raw.format?.format_name||'unknown'),rate,channels,duration:Number.isFinite(duration)&&duration>0?duration:null,streamIndex:a.index};
 }
 function plan(input,{profile='wav32f',rate='keep',channels='keep',start=0,duration=null}={}){
  const p=profiles[profile];if(!Object.hasOwn(profiles,profile)||!p)throw Error('Unknown export profile.');
  if(!input||!Number.isSafeInteger(input.rate)||input.rate<1||!Number.isSafeInteger(input.channels)||input.channels<1)throw Error('Invalid input metadata.');
  if(!['keep','mono','stereo'].includes(channels))throw Error('Invalid channel option.');
  const outChannels=channels==='keep'?input.channels:channels==='mono'?1:2;
  if(![1,2].includes(outChannels))throw Error('Select mono or stereo explicitly to downmix a multichannel recording.');
  let outRate=rate==='keep'?input.rate:Number(rate);const notes=[];
  if(rate==='keep'&&p.rates&&!p.rates.includes(outRate)){outRate=p.rates.includes(48000)?48000:p.rates[0];notes.push('This export profile uses '+outRate+' Hz instead of the source rate.');}
  if(!Number.isInteger(outRate)||outRate<8000||outRate>192000||rate!=='keep'&&!rates.includes(outRate)||p.rates&&!p.rates.includes(outRate))throw Error('Select an export sample rate supported by this profile (8–192 kHz; lossy profiles use 44.1/48 kHz, Opus 48 kHz).');
  if(!Number.isFinite(start)||start<0||input.duration!==null&&start>=input.duration)throw Error('Invalid clip start.');
  if(duration!==null&&(!Number.isFinite(duration)||duration<=0))throw Error('Invalid clip duration.');
  const length=duration===null?(input.duration===null?null:input.duration-start):duration;
  if(length===null||length<=0||length>MAX_DURATION)throw Error('Choose an explicit clip up to 600 seconds; unknown or longer durations need a selection.');
  if(input.duration!==null&&length>input.duration-start+.05)throw Error('Selection extends past the source.');
  // Conservative decoded/output envelope: compressed profiles are also bounded.
  const pcmBytes=Math.ceil(length*outRate*outChannels*(p.width||4))+65536;
  if(pcmBytes>MAX_OUTPUT)throw Error('Estimated audio exceeds 128 MiB; use a shorter clip, smaller rate or mono.');
  if(outRate!==input.rate&&!notes.length)notes.push('Sample rate converted from '+input.rate+' to '+outRate+' Hz.');
  if(outChannels!==input.channels)notes.push('Channel conversion from '+input.channels+' to '+outChannels+'; surround downmix may alter the mix.');
  const args=['-hide_banner','-v','error','-y','-protocol_whitelist','file','-i','/tl-input','-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-map_chapters','-1'];
  if(start)args.push('-ss',start.toFixed(6));
  args.push('-t',length.toFixed(6),'-ac',String(outChannels),'-ar',String(outRate),'-c:a',p.codec,...(p.extra||[]),'-fs',String(MAX_OUTPUT),'-f',p.mux,'/tl-output');
  return {profile,rate:outRate,channels:outChannels,start,duration:length,pcmBytes,args,notes,ext:p.ext,mime:p.mime};
 }
 function outputName(name,p,index=0){const base=String(name).replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9_.-]/g,'_').slice(0,90)||'audio';return String(index+1).padStart(2,'0')+'-'+base+'-'+p.profile+'.'+p.ext;}
 function checkOutput(meta,p,bytes){
  if(!Number.isSafeInteger(bytes)||bytes<16||bytes>=MAX_OUTPUT)throw Error('Empty or oversized output; no complete export.');
  if(meta.rate!==p.rate||meta.channels!==p.channels||meta.duration===null)throw Error('Output metadata does not match the plan.');
  const lossy=!!profiles[p.profile].rates,tolerance=lossy?.15:Math.max(.002,2/p.rate);
  if(Math.abs(meta.duration-p.duration)>tolerance)throw Error('Output duration mismatch; possible truncation or unsupported codec.');
  return true;
 }
 function probeArgs(path){if(!['/tl-input','/tl-output','/tl-decoded',VIDEO].includes(path))throw Error('Invalid virtual path.');return ['-v','error','-protocol_whitelist','file','-show_streams','-show_format','-of','json','-o','/tl-probe.json',path];}
 // Sound from a video. The video is read in place, so it can be far larger than what is held in memory.
 const MAX_VIDEO=4096*MiB,MAX_AUDIO=256*MiB,VIDEO='/video/in';
 // Sound types that can be saved exactly as they are, and the file each one goes in.
 const AS_IS={aac:['m4a','ipod','audio/mp4'],alac:['m4a','ipod','audio/mp4'],mp3:['mp3','mp3','audio/mpeg'],opus:['opus','opus','audio/ogg'],vorbis:['ogg','ogg','audio/ogg'],flac:['flac','flac','audio/flac'],pcm_s16le:['wav','wav','audio/wav'],pcm_s24le:['wav','wav','audio/wav'],pcm_f32le:['wav','wav','audio/wav']};
 const TOO_BIG='The sound of this video is too long to save in this format here. Choose MP3 or Original.';
 function extractPlan(input,format){
  if(!['original','m4a','mp3','wav16'].includes(format))throw Error('Unknown export profile.');
  const notes=[],args=['-hide_banner','-v','error','-y','-protocol_whitelist','file','-i',VIDEO,'-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-map_chapters','-1'];
  let kept=format==='original'?AS_IS[input.codec]:null,profile=format,ext,mux,mime,label;
  if(format==='original'&&!kept){profile='wav16';notes.push('The sound in this video ('+input.codec+') cannot be saved as it is, so it was saved as WAV.');}
  if(kept){[ext,mux,mime]=kept;label='Original '+input.codec.replace(/^pcm.*/,'PCM').toUpperCase()+', not re-encoded';args.push('-c:a','copy');}
  else{
   const p=profiles[profile];({ext,mux,mime,label}=p);
   let {channels,rate}=input;
   if(channels>2){channels=2;args.push('-ac','2');notes.push('Surround sound was mixed down to stereo.');}
   if(p.rates&&!p.rates.includes(rate)){rate=48000;args.push('-ar','48000');}
   if(profile==='wav16'&&input.duration&&input.duration*rate*channels*2>MAX_AUDIO)throw Error(TOO_BIG);
   args.push('-c:a',p.codec,...(p.extra||[]));
  }
  args.push('-fs',String(MAX_AUDIO),'-f',mux,'/tl-output');
  return {args,ext,mime,label,notes,copied:!!kept};
 }
 return {profiles,rates,probeSummary,plan,outputName,checkOutput,probeArgs,extractPlan,MAX_INPUT,MAX_OUTPUT,MAX_DURATION,MAX_VIDEO,MAX_AUDIO,VIDEO,TOO_BIG};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLFormats=api;})(typeof globalThis!=='undefined'?globalThis:this);
