'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const ids=s=>[...s.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)].map(m=>m[1]);
test('published index is generated from the template and DSP sources',()=>{
 let s=read('index.template.html');
 for(const [mark,p] of [['/* __ANALYZER__ */','analyzer.js'],['/* __TOOLS__ */','tools.js'],['/* __WORKBENCH__ */','workbench.js']]){
  assert.equal(s.split(mark).length,2);s=s.replace(mark,()=>read(p));
 }
 assert.equal(s,read('index.html'));
});
test('tool navigation targets exist and HTML IDs are unique',()=>{
 for(const p of ['index.template.html','stem-separator.html','restoration-studio.html']){
  const s=read(p),all=ids(s);assert.equal(new Set(all).size,all.length,p);
  for(const m of s.matchAll(/aria-controls="([^"]+)"/g))assert.ok(all.includes(m[1]),p+': '+m[1]);
 }
 const s=read('index.template.html');
 for(const id of ['signal','loudness','ir','batch','midi','session','bench','restore']){
  assert.ok(s.includes('id="nav-'+id+'"'));assert.ok(s.includes('id="tool-'+id+'"'));
 }
 for(const p of ['stem-separator.html','restoration-studio.html']){
  assert.ok(s.includes('href="'+p+'"'));assert.ok(read(p).includes('href="index.html#tools"'));
 }
});
test('stem source selection comes before model settings and processing',()=>{
 const s=read('stem-separator.html');
 assert.ok(s.indexOf('id="audio-file"')<s.indexOf('id="model-kind"'));
 assert.ok(s.indexOf('id="model-kind"')<s.indexOf('id="run"'));
 assert.ok(s.includes('id="consent"'));
});
