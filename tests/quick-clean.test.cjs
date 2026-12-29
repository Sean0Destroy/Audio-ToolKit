'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),Q=require('../quick-clean.js');
function tests(test,assert,Q){
 test('steady-noise plan uses original local DSP engine and validates profile range',()=>{const r=Q.plan({task:'noise',method:'steady',noiseStart:1,noiseEnd:1.5,strength:12});assert.equal(r.engine,'dsp');assert.equal(r.options.mode,'denoise');assert.equal(r.options.noiseStart,1);assert.equal(r.options.maxReductionDb,12);assert.throws(()=>Q.plan({task:'noise',method:'steady',noiseStart:1,noiseEnd:0}),/valid noise/);});
 test('AI music and speech require explicit consent',()=>{for(const [task,method] of [['noise','speech'],['voice','instrumental'],['voice','vocals'],['voice','both']])assert.throws(()=>Q.plan({task,method}),/Allow/);assert.equal(Q.plan({task:'noise',method:'speech',consent:true}).script,'speech-worker.js');});
 test('vocal AI uses correct mode, bounded export and cache opt-in',()=>{for(const method of ['instrumental','vocals','both']){const r=Q.plan({task:'voice',method,consent:true});assert.equal(r.options.mode,method);assert.equal(r.options.rows,4);assert.equal(r.options.budgetMiB,192);assert.equal(r.options.useCache,false);}assert.equal(Q.plan({task:'voice',method:'both',consent:true,cache:true}).options.useCache,true);});
 test('no-download stereo modes remain explicitly matrix-only',()=>{assert.equal(Q.plan({task:'voice',method:'stereo-reduce'}).options.mode,'reduce-center');assert.equal(Q.plan({task:'voice',method:'stereo-center'}).options.mode,'center-only');assert.equal(Q.label('center-content'),'Stereo center content');assert.throws(()=>Q.plan({task:'noise',method:'instrumental',consent:true}),/supported/);});
 test('download names remain bounded, plain filenames',()=>{assert.equal(Q.filename('speech-enhanced.wav'),'speech-enhanced.wav');assert.ok(!Q.filename('../x').includes('/'));assert.ok(Q.filename('a'.repeat(500)).length<=68);});
}
tests(test,assert,Q);
