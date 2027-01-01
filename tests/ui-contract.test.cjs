'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const ids=s=>[...s.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)].map(m=>m[1]);
test('generated homepage matches template',()=>{let s=read('index.template.html');for(const [m,p] of [['/* __ANALYZER__ */','analyzer.js'],['/* __TOOLS__ */','tools.js'],['/* __WORKBENCH__ */','workbench.js'],['/* __QUICK_CLEAN__ */','quick-clean.js'],['/* __EDITOR__ */','editor.js'],['/* __RANGE_PICKER__ */','range-picker.js'],['/* __TRIM__ */','trim.js'],['/* __STEM_RUN__ */','stem-run.js'],['/* __QUICKFLOW__ */','quickflow.js']]){assert.equal(s.split(m).length,2);s=s.replace(m,()=>read(p));}assert.equal(s,read('index.html'));});
test('all navigation targets and original tools are present',()=>{const home=read('index.template.html');for(const id of ['signal','loudness','ir','batch','midi','session','bench','restore']){assert.ok(home.includes('id="nav-'+id+'"'));assert.ok(home.includes('id="tool-'+id+'"'));}for(const p of ['index.template.html','stem-separator.html','restoration-studio.html','workstation.html']){const s=read(p),all=ids(s);assert.equal(new Set(all).size,all.length,p);for(const m of s.matchAll(/aria-controls="([^"]+)"/g))assert.ok(all.includes(m[1]),p+' '+m[1]);}for(const p of ['stem-separator.html','restoration-studio.html','workstation.html'])assert.ok(home.includes('href="'+p+'"'));assert.equal((home.match(/class="tool-card"/g)||[]).length,13);});
test('stem source, model, consent and output controls remain present',()=>{const s=read('stem-separator.html');for(const id of ['audio-file','source-player','source-wave','model-kind','consent','mode','format','budget','run','cancel','status','progress','tracks','zip'])assert.ok(s.includes('id="'+id+'"'),id);assert.ok(s.indexOf('id="audio-file"')<s.indexOf('id="model-kind"'));assert.ok(s.indexOf('id="model-kind"')<s.indexOf('id="run"'));assert.ok(s.includes('44.1 kHz · stereo'));});
test('workspace pages share one header and main menu that wraps on phones',()=>{const pages=['editor.html','media-lab.html','workstation.html','restoration-studio.html','stem-separator.html'],header=p=>read(p).match(/<header>.*?<\/header>/s)[0],plain=p=>header(p).replace(' aria-current="page"','');for(const p of pages){assert.ok(header(p).includes('href="'+p+'" aria-current="page"'),p);assert.equal(plain(p),plain(pages[0]),p);const page=read(p),css=page.includes('href="workstation.css"')?page+read('workstation.css'):page;assert.match(css,/@media\(max-width:680px\)\{[^\n]*\.site-nav\{order:3;width:100%;flex-wrap:wrap\}/,p);assert.doesNotMatch(css,/\.site-nav\{[^}]*nowrap/,p);}});
test('click repair is described as it works, and the scan says it counts one-sample spikes only',()=>{for(const p of ['quickflow.js','index.template.html','index.html'])assert.doesNotMatch(read(p),/Single sharp ticks|De-click \/ isolated spikes/,p);assert.match(read('quickflow.js'),/'declick','Clicks','Short clicks and pops, up to about 0\.7 ms \(0\.3 ms in files above 96 kHz\)\.'/);assert.match(read('index.template.html'),/<option value="declick">De-click \/ short clicks and pops</);assert.match(read('studio-page.js'),/One-sample spikes \(wider clicks are not counted\): /);assert.match(read('studio.js'),/One-sample spikes found; the scan does not count wider clicks\./);});

// The rules in each tool page's header, exactly. A style block is allowed by its hash: after editing one, this test prints the new value.
test('the tool pages allow no inline styles beyond their own style block, and the editor no connections',()=>{
 const rules=p=>read(p).match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1];
 assert.equal(rules('editor.html'),"default-src 'none';script-src 'self';style-src 'self';worker-src 'self';media-src blob:;connect-src 'none';img-src 'self';base-uri 'none';form-action 'none'");
 for(const [page,order] of [['stem-separator.html',"media-src blob:; img-src 'self'; worker-src 'self'"],['restoration-studio.html',"worker-src 'self'; media-src blob:; img-src 'self'"]]){
  const html=read(page).replace(/\r\n/g,'\n'),blocks=[...html.matchAll(/<style>([\s\S]*?)<\/style>/g)];assert.equal(blocks.length,1,page);
  const hash=require('node:crypto').createHash('sha256').update(blocks[0][1]).digest('base64');
  assert.equal(rules(page),"default-src 'none'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; connect-src 'self' https://cdn.jsdelivr.net; style-src 'sha256-"+hash+"'; "+order+"; base-uri 'none'; form-action 'none'",page);
  assert.doesNotMatch(html,/\sstyle="/,page);
 }
});

// On long or high-rate files Clicks and Crackle run for a minute or more: every place that starts them says so first.
test('the wait for click and crackle repair is said wherever it can be started',()=>{
 const line=/Click and crackle repair can take a minute or more on long or high-rate files\./;
 assert.match(require('../quickflow.js').TASKS.repair.fine,line);
 for(const page of ['index.template.html','index.html','restoration-studio.html'])assert.match(read(page),line,page);
});
