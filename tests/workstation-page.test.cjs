'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
// The real page script on a small stand-in page; only decoding is under the test's control.
function page(){
 const made={},make=()=>({children:[],listeners:{},value:'',files:[],dataset:{},disabled:false,textContent:'',append(...x){this.children.push(...x);},replaceChildren(...x){this.children=x;},setAttribute(){},addEventListener(t,f){(this.listeners[t]??=[]).push(f);},fire(t){for(const f of this.listeners[t]||[])f({target:this});this['on'+t]?.({target:this});}});
 const $=id=>made[id]??=make();let decoded;const waiting=new Promise(r=>{decoded=r;});
 const b={numberOfChannels:1,length:48,sampleRate:48000,getChannelData:()=>new Float32Array(48)};
 const box={document:{getElementById:$,querySelectorAll:()=>[],createElement:make,body:make()},URL:{createObjectURL:()=>'blob:x',revokeObjectURL(){}},Blob,setTimeout,console,OfflineAudioContext:class{decodeAudioData(){return waiting;}},TLWorkstation:require('../workstation.js'),
  TLTools:{encode:()=>({buffer:new ArrayBuffer(8)}),resultActions:()=>make(),previewFallback(){}}};
 vm.runInNewContext(fs.readFileSync(path.join(root,'workstation-page.js'),'utf8'),box);
 const file=name=>({name,size:8,arrayBuffer:async()=>new ArrayBuffer(8)}),rest=()=>new Promise(r=>setTimeout(r,20));
 return {$,file,rest,finish:()=>decoded(b)};
}
test('a converted file is offered when nothing changed meanwhile',async()=>{
 const p=page();p.$('convert-file').files=[p.file('a.mp3')];p.$('convert-run').onclick();await p.rest();
 assert.equal(p.$('convert-file').disabled,true,'the file cannot be swapped while it is decoded');
 p.finish();await p.rest();assert.equal(p.$('output').children.length,2);assert.equal(p.$('convert-file').disabled,false);
});
test('a late conversion of the file before is not offered',async()=>{
 const p=page();p.$('convert-file').files=[p.file('a.mp3')];p.$('convert-run').onclick();await p.rest();
 p.$('convert-file').files=[p.file('b.mp3')];p.$('convert-file').fire('change');p.finish();await p.rest();
 assert.equal(p.$('output').children.length,0);assert.match(p.$('status').textContent,/Run it again/);
});
