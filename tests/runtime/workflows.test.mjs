import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../sites/fieldwork-agent/package.json',import.meta.url));
const {build}=require('esbuild'),{Miniflare}=require('miniflare');

test('SQLite DO alarms prepare one report; restart retains review and owner isolation',{timeout:45000},async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'fieldwork-runtime-'));
 const bundle=await build({entryPoints:[fileURLToPath(new URL('./worker.mjs',import.meta.url))],bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
 const config={modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',durableObjects:{WORKFLOW_OPERATIONS:{className:'TestWorkflowOperations',useSQLite:true}},durableObjectsPersist:dir};
 let mf=new Miniflare(config);
 const request=(p='',body,user='owner')=>mf.dispatchFetch('https://private.test/api/workflows'+p,{headers:{'x-test-user':user,...(body?{'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 try{
  assert.equal((await request('',undefined,'anonymous')).status,403);
  const body={input:{template:'experiment',dataset:'fieldwork_experiment_2000_v1',start:'2026-11-09',end:'2026-11-23',ai:false},key:crypto.randomUUID()};
  let response=await request('',body);assert.equal(response.status,201);let {run}=await response.json();const id=run.id;
  response=await request('/'+id,{action:'queue',revision:run.revision});assert.equal(response.status,200);
  for(let i=0;i<50;i++){run=(await(await request('/'+id)).json()).run;if(run.state==='awaiting_review'||run.state==='failed')break;await new Promise(r=>setTimeout(r,100));}
  assert.equal(run.state,'awaiting_review',JSON.stringify(run));assert.equal(run.draft.id,id);assert.equal(run.evidence.length,2);assert.ok(run.steps.every(s=>s.status==='completed'));
  assert.equal((await request('/'+id+'/export')).status,409);
  response=await request('/'+id,{action:'approve',revision:run.revision,review_ms:1200});assert.equal(response.status,200);run=(await response.json()).run;
  await mf.dispose();mf=new Miniflare(config);
  const restored=(await(await request('/'+id)).json()).run;assert.equal(restored.state,'approved');assert.equal(restored.review.review_ms,1200);assert.equal(restored.draft.id,id);
  assert.equal((await request('/'+id,undefined,'second')).status,404);
  assert.equal((await request('/'+id+'/export')).status,200);
  const same=(await(await request('',body)).json()).run;assert.equal(same.id,id);
  const ops=await(await request()).json();assert.equal(ops.metrics.total,1);assert.equal(ops.metrics.approved,1);
 }finally{await mf.dispose();await rm(dir,{recursive:true,force:true});}
});
