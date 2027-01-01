'use strict';
// Keeps tests/saves.browser.mjs complete: a new page, task, panel or save site fails here until it is in the table.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {entries,coverage,saveSites,SITES}=require('./saves.table.cjs');

test('every page, task and tool panel is run by the nothing-is-saved browser test',()=>{
 const covered=new Set(Object.values(entries).flatMap(e=>e.covers));
 assert.deepEqual(coverage().filter(name=>!covered.has(name)),[]);
});
test('no place that can save a file is new to the nothing-is-saved browser test',()=>{
 assert.deepEqual(saveSites(),SITES);
});
