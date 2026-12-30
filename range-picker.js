/* Shared waveform range picker: zoom, drag handles, typed times and preview.
   Every position is a whole sample frame, so what is selected is what gets saved. */
(function(root){const api=(function rangeFactory(){
 'use strict';
 const BUCKET=256;
 const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
 function formatTime(frame,rate){const ms=Math.round(frame*1000/rate),m=Math.floor(ms/60000);return m+':'+((ms%60000)/1000).toFixed(3).padStart(6,'0');}
 // "1:02.5", "62.5" and "62,5" are all the same moment. Null when it is not a time.
 function parseTime(text,rate){
  const m=/^\s*(?:(\d{1,3}):)?(\d{1,6}(?:[.,]\d*)?|[.,]\d+)\s*$/.exec(String(text));if(!m)return null;
  const seconds=Number(m[2].replace(',','.'));if(m[1]!==undefined&&seconds>=60)return null;
  return Math.round((Number(m[1]||0)*60+seconds)*rate);
 }
 // A range edge can never cross its other edge or a neighbouring range.
 function moveEdge(ranges,index,edge,frame,frames){
  const r=ranges[index],low=edge==='start'?(ranges[index-1]?.end??0):r.start+1,high=edge==='start'?r.end-1:(ranges[index+1]?.start??frames);
  return ranges.map((x,i)=>i===index?{...x,[edge]:clamp(Math.round(frame),low,high)}:{...x});
 }
 // "Start here" and "end here": marking past the other edge opens the range that way instead of crushing it.
 function markEdge(ranges,index,edge,frame,frames){
  const r=ranges[index],past=edge==='start'?frame>=r.end:frame<=r.start,other=edge==='start'?'end':'start';
  return moveEdge(past?moveEdge(ranges,index,other,edge==='start'?frames:0,frames):ranges,index,edge,frame,frames);
 }
 // A new range in free space: around the marker when it is free, otherwise in the widest gap.
 function freeRange(ranges,frames,marker){
  const gaps=[];let at=0;for(const r of [...ranges,{start:frames,end:frames}]){if(r.start-at>1)gaps.push([at,r.start]);at=r.end;}
  if(!gaps.length)return null;
  const [a,b]=gaps.find(([a,b])=>marker>=a&&marker<b)||gaps.reduce((x,y)=>y[1]-y[0]>x[1]-x[0]?y:x),length=Math.max(1,Math.min(b-a,Math.round(frames/10))),mid=marker>=a&&marker<b?marker:(a+b)/2;
  const start=clamp(Math.round(mid-length/2),a,b-length);return {start,end:start+length};
 }
 // Zoom so that the focus point stays where it is on screen.
 function zoomView(view,factor,focus,frames,min){
  const span=view.to-view.from,next=Math.round(clamp(span/factor,Math.min(min,frames),frames)),where=clamp((focus-view.from)/span,0,1);
  const from=clamp(Math.round(focus-where*next),0,frames-next);return {from,to:from+next};
 }
 // Lowest and highest sample of every 256 frames, over all channels, for the whole file.
 async function summarize(source,{live=()=>true,onProgress=()=>{}}={}){
  const out=new Float32Array(Math.ceil(source.frames/BUCKET)*2),step=BUCKET*256;
  for(let at=0;at<source.frames;at+=step){
   if(!live())return null;
   const count=Math.min(step,source.frames-at),tracks=await source.read(at,count);
   for(let i=0;i<count;i+=BUCKET){let low=0,high=0;for(const t of tracks)for(let k=i,end=Math.min(count,i+BUCKET);k<end;k++){const v=t[k];if(!Number.isFinite(v))throw Error('This file has damaged samples (NaN or Infinity), so it cannot be used. Export it again from the program that made it.');if(v<low)low=v;else if(v>high)high=v;}const b=(at+i)/BUCKET*2;out[b]=low;out[b+1]=high;}
   onProgress(at+count,source.frames);
   await new Promise(done=>setTimeout(done));
  }
  return out;
 }

 /* ---- The component ---- */
 const TONES={keep:{inside:'#72e5e7',outside:'#46555e',fill:'rgba(114,229,231,.14)',edge:'#72e5e7'},cut:{inside:'#ff8f7a',outside:'#72e5e7',fill:'rgba(255,110,90,.17)',edge:'#ff8f7a'},noise:{inside:'#c3a6ff',outside:'#56707b',fill:'rgba(165,125,255,.2)',edge:'#c3a6ff'}};
 let uid=0;
 function create(host,{source,peaks,editor,ranges=[],multi=false,tone='keep',name='Selection',onChange=()=>{},onCommit=()=>{}}){
  const {frames,rate}=source,min=Math.max(64,Math.round(rate*.02)),id='rp'+(++uid);
  const copy=list=>list.map(r=>({start:r.start,end:r.end}));
  let list=copy(ranges),saved=JSON.stringify(list),active=0,view={from:0,to:frames},marker=0,head=null,edge='start',detail=null,asked='',playing=null,url='',run=0,dead=false;
  const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
  const button=(text,label,action)=>{const b=make('button','secondary rp-btn',text);b.type='button';if(label)b.setAttribute('aria-label',label);b.addEventListener('click',action);return b;};
  const box=make('div','rp '+tone),bar=make('div','rp-bar'),stage=make('div','rp-stage'),canvas=make('canvas'),grips=make('div','rp-grips'),pan=make('input','rp-pan'),ticks=make('div','rp-ticks'),chips=make('div','rp-chips'),fields=make('div','rp-fields'),transport=make('div','rp-bar'),message=make('p','rp-msg'),audio=make('audio');
  box.setAttribute('role','group');box.setAttribute('aria-label',name+' on the waveform');
  // The waveform is the playback marker's own slider, beside the handles rather than around them.
  canvas.tabIndex=0;canvas.setAttribute('role','slider');canvas.setAttribute('aria-label','Playback marker');canvas.setAttribute('aria-valuemin','0');canvas.setAttribute('aria-valuemax',String(frames/rate));
  pan.type='range';pan.min=0;pan.setAttribute('aria-label','Scroll the waveform');
  message.setAttribute('role','status');audio.preload='auto';audio.volume=.8;
  const zoomIn=button('Zoom +','Zoom in',()=>zoom(2)),zoomOut=button('Zoom −','Zoom out',()=>zoom(.5)),fit=button('Fit all','',()=>{view={from:0,to:frames};render();}),show=button('Zoom to selection','',()=>{const r=list[active];if(!r)return;const pad=Math.max(min/2,Math.round((r.end-r.start)*.1)),span=Math.min(frames,Math.max(min,r.end-r.start+2*pad)),from=clamp(Math.round((r.start+r.end-span)/2),0,frames-span);view={from,to:from+span};render();});
  bar.append(zoomOut,zoomIn,show,fit);
  stage.append(canvas,grips);
  const field=(which,label)=>{const l=make('label','',label),input=make('input');input.type='text';input.inputMode='decimal';input.autocomplete='off';input.spellcheck=false;input.id=id+'-'+which;l.htmlFor=input.id;l.append(input);
   input.addEventListener('change',()=>typed(which,input));input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();typed(which,input);}});return {l,input};};
  const start=field('start','Start'),end=field('end','End');
  const add=button(multi?'Add range':'Select a range','',()=>{const r=freeRange(list,frames,marker);if(!r||multi&&list.length>=editor.MAX_RANGES){say(r?'That is the most ranges one edit can hold.':'There is no free space for another range.');return;}list.push(r);list.sort((a,b)=>a.start-b.start);active=list.indexOf(r);render();commit();});
  const remove=button(multi?'Remove range':'Clear','',()=>removeActive());
  fields.append(start.l,end.l,add,remove);
  const playSel=button('Play selection','',()=>{const r=list[active];if(r)play([r]);}),playMark=button('Play from marker','',()=>play([{start:marker<frames?marker:0,end:frames}])),stop=button('Stop','',()=>audio.pause());
  transport.append(playSel,playMark,stop);
  box.append(bar,stage,pan,ticks,chips,fields,transport,message,audio);host.append(box);

  const say=text=>{message.textContent=text;};
  const width=()=>stage.clientWidth||1,toX=f=>(f-view.from)/(view.to-view.from)*width(),toFrame=x=>clamp(Math.round(view.from+x/width()*(view.to-view.from)),0,frames);
  const inside=f=>list.findIndex(r=>f>=r.start&&f<r.end);

  function draw(){
   const w=stage.clientWidth,h=stage.clientHeight,k=Math.min(2,root.devicePixelRatio||1);if(!w||!h)return;
   if(canvas.width!==Math.round(w*k)||canvas.height!==Math.round(h*k)){canvas.width=Math.round(w*k);canvas.height=Math.round(h*k);}
   const c=canvas.getContext('2d'),colors=TONES[box.dataset.tone||tone],span=view.to-view.from,per=span/w;c.setTransform(k,0,0,k,0,0);c.clearRect(0,0,w,h);
   for(const r of list){const a=Math.max(0,toX(r.start)),b=Math.min(w,toX(r.end));if(b>a){c.fillStyle=colors.fill;c.fillRect(a,0,b-a,h);}}
   // Close up, draw the real samples; further out, the stored peaks are exact enough.
   const close=per<BUCKET,have=close&&detail&&detail.from<=view.from&&detail.to>=view.to;if(close&&!have)load();
   const mid=h/2,scale=h/2-6;let r=0;
   for(let x=0;x<w;x++){
    const a=Math.floor(view.from+x*per),b=Math.min(frames,Math.max(a+1,Math.floor(view.from+(x+1)*per)));let low=0,high=0;
    if(have){for(const t of detail.tracks)for(let i=a-detail.from;i<b-detail.from;i++){const v=t[i];if(v<low)low=v;if(v>high)high=v;}}
    else for(let i=Math.floor(a/BUCKET);i<=Math.floor((b-1)/BUCKET);i++){if(peaks[2*i]<low)low=peaks[2*i];if(peaks[2*i+1]>high)high=peaks[2*i+1];}
    const f=a+per/2;while(r<list.length&&list[r].end<=f)r++;
    c.fillStyle=list[r]&&f>=list[r].start?colors.inside:colors.outside;
    const top=mid-Math.min(1,high)*scale,bottom=mid-Math.max(-1,low)*scale;c.fillRect(x,top,1,Math.max(1,bottom-top));
   }
   c.fillStyle=colors.edge;for(const r of list)for(const f of [r.start,r.end]){const x=toX(f);if(x>=-1&&x<=w+1)c.fillRect(clamp(x-1,0,w-2),0,2,h);}
   for(const [f,color] of [[marker,'#ffd166'],[head,'#ffffff']]){if(f===null||f<view.from||f>view.to)continue;c.fillStyle=color;c.fillRect(clamp(toX(f)-.75,0,w-1.5),0,1.5,h);}
  }
  async function load(){
   const span=view.to-view.from,from=Math.max(0,view.from-span),to=Math.min(frames,view.to+span),key=from+':'+to;if(asked===key)return;asked=key;
   try{const tracks=await source.read(from,to-from);if(dead||asked!==key)return;detail={from,to,tracks};draw();}catch{}
  }

  function grip(index,which){
   const g=make('button','rp-grip '+which);g.type='button';g.dataset.index=index;g.dataset.edge=which;g.setAttribute('role','slider');g.setAttribute('aria-valuemin','0');g.setAttribute('aria-valuemax',String(frames/rate));g.append(make('span'));
   g.addEventListener('focus',()=>{edge=which;if(active!==index){active=index;render();}const f=list[index]?.[which];if(f!==undefined&&(f<view.from||f>view.to))reveal(f);});
   g.addEventListener('keydown',e=>{
    const step=e.altKey?1:Math.round(rate*(e.shiftKey?.01:.1)),big=rate;let f=list[index][which];
    if(e.key==='ArrowLeft'||e.key==='ArrowDown')f-=step;else if(e.key==='ArrowRight'||e.key==='ArrowUp')f+=step;else if(e.key==='PageDown')f-=big;else if(e.key==='PageUp')f+=big;else if(e.key==='Home')f=0;else if(e.key==='End')f=frames;else return;
    e.preventDefault();list=moveEdge(list,index,which,f,frames);const now=list[index][which];if(now<view.from||now>view.to)reveal(now);else render();
   });
   g.addEventListener('keyup',commit);g.addEventListener('blur',commit);
   return g;
  }
  function reveal(frame){const span=view.to-view.from,from=clamp(Math.round(frame-span/2),0,frames-span);view={from,to:from+span};render();}
  function zoom(factor,focus){
   const r=list[active],seen=f=>f!==undefined&&f>=view.from&&f<=view.to;
   view=zoomView(view,factor,focus??(seen(r?.[edge])?r[edge]:seen(marker)&&marker?marker:(view.from+view.to)/2),frames,min);render();
  }
  function render(){
   if(dead)return;
   active=clamp(active,0,Math.max(0,list.length-1));
   if(grips.childElementCount!==list.length*2)grips.replaceChildren(...list.flatMap((_,i)=>[grip(i,'start'),grip(i,'end')]));
   for(const g of grips.children){
    const i=Number(g.dataset.index),which=g.dataset.edge,f=list[i][which],x=toX(f),text=formatTime(f,rate),label=(multi?'Range '+(i+1):name)+' '+which;
    g.style.left=clamp(x,0,width())+'px';g.classList.toggle('active',i===active);
    // A handle out of view is invisible but stays reachable with the keyboard.
    g.classList.toggle('away',f<view.from||f>view.to);
    g.setAttribute('aria-label',label);g.setAttribute('aria-valuenow',(f/rate).toFixed(3));g.setAttribute('aria-valuetext',text);
   }
   const r=list[active];for(const [f,which] of [[start,'start'],[end,'end']]){f.input.value=r?formatTime(r[which],rate):'';f.input.disabled=!r;f.input.removeAttribute('aria-invalid');}
   if(multi){
    chips.replaceChildren(...list.map((r,i)=>{const b=button((i+1)+' · '+formatTime(r.start,rate)+' – '+formatTime(r.end,rate),'Range '+(i+1)+', '+formatTime(r.start,rate)+' to '+formatTime(r.end,rate),()=>{active=i;if(r.end<view.from||r.start>view.to)reveal(r.start);else render();chips.children[i]?.focus();});b.classList.add('rp-chip');b.setAttribute('aria-pressed',String(i===active));return b;}));
    chips.hidden=list.length<2;
   }else chips.hidden=true;
   add.hidden=!multi&&list.length>0;remove.disabled=!r;playSel.disabled=!r;stop.disabled=!playing;
   const span=view.to-view.from,zoomed=span<frames;pan.hidden=!zoomed;pan.max=frames-span;pan.step=Math.max(1,Math.round(span/50));pan.value=view.from;
   zoomOut.disabled=fit.disabled=!zoomed;zoomIn.disabled=span<=min;show.disabled=!r;
   ticks.replaceChildren(...[view.from,(view.from+view.to)/2,view.to].map(f=>make('span','',formatTime(f,rate))));
   canvas.setAttribute('aria-valuenow',(marker/rate).toFixed(3));canvas.setAttribute('aria-valuetext',formatTime(marker,rate));
   draw();
  }
  function commit(){const now=JSON.stringify(list);if(now===saved)return;saved=now;say('');onCommit(copy(list));}
  function changed(){onChange(copy(list));}
  function typed(which,input){
   const r=list[active];if(!r)return;
   if(input.value===formatTime(r[which],rate))return;
   let f=parseTime(input.value,rate);
   const bad=text=>{input.setAttribute('aria-invalid','true');say(text);};
   if(f===null)return bad('Type a time like 1:23.5 or 83.5.');
   // Times are shown to the millisecond, so the shown full length means the exact end.
   if(f>frames){if(f-frames>rate/1000)return bad('The recording ends at '+formatTime(frames,rate)+'.');f=frames;}
   if(which==='start'?f>=r.end:f<=r.start)return bad(which==='start'?'The start must be before the end.':'The end must be after the start.');
   const next=moveEdge(list,active,which,f,frames);list=next;edge=which;render();commit();
   say(next[active][which]===f?'':'Stopped at the next range, so they do not overlap.');
  }
  function removeActive(){if(!list.length)return;list.splice(active,1);active=Math.max(0,active-1);render();commit();add.hidden||add.focus({preventScroll:true});}

  /* Preview: the chosen parts, as a 16-bit copy every browser can play. */
  function position(){let left=Math.round(audio.currentTime*rate);for(const s of playing){const n=s.end-s.start;if(left<n)return s.start+left;left-=n;}return playing.at(-1).end;}
  async function play(parts,fade=0){
   const mine=++run;audio.pause();say('');
   try{
    const out=await editor.renderSegments(source,parts,{fade,format:'wav16',live:()=>mine===run&&!dead});if(!out||mine!==run||dead)return;
    for(const other of document.querySelectorAll('audio'))other.pause();
    if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(out.blob);audio.src=url;playing=parts;
    await audio.play();
   }catch(e){if(mine===run&&!dead)say(e.name==='NotAllowedError'?'The browser blocked playback. Press play again.':'This could not be played: '+e.message);}
  }
  let frame=0;
  const tick=()=>{if(dead||!playing||audio.paused)return;head=position();if(head>view.to||head<view.from)reveal(Math.min(frames,head+(view.to-view.from)/2));else draw();frame=requestAnimationFrame(tick);};
  audio.addEventListener('play',()=>{stop.disabled=false;cancelAnimationFrame(frame);tick();});
  audio.addEventListener('pause',()=>{cancelAnimationFrame(frame);head=null;stop.disabled=true;playing=null;draw();});
  const toggle=()=>{if(!audio.paused)audio.pause();else if(list[active])play([list[active]]);else play([{start:marker<frames?marker:0,end:frames}]);};

  /* Pointer: drag a handle, drag empty waveform to draw a range, tap to place the marker, pinch to zoom. */
  const fingers=new Map();let drag=null,pinch=0;
  const x=e=>e.clientX-stage.getBoundingClientRect().left;
  stage.addEventListener('pointerdown',e=>{
   if(e.button)return;fingers.set(e.pointerId,x(e));
   if(fingers.size===2){if(drag){list=drag.before;drag=null;render();changed();}const [a,b]=[...fingers.values()];pinch=Math.abs(a-b);return;}
   const g=e.target.closest('.rp-grip');
   drag={id:e.pointerId,x:x(e),before:copy(list),kind:g?'edge':'new',moved:false};
   if(g){active=Number(g.dataset.index);edge=drag.edge=g.dataset.edge;drag.offset=x(e)-toX(list[active][edge]);g.focus({preventScroll:true});e.preventDefault();render();}
   else{drag.anchor=toFrame(x(e));drag.taken=inside(drag.anchor)>=0&&multi;}
   try{stage.setPointerCapture(e.pointerId);}catch{}
  });
  stage.addEventListener('pointermove',e=>{
   if(!fingers.has(e.pointerId))return;fingers.set(e.pointerId,x(e));
   if(fingers.size===2){const [a,b]=[...fingers.values()],now=Math.abs(a-b);if(pinch>10&&now>10)zoom(now/pinch,toFrame((a+b)/2));pinch=now;return;}
   if(!drag||drag.id!==e.pointerId)return;
   const at=x(e),over=at<0?at:at>width()?at-width():0;
   if(!drag.moved&&Math.abs(at-drag.x)<6)return;
   // Dragging past either side scrolls the zoomed view along.
   if(over&&view.to-view.from<frames){const span=view.to-view.from,from=clamp(Math.round(view.from+over/width()*span*.25),0,frames-span);view={from,to:from+span};}
   if(drag.kind==='edge'){drag.moved=true;list=moveEdge(list,active,drag.edge,toFrame(at-drag.offset),frames);}
   else{
    if(!drag.moved){
     if(drag.taken)return;
     if(!multi)list=[];else if(list.length>=editor.MAX_RANGES){say('That is the most ranges one edit can hold.');drag=null;return;}
     const next=list.findIndex(r=>r.start>drag.anchor),i=next<0?list.length:next;
     drag.low=list[i-1]?.end??0;drag.high=list[i]?.start??frames;if(drag.high-drag.low<1){drag=null;return;}
     list.splice(i,0,{start:drag.low,end:drag.low+1});active=i;drag.moved=true;
    }
    const to=clamp(toFrame(at),drag.low,drag.high),a=clamp(drag.anchor,drag.low,drag.high-1);
    list[active]={start:Math.min(a,to),end:Math.max(a+1,to)};edge=to<a?'start':'end';
   }
   render();changed();
  });
  const release=(e,cancelled)=>{
   if(!fingers.delete(e.pointerId)||!drag||drag.id!==e.pointerId)return;const d=drag;drag=null;
   if(cancelled){list=d.before;render();changed();return;}
   if(d.kind==='new'&&!d.moved){marker=toFrame(d.x);const i=inside(marker);if(i>=0)active=i;if(!audio.paused)play([{start:marker<frames?marker:0,end:frames}]);render();return;}
   commit();
  };
  stage.addEventListener('pointerup',e=>release(e,false));stage.addEventListener('pointercancel',e=>release(e,true));
  stage.addEventListener('wheel',e=>{
   if(e.ctrlKey||e.metaKey){e.preventDefault();zoom(e.deltaY<0?1.4:1/1.4,toFrame(x(e)));}
   else if(view.to-view.from<frames&&(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))){e.preventDefault();const span=view.to-view.from,from=clamp(Math.round(view.from+(e.deltaX||e.deltaY)/width()*span),0,frames-span);view={from,to:from+span};render();}
  },{passive:false});
  pan.addEventListener('input',()=>{const span=view.to-view.from,from=clamp(Math.round(Number(pan.value)),0,frames-span);view={from,to:from+span};render();});
  box.addEventListener('keydown',e=>{
   if(e.target.matches('input')||e.ctrlKey||e.metaKey)return;
   const onWave=e.target===canvas||e.target.classList.contains('rp-grip');
   if(e.key==='+'||e.key==='='){e.preventDefault();zoom(2);}
   else if(e.key==='-'){e.preventDefault();zoom(.5);}
   else if((e.key==='['||e.key===']')&&list[active]){e.preventDefault();const at=playing?position():marker;list=markEdge(list,active,e.key==='['?'start':'end',at,frames);render();commit();}
   else if(onWave&&e.key===' '){e.preventDefault();toggle();}
   else if(onWave&&(e.key==='Delete'||e.key==='Backspace')){e.preventDefault();removeActive();}
   else if(e.target===canvas){
    const step=Math.round(rate*(e.shiftKey?.01:.1));let f=marker;
    if(e.key==='ArrowLeft')f-=step;else if(e.key==='ArrowRight')f+=step;else if(e.key==='PageDown')f-=rate;else if(e.key==='PageUp')f+=rate;else if(e.key==='Home')f=0;else if(e.key==='End')f=frames;else return;
    e.preventDefault();marker=clamp(f,0,frames);if(marker<view.from||marker>view.to)reveal(marker);else render();
   }
  });
  // Space on a handle is a keypress for this component, not a click.
  grips.addEventListener('keyup',e=>{if(e.key===' ')e.preventDefault();});
  // Only one thing plays at a time.
  const quiet=e=>{if(e.target!==audio)audio.pause();};document.addEventListener('play',quiet,true);
  canvas.repaint=render;const sizes=new ResizeObserver(()=>render());sizes.observe(stage);render();

  return {
   element:box,source,
   get ranges(){return copy(list);},
   set(next){list=copy(next).sort((a,b)=>a.start-b.start);saved=JSON.stringify(list);audio.pause();render();},
   tone(value){box.dataset.tone=value;box.className='rp '+value;draw();},
   play,pause(){run++;audio.pause();},
   destroy(){dead=true;run++;audio.pause();document.removeEventListener('play',quiet,true);audio.removeAttribute('src');sizes.disconnect();if(url)URL.revokeObjectURL(url);box.remove();}
  };
 }
 return {BUCKET,formatTime,parseTime,moveEdge,markEdge,freeRange,zoomView,summarize,create};
})();if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.TLRange=api;})(typeof globalThis!=='undefined'?globalThis:this);
