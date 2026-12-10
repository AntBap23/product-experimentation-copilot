import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createReadoutDraft} from '../../sites/fieldwork-agent/lib/readout/readout.mjs';
import {buildPowerPoint} from '../../sites/fieldwork-agent/lib/readout/powerpoint.mjs';
const require=createRequire(new URL('../../sites/fieldwork-agent/package.json',import.meta.url));
const JSZip=require('jszip');
test('approved workflow PowerPoint retains native objects and human-approved metadata',async()=>{
 const data=JSON.parse(readFileSync(new URL('../fixtures/experiment-summary.json',import.meta.url),'utf8'));data.scripted_fixture=true;
 const draft=createReadoutDraft({data,evidence:{checked_at:'2026-12-08T00:00:00Z',source:'Supabase · synthetic export test',query:'approved query'},checked_at:'2026-12-08T00:00:00Z',comparison:{status:'match',differences:[]}});
 draft.workflow_review={status:'approved',actor:'test-reviewer',execution_id:'export-test'};
 const {pptx,manifest}=await buildPowerPoint(draft);assert.match(manifest.review_status,/Approved/);
 const bytes=await pptx.write({outputType:'nodebuffer'});const zip=await JSZip.loadAsync(bytes);
 const slides=await Promise.all(Object.keys(zip.files).filter(p=>/^ppt\/slides\/slide\d+\.xml$/.test(p)).map(p=>zip.file(p).async('text')));const content=slides.join('\n');
 assert.match(content,/Human-approved readout/);assert.match(content,/HUMAN APPROVED/);assert.match(content,/Approved — human reviewed/);assert.doesNotMatch(content,/Draft — human review required/);
 assert.ok(Object.keys(zip.files).some(p=>/^ppt\/charts\/chart\d+\.xml$/.test(p)));assert.ok(Object.keys(zip.files).some(p=>p.includes('embeddings/')));assert.match(content,/<a:tbl>/);
});
