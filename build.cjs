'use strict';
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
let html=read('index.template.html');
for(const [mark,file] of [['/* __ANALYZER__ */','analyzer.js'],['/* __TOOLS__ */','tools.js'],['/* __WORKBENCH__ */','workbench.js'],['/* __QUICK_CLEAN__ */','quick-clean.js'],['/* __EDITOR__ */','editor.js'],['/* __RANGE_PICKER__ */','range-picker.js'],['/* __TRIM__ */','trim.js'],['/* __STEM_RUN__ */','stem-run.js'],['/* __QUICKFLOW__ */','quickflow.js']]){
 if(html.split(mark).length!==2)throw Error('Missing or duplicate '+mark);
 html=html.replace(mark,()=>read(file));
}
fs.writeFileSync(path.join(__dirname,'index.html'),html);
console.log('Built index.html');
