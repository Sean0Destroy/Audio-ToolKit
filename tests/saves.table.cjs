'use strict';
// Every tool that can hand the visitor a file, and how to take it to its result.
// tests/saves.browser.mjs runs each one in a real browser; tests/saves-coverage.test.cjs fails when
// a page, task, tool panel or save site appears that is not listed here.
//
// Each entry:
//   page    what to open
//   covers  the names from coverage() below that this entry exercises
//   run     page script that brings the tool to its result (t is the helper from the browser test)
//   saves   selector of every control that saves, after the run. [] = the tool never saves.
//   preview selector of the Preview controls, for results that are sound
//   change  page script that changes a setting; afterwards no save control may be left

const fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..');

const FLOW='.qf-flow:not([hidden])';
const flow=(task,choice,{file='tone.wav',kind='tone',saves=1,extra=''}={})=>({
 page:'index.html#'+task,covers:['task:'+task],
 run:`await t.give('${FLOW} [data-el=input]',[{name:'${file}',kind:'${kind}'}]);await t.until(()=>!t.$('${FLOW} [data-el=run]').disabled||t.$('${FLOW} [data-el=consent-box]').hidden===false);
  ${choice?`t.$('${FLOW} [data-el=choices] input[value="${choice}"]').click();`:''}${extra}
  const box=t.$('${FLOW} [data-el=consent-box]'),tick=t.$('${FLOW} [data-el=consent]');if(!box.hidden&&!tick.checked)tick.click();
  await t.until(()=>!t.$('${FLOW} [data-el=run]').disabled);t.$('${FLOW} [data-el=run]').click();
  await t.until(()=>t.$('${FLOW}').dataset.state==='done');await t.until(()=>t.all('${FLOW} [data-el=downloads] a').length>=${saves});`,
 saves:FLOW+' [data-el=downloads] a',preview:FLOW+' [data-el=decks] .deck-play',scope:FLOW,
 // Back to the settings, and choose something else.
 change:`t.$('${FLOW} [data-el=adjust]').click();const other=t.all('${FLOW} [data-el=choices] input').find(x=>!x.checked);other.click();await t.sleep(200);const back=t.$('${FLOW} [data-el=back-results]');if(!back.hidden)back.click();`
});

const panel=(name,{run,saves,preview,change})=>({
 page:'index.html',covers:['panel:'+name],scope:'#tool-'+name,
 run:`t.$('#tools').open=true;t.$('#nav-${name}').click();${run}`,saves,preview,change
});
const set=(selector,value)=>`{const el=t.$('${selector}');${typeof value==='boolean'?`el.checked=${value}`:`el.value='${value}'`};el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}`;

const entries={
 // The homepage tasks.
 'remove-vocals':flow('remove-vocals','both',{kind:'stereo',saves:2}),
 separate:flow('separate','4',{kind:'stereo',saves:4}),
 'clean-steady':flow('clean','steady',{kind:'noisy'}),
 'clean-speech':flow('clean','speech'),
 'clean-dpdfnet':flow('clean','dpdfnet'),
 'clean-restore':flow('clean','restore'),
 levels:flow('levels','-3'),
 video:flow('video','wav16',{file:'clip.mp4'}),
 'convert-wav':flow('convert','wav24'),
 'convert-aiff':flow('convert','aiff24'),
 repair:flow('repair','declip',{kind:'clipped',saves:2}),
 trim:{page:'index.html#trim',covers:['task:trim'],scope:'.qf-flow.trim',
  run:`await t.give('.qf-flow.trim [data-el=input]',[{name:'tone.wav',kind:'tone'}]);await t.until(()=>!t.$('.qf-flow.trim [data-el=panel]').hidden);
   t.$('.qf-flow.trim [data-el=save]').click();await t.until(()=>!t.$('.qf-flow.trim [data-el=result]').hidden);`,
  saves:'.qf-flow.trim [data-el=download]',preview:'.qf-flow.trim [data-el=result] .preview-btn',
  change:set('.qf-flow.trim [data-el=format]','wav16')},
 'quick-clean':{page:'index.html#quick-clean',covers:['task:quick-clean'],scope:'[data-view=quick-clean]',
  run:`await t.give('#quick-file',[{name:'tone.wav',kind:'noisy'}]);await t.until(()=>!t.$('#quick-run').disabled);t.$('#quick-run').click();await t.until(()=>t.all('#quick-results audio').length>0&&!t.$('#quick-run').disabled);`,
  saves:'#quick-results a[download]',preview:'#quick-results .preview-btn',change:set('#quick-strength','12')},

 // The tool panels on the homepage.
 signal:{page:'index.html',covers:['panel:signal'],scope:'#tool-signal',
  run:`t.$('#tools').open=true;t.$('#nav-signal').click();await t.give('#file',[{name:'tone.wav',kind:'tone'}]);await t.until(()=>!t.$('#result').hidden);`,
  saves:'#export, #spectrum-csv'},
 loudness:panel('loudness',{run:`await t.give('#loud-file',[{name:'tone.wav',kind:'tone'}]);t.$('#loud-run').click();await t.until(()=>!t.$('#loud-save').disabled);`,
  saves:'#loud-save',change:set('#loud-peak',true)}),
 ir:panel('ir',{run:`await t.give('#ir-file',[{name:'tone.wav',kind:'tone'}]);t.$('#ir-run').click();await t.until(()=>!t.$('#ir-wav').disabled);`,
  saves:'#ir-wav, #ir-csv',preview:'#tool-ir .preview-btn',change:set('#ir-threshold','-50')}),
 batch:panel('batch',{run:`await t.give('#batch-files',[{name:'a.wav',kind:'tone'},{name:'b.wav',kind:'tone'}]);t.$('#batch-run').click();await t.until(()=>!t.$('#batch-save').disabled);`,
  saves:'#batch-save, #batch-report',preview:'#tool-batch .preview-btn',change:set('#batch-format','wav16')}),
 'batch-aiff':panel('batch',{run:`await t.give('#batch-files',[{name:'a.wav',kind:'tone'}]);${set('#batch-format','aiff24')}t.$('#batch-run').click();await t.until(()=>!t.$('#batch-save').disabled);`,
  saves:'#batch-save, #batch-report',preview:'#tool-batch .preview-btn',change:set('#batch-format','wav16')}),
 midi:panel('midi',{run:`t.$('#midi-run').click();await t.until(()=>/drum notes/.test(t.$('#midi-result').textContent));`,
  saves:'#midi-save',change:set('#midi-bpm','150')}),
 session:panel('session',{run:`await t.give('#session-files',[{name:'a.wav',kind:'tone',folder:'session/a.wav'}]);t.$('#session-run').click();await t.until(()=>!t.$('#session-save').disabled);`,
  saves:'#session-save',change:set('#session-manifest','b.wav')}),
 bench:panel('bench',{run:`${set('#bench-calls','100')}${set('#bench-warmup','10')}t.$('#bench-run').click();await t.until(()=>!t.$('#bench-save').disabled);`,
  saves:'#bench-save',change:set('#bench-block','256')}),
 restore:panel('restore',{run:`await t.give('#restore-file',[{name:'tone.wav',kind:'stereo'}]);t.$('#restore-run').click();await t.until(()=>t.all('#restore-outputs audio').length>1&&!t.$('#restore-zip').disabled);`,
  saves:'#restore-outputs button:not(.preview-btn), #restore-zip',preview:'#restore-outputs .preview-btn',change:set('#restore-amount','40')}),

 // Waveform editor.
 'editor-export':{page:'editor.html',covers:['page:editor.html'],scope:'body',
  run:`await t.give('#source',[{name:'tone.wav',kind:'tone'}]);t.$('#load').click();await t.until(()=>/loaded/i.test(t.$('#status').textContent));t.$('#export').click();await t.until(()=>t.$('#cancel').disabled&&/ready|requested/i.test(t.$('#status').textContent));`,
  saves:'#download button:not(.preview-btn), #download a[download]',preview:'#download .preview-btn',change:set('#format','wav16')},
 'editor-project':{page:'editor.html',covers:['page:editor.html'],scope:'body',
  run:`await t.give('#source',[{name:'tone.wav',kind:'tone'}]);t.$('#load').click();await t.until(()=>/loaded/i.test(t.$('#status').textContent));`,
  saves:'#save-project'},

 // Format lab.
 'media-wav':media('wav24'),
 'media-aiff':media('aiff24'),
 'media-unplayable':media('caf',{unplayable:true}),
 'media-quality':{page:'media-lab.html',covers:['data-panel:quality'],scope:'body',
  run:`t.$('[data-panel=quality]').click();await t.give('#clean',[{name:'a.wav',kind:'tone'}]);await t.give('#estimate',[{name:'b.wav',kind:'tone'}]);t.$('#score').click();await t.until(()=>!t.$('#report').disabled);`,
  saves:'#report',change:set('#offset','1')},

 // Restoration studio.
 'studio-chain':studio('chain',`await t.give('#source',[{name:'tone.wav',kind:'clipped'}]);t.$('#run-chain').click();`,`t.$('#add-stage').click();`),
 'studio-batch':studio('batch',`t.$('#nav-batch').click();await t.give('#batch-files',[{name:'a.wav',kind:'tone'},{name:'b.wav',kind:'tone'}]);t.$('#batch-confirm').click();t.$('#run-batch').click();`,set('#batch-confirm',false)),
 'studio-mix':studio('mix',`t.$('#nav-mix').click();await t.give('#mix-files',[{name:'a.wav',kind:'tone'}]);t.$('#run-mix').click();`,set('#mix-headroom','-3')),
 'studio-speech':studio('speech',`t.$('#nav-speech').click();await t.give('#speech-file',[{name:'a.wav',kind:'tone'}]);t.$('#speech-consent').click();t.$('#run-speech').click();`,set('#speech-consent',false)),
 'studio-preset':{page:'restoration-studio.html',covers:['page:restoration-studio.html'],scope:'body',run:'',saves:'#save-preset'},
 'studio-scan':{page:'restoration-studio.html',covers:['page:restoration-studio.html'],scope:'body',
  run:`await t.give('#source',[{name:'tone.wav',kind:'clipped'}]);t.$('#scan').click();await t.until(()=>!t.$('#report').disabled);`,
  saves:'#report',change:set('#source','')},

 // Stem separator.
 separator:{page:'stem-separator.html',covers:['page:stem-separator.html'],scope:'body',
  run:`await t.give('#audio-file',[{name:'tone.wav',kind:'stereo'}]);if(!t.$('#consent').checked)t.$('#consent').click();t.$('#run').click();await t.until(()=>t.all('#tracks audio').length>0&&t.$('#cancel').disabled);`,
  saves:'#tracks button:not(.preview-btn), #zip',preview:'#tracks .preview-btn',change:set('#format','pcm16')},

 // Workstation.
 'workstation-render':workstation('editor',`await t.give('#source',[{name:'tone.wav',kind:'tone'}]);t.$('#inspect').click();await t.until(()=>/loaded/i.test(t.$('#status').textContent));t.$('#add-edit').click();t.$('#render').click();`,`t.$('#add-edit').click();`),
 'workstation-project':{page:'workstation.html',covers:['data-panel:editor'],scope:'body',
  run:`await t.give('#source',[{name:'tone.wav',kind:'tone'}]);t.$('#inspect').click();await t.until(()=>!t.$('#save-project').disabled);`,saves:'#save-project'},
 'workstation-mix':workstation('mixer',`await t.give('#stems',[{name:'a.wav',kind:'tone'}]);t.$('#load-stems').click();await t.until(()=>!t.$('#export-mix').disabled);t.$('#export-mix').click();`,set('#master','-3')),
 'workstation-convert':workstation('convert',`await t.give('#convert-file',[{name:'a.wav',kind:'tone'}]);t.$('#convert-run').click();`,set('#convert-file','')),
 'workstation-validate':{page:'workstation.html',covers:['data-panel:validate'],scope:'body',
  run:`t.$('[data-panel=validate]').click();t.$('#validation-kind').value='speech';await t.give('#reference',[{name:'a.wav',kind:'tone'}]);await t.give('#model-outputs',[{name:'b.wav',kind:'tone'}]);t.$('#validate-run').click();await t.until(()=>/complete/i.test(t.$('#status').textContent));`,saves:''}
};

function media(profile,{unplayable=false}={}){
 return {page:'media-lab.html',covers:['data-panel:formats'],scope:'body',unplayable,
  run:`await t.give('#files',[{name:'a.wav',kind:'tone'}]);t.$('#consent').click();t.$('#profile').value='${profile}';t.$('#convert').click();await t.until(()=>t.all('#outputs > *').length>0&&t.$('#cancel').disabled===false||!t.$('#zip').disabled);await t.until(()=>!t.$('#zip').disabled);`,
  saves:'#outputs a[download], #report, #zip',preview:unplayable?undefined:'#outputs .preview-btn',change:set('#profile','wav16')};
}
function studio(name,steps,change){
 return {page:'restoration-studio.html',covers:['studio:'+name,'page:restoration-studio.html'],scope:'body',
  run:`${steps}await t.until(()=>t.all('#outputs audio').length>0&&t.$('#cancel').disabled);`,
  saves:'#outputs button:not(.preview-btn), #zip, #report',preview:'#outputs .preview-btn',change};
}
function workstation(name,steps,change){
 return {page:'workstation.html',covers:['data-panel:'+name,'page:workstation.html'],scope:'body',
  run:`t.$('[data-panel=${name}]').click();${steps}await t.until(()=>t.all('#output audio').length>0);`,
  saves:'#output a[download]',preview:'#output .preview-btn',change};
}
// Pages are also named by the entries that open them.
for(const e of Object.values(entries))e.covers.push('page:'+e.page.split('#')[0]);

// Everything in the repository that a visitor can work with, read from its sources.
function coverage(root=ROOT){
 const read=f=>fs.readFileSync(path.join(root,f),'utf8'),all=(s,re)=>[...s.matchAll(re)].map(m=>m[1]);
 const pages=fs.readdirSync(root).filter(f=>f.endsWith('.html')&&f!=='index.template.html');
 const home=read('index.template.html');
 const names=[
  ...pages.map(p=>'page:'+p),
  ...Object.keys(require(path.join(root,'quickflow.js')).TASKS).map(k=>'task:'+k),
  ...all(home,/data-view="(quick-clean)"/g).map(k=>'task:'+k),
  ...all(home,/<section id="tool-([a-z-]+)"/g).map(k=>'panel:'+k),
  ...all(read('restoration-studio.html'),/id="nav-([a-z-]+)"/g).map(k=>'studio:'+k),
  ...pages.filter(p=>p!=='index.html').flatMap(p=>all(read(p),/data-panel="([a-z-]+)"/g).map(k=>'data-panel:'+k))
 ];
 return [...new Set(names)];
}
// Places in the sources that make a file downloadable. A new one has to be looked at here and tested.
function saveSites(root=ROOT){
 const out={};
 for(const f of fs.readdirSync(root).filter(f=>/\.(js|mjs|html)$/.test(f)&&f!=='index.html')){
  const s=fs.readFileSync(path.join(root,f),'utf8');
  const n=(s.match(/\.download\s*=(?!=)|setAttribute\(\s*['"]download['"]|<a [^>]*\sdownload[\s=>]|showSaveFilePicker|msSaveBlob/g)||[]).length;
  if(n)out[f]=n;
 }
 return out;
}
const SITES={'editor-page.js':1,'index.template.html':2,'media-page.js':2,'quick-clean.js':1,'quickflow.js':1,'stem-page.mjs':1,'studio-page.js':1,'trim.js':1,'workbench.js':1,'workstation-page.js':2};

module.exports={entries,coverage,saveSites,SITES,ROOT};
