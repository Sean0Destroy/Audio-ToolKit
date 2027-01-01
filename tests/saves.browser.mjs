// Nothing is saved until the visitor taps Download.
// Runs every tool in tests/saves.table.cjs in a real (headless) Chromium browser with its own empty profile,
// and watches what the browser really saves. The large AI models and FFmpeg are replaced by small stand-ins
// (the worker files only); the pages, buttons, players and saving code are the real ones.
//
//   node tests/saves.browser.mjs                 desktop and phone
//   CHROME=/path/to/browser SITE=/other/checkout ONLY=midi,trim SHOTS=dir node tests/saves.browser.mjs
import {spawn} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{entries,coverage,ROOT}=require('./saves.table.cjs');
const SITE=path.resolve(process.env.SITE||ROOT),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const CHROME=process.env.CHROME||['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Comet.app/Contents/MacOS/Comet','/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>fs.existsSync(p));
if(!CHROME)throw Error('No Chromium browser found: set CHROME.');

const STUBS=['stem-worker.js','roformer-worker.js','dpdfnet-worker.js','speech-worker.js','restore-worker.js','media-worker.js'];
const stub=fs.readFileSync(new URL('./saves.stub.js',import.meta.url));
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=http.createServer((q,res)=>{
 const name=decodeURIComponent(new URL(q.url,'http://x').pathname).slice(1)||'index.html',file=path.join(SITE,name);
 if(STUBS.includes(name)){res.writeHead(200,{'content-type':'text/javascript'});return res.end(stub);}
 if(!file.startsWith(SITE+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const BASE='http://127.0.0.1:'+server.address().port+'/';

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'atk-saves-')),profile=path.join(temp,'profile'),saved=path.join(temp,'saved');
fs.mkdirSync(profile);fs.mkdirSync(saved);
const browser=spawn(CHROME,['--headless=new','--remote-debugging-port=0','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding','about:blank'],{stdio:'ignore'});
let port;for(let i=0;i<150&&!port;i++){await sleep(200);try{port=fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];}catch{}}
if(!port){browser.kill();server.close();throw Error('The browser did not start.');}

async function connect(url,onEvent){
 const ws=new WebSocket(url),waiting=new Map();let id=0;await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
 ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){waiting.get(m.id)?.(m);waiting.delete(m.id);}else onEvent?.(m);};
 return {ws,send:(method,params={})=>new Promise((res,rej)=>{const n=++id;waiting.set(n,m=>m.error?rej(Error(method+': '+m.error.message)):res(m.result));ws.send(JSON.stringify({id:n,method,params}));})};
}
let downloads=[];
const root=await connect('ws://127.0.0.1:'+port+fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[1],m=>{if(m.method==='Browser.downloadWillBegin')downloads.push(m.params.suggestedFilename);});
await root.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:saved,eventsEnabled:true});

// Runs inside every page: counts programmatic saves, and gives the table its helpers.
function helpers(){
 window.__saves=[];
 const click=HTMLElement.prototype.click;
 HTMLElement.prototype.click=function(){const a=this.closest?.('a[download]');if(a)__saves.push(a.download);return click.call(this);};
 const dispatch=EventTarget.prototype.dispatchEvent;
 EventTarget.prototype.dispatchEvent=function(e){if(e.type==='click'&&this instanceof HTMLAnchorElement&&this.hasAttribute('download'))__saves.push(this.download);return dispatch.call(this,e);};
 const wav=(kind)=>{
  const rate=48000,frames=rate*2,ch=kind==='stereo'?2:1,b=new ArrayBuffer(44+frames*ch*2),d=new DataView(b);
  const text=(at,s)=>{for(let i=0;i<s.length;i++)d.setUint8(at+i,s.charCodeAt(i));};
  text(0,'RIFF');d.setUint32(4,b.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,ch,true);d.setUint32(24,rate,true);d.setUint32(28,rate*ch*2,true);d.setUint16(32,ch*2,true);d.setUint16(34,16,true);text(36,'data');d.setUint32(40,frames*ch*2,true);
  let seed=7;const noise=()=>{seed=(seed*48271)%2147483647;return seed/2147483647*2-1;};
  for(let i=0,p=44;i<frames;i++)for(let c=0;c<ch;c++,p+=2){
   let v=.4*Math.sin(i*.0288*(c+1));
   if(kind==='noisy')v=(i<rate*.6?0:v)+.02*noise();
   if(kind==='clipped')v=Math.max(-.6,Math.min(.6,v*1.6))/.6*.999;
   d.setInt16(p,Math.round(v*32767),true);
  }
  return b;
 };
 const $=s=>document.querySelector(s),sleep=ms=>new Promise(r=>setTimeout(r,ms));
 window.__t={$,sleep,all:s=>[...document.querySelectorAll(s)],
  until:async(fn,seconds=40)=>{for(let i=0;i<seconds*10;i++){try{if(fn())return;}catch{}await sleep(100);}throw Error('never happened: '+fn);},
  give:async(selector,files)=>{const input=$(selector),box=new DataTransfer();for(const f of files){const file=new File([wav(f.kind)],f.name,{type:/\.mp4$/.test(f.name)?'video/mp4':'audio/wav'});if(f.folder)Object.defineProperty(file,'webkitRelativePath',{value:f.folder});box.items.add(file);}
   Object.defineProperty(input,'files',{configurable:true,get:()=>box.files});input.dispatchEvent(new Event('change',{bubbles:true}));await sleep(150);}
 };
}

const sizes={desktop:{width:1180,height:1400,mobile:false,scale:1},phone:{width:390,height:1600,mobile:true,scale:2}};
const failures=[];let taps=0,ran=0;
const only=process.env.ONLY?.split(','),shots=process.env.SHOTS,wanted=process.env.SIZE?[process.env.SIZE]:Object.keys(sizes);
const covered=new Set(Object.values(entries).flatMap(e=>e.covers));
for(const name of coverage(SITE))if(!covered.has(name))failures.push('not covered by this test: '+name);

for(const size of wanted)for(const [name,entry] of Object.entries(entries)){
 if(only&&!only.includes(name))continue;
 const fail=what=>failures.push(size+' '+name+': '+what);
 const target=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
 const errors=[],page=await connect(target.webSocketDebuggerUrl,m=>{if(m.method==='Runtime.exceptionThrown')errors.push(String(m.params.exceptionDetails.exception?.description).split('\n')[0]);});
 const js=async expression=>{const r=await page.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(String(r.exceptionDetails.exception?.description||r.exceptionDetails.text).split('\n')[0]);return r.result.value;};
 const act=body=>js(`(async()=>{const t=__t;${body}})()`);
 // A real press, where the control is on the screen.
 const press=async selector=>{
  const at=await js(`(()=>{const el=${selector};el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return {x,y,ok:hit===el||el.contains(hit)};})()`);
  if(!at.ok)return false;
  for(const type of ['mousePressed','mouseReleased'])await page.send('Input.dispatchMouseEvent',{type,x:at.x,y:at.y,button:'left',clickCount:1});
  return true;
 };
 // Saves that are there on the screen now, and whether each one is usable.
 const shown=selector=>selector?js(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((el,i)=>({i,text:el.textContent.trim(),on:!!el.getClientRects().length&&!el.disabled&&(el.tagName!=='A'||el.hasAttribute('href'))})).filter(x=>x.on)`):[];
 try{
  ran++;
  await page.send('Page.enable');await page.send('Runtime.enable');
  const s=sizes[size];await page.send('Emulation.setDeviceMetricsOverride',{width:s.width,height:s.height,deviceScaleFactor:s.scale,mobile:s.mobile});
  await page.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+helpers+')()'});
  await page.send('Page.navigate',{url:BASE+entry.page});await sleep(900);
  downloads=[];
  if(entry.run)await act(entry.run);
  await sleep(700);
  // 1. The job is done and nothing has been saved.
  const auto=await js('__saves.slice()');
  if(downloads.length||auto.length)fail('saved without a tap: '+[...new Set([...downloads,...auto])].join(', '));
  const playing=await js(`[...document.querySelectorAll('audio')].filter(a=>!a.paused).length`);
  if(playing)fail('a result started playing by itself');
  const controls=await shown(entry.saves);
  if(entry.saves&&!controls.length)fail('no Download control after the job');
  for(const c of controls)if(!/download/i.test(c.text))fail('a control that saves does not say Download: "'+c.text+'"');
  // The word stands on nothing else.
  // (A page's other save buttons, such as "Download project", are tapped by their own entries.)
  const onPage=[...new Set(Object.values(entries).filter(e=>e.page.split('#')[0]===entry.page.split('#')[0]).map(e=>e.saves).filter(Boolean))].join(', ');
  const stray=await js(`(()=>{const saves=new Set(${onPage?`document.querySelectorAll(${JSON.stringify(onPage)})`:'[]'});return [...document.querySelectorAll(${JSON.stringify((entry.scope||'body')+' button, '+(entry.scope||'body')+' a')})].filter(el=>el.getClientRects().length&&!el.disabled&&(el.tagName!=='A'||el.hasAttribute('href'))&&!saves.has(el)&&/download/i.test(el.textContent)&&!el.closest('.site-nav,header')).map(el=>el.textContent.trim())})()`);
  if(stray.length)fail('says Download but does not save the result: '+stray.join(' | '));
  // 2. Preview and Download: both large enough, apart, on the screen.
  if(entry.preview){
   const previews=await shown(entry.preview);
   if(!previews.length)fail('no Preview control');
   else if(!/preview|pause/i.test(previews.at(-1).text))fail('the Preview control does not say Preview: "'+previews.at(-1).text+'"');
   const layout=await js(`(()=>{const boxes=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect()),a=boxes(${JSON.stringify(entry.preview)}),b=boxes(${JSON.stringify(entry.saves)}),all=[...a,...b];
    return {small:all.filter(r=>r.width<43.5||r.height<43.5).map(r=>Math.round(r.width)+'x'+Math.round(r.height)),touching:a.some(x=>b.some(y=>x.left<y.right+1&&y.left<x.right+1&&x.top<y.bottom+1&&y.top<x.bottom+1)),outside:all.some(r=>r.left<0||r.right>innerWidth+.5),sideways:document.documentElement.scrollWidth-innerWidth};})()`);
   if(layout.small.length)fail('smaller than 44 px: '+layout.small.join(', '));
   if(layout.touching)fail('Preview and Download touch');
   if(layout.outside||layout.sideways>0)fail('needs sideways scrolling ('+layout.sideways+' px)');
   if(previews.length){
    const last=`[...document.querySelectorAll(${JSON.stringify(entry.preview)})][${previews.at(-1).i}]`,sound=`[...document.querySelectorAll(${JSON.stringify((entry.scope||'body')+' audio')})].filter(a=>!a.paused).length`;
    await press(last);await sleep(500);const on=await js(sound);
    if(on!==1)fail('Preview did not play one sound (playing: '+on+')');
    else{await press(last);await sleep(300);if(await js(sound))fail('Preview did not pause');}
    if(downloads.length)fail('Preview saved a file');
   }
  }
  if(entry.unplayable&&!await js(`/cannot play/i.test(document.querySelector(${JSON.stringify(entry.scope||'body')}).innerText)`))fail('does not say that this format cannot be played');
  if(shots&&!failures.some(f=>f.startsWith(size+' '+name+':'))){fs.mkdirSync(shots,{recursive:true});
   await js(`document.querySelector(${JSON.stringify(entry.preview||entry.scope||'body')})?.scrollIntoView({block:'center'})`);await sleep(300);
   fs.writeFileSync(path.join(shots,size+'-'+name+'.png'),Buffer.from((await page.send('Page.captureScreenshot')).data,'base64'));}
  // 3. One tap, one file: on every control that saves.
  for(const c of controls){
   const before=downloads.length,el=`[...document.querySelectorAll(${JSON.stringify(entry.saves)})][${c.i}]`;
   if(!await press(el)){fail('"'+c.text+'" cannot be tapped');continue;}
   for(let i=0;i<40&&downloads.length===before;i++)await sleep(100);
   await sleep(300);taps++;
   if(downloads.length-before!==1)fail('one tap on "'+c.text+'" saved '+(downloads.length-before)+' files');
  }
  // 4. A changed setting leaves no old result behind a Download control.
  if(entry.change){
   await act(entry.change);await sleep(500);
   const left=await shown(entry.saves);
   if(left.length)fail('after a changed setting the old result can still be downloaded: '+left.map(x=>x.text).join(', '));
  }
  if(errors.length)fail('page error: '+errors[0]);
 }catch(e){fail(e.message.slice(0,220)+' | page says: '+await js(`(document.querySelector('#status,.qf-flow:not([hidden]) [data-el=message]')?.textContent||'').slice(0,160)`).catch(()=>''));}
 finally{page.ws.close();await fetch('http://127.0.0.1:'+port+'/json/close/'+target.id).catch(()=>{});}
}

await root.send('Browser.close').catch(()=>{});root.ws.close();await sleep(800);browser.kill();server.close();
try{fs.rmSync(temp,{recursive:true,force:true});}catch{}
console.log(failures.join('\n'));
console.log(ran+' tool runs, '+taps+' Download taps, '+failures.length+' failures');
process.exit(failures.length?1:0);
