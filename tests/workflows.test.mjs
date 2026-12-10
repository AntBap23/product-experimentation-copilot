import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {WorkflowEngine,validateWorkflow,workflowMetrics,benchmarkMetrics} from '../platform/workflows.mjs';
import {workflowDependencies} from '../sites/fieldwork-agent/lib/workflows/adapter.mjs';
import {HttpError} from '../platform/core.mjs';

export function memoryStorage(){
 const values=new Map();let queue=Promise.resolve(),alarm=null;
 const access={get:async key=>structuredClone(values.get(key)),put:async(key,value)=>{for(const [k,v]of typeof key==='string'?[[key,value]]:Object.entries(key))values.set(k,structuredClone(v));},setAlarm:async at=>{alarm=at;}};
 return {...access,values,getAlarm:async()=>alarm,transaction(work){const next=queue.then(()=>work(access));queue=next.catch(()=>{});return next;}};
}
const input={template:'experiment',dataset:'fieldwork_experiment_2000_v1',start:'2026-11-09',end:'2026-11-23',ai:false};
const data=JSON.parse(readFileSync(new URL('./fixtures/experiment-summary.json',import.meta.url),'utf8'));
function setup(overrides={}){const storage=memoryStorage();let now=Date.parse('2026-12-08T12:00:00Z');const deps={...workflowDependencies({}),tool:async name=>({id:crypto.randomUUID(),tool:name,source:name==='experiment'?'Supabase':'PostHog',checked_at:new Date(now).toISOString(),window:input,query:'approved query',data:structuredClone(data)}),now:()=>now,...overrides};return {storage,deps,engine:new WorkflowEngine(storage,deps),advance:ms=>now+=ms};}
async function start(s){const r=await s.engine.create({input,key:crypto.randomUUID()},'owner');await s.engine.command(r.id,'queue',{revision:0},'owner');return r.id;}
async function complete(s,id){for(let i=0;i<8;i++){await s.engine.tick();s.advance(10000);if(!['queued','running'].includes((await s.engine.get(id)).state))break;}return s.engine.get(id);}

test('workflow input preserves cohort contracts and rejects invented parameters',()=>{
 assert.deepEqual(validateWorkflow(input),input);
 for(const bad of [{...input,sql:'select secrets'},{...input,start:'2026-11-10'},{...input,template:'delete'},{...input,template:['experiment']},{...input,ai:'yes'},{...input,dataset:'unknown'},{...input,end:'2026-02-30'}])assert.throws(()=>validateWorkflow(bad));
});
test('idempotent creation and restart yield one persisted evidence-pinned readout',async()=>{
 const s=setup(),key=crypto.randomUUID();const a=await s.engine.create({input,key},'owner');assert.equal((await s.engine.create({input,key},'owner')).id,a.id);
 await s.engine.command(a.id,'queue',{revision:0},'owner');await s.engine.tick();s.engine=new WorkflowEngine(s.storage,s.deps);
 const run=await complete(s,a.id);assert.equal(run.state,'awaiting_review');assert.equal(run.draft.id,a.id);assert.equal(run.evidence.length,2);assert.equal(run.draft.snapshot.data.variants[0].purchases,data.variants[0].purchases);assert.ok(run.steps.every(s=>s.status==='completed'));assert.ok(run.history.length>8);assert.ok(run.duration_ms>=0);
 await s.engine.tick();assert.equal((await s.engine.get(a.id)).evidence.length,2);
});
test('failed reads retry with bounded backoff and sanitized errors',async()=>{
 let calls=0;const s=setup({tool:async()=>{calls++;throw new HttpError(502,'secret provider response must never enter logs');}});const id=await start(s);const run=await complete(s,id);assert.equal(calls,3);assert.equal(run.state,'failed');assert.equal(run.error.code,'source_unavailable');assert.doesNotMatch(JSON.stringify(run),/secret provider/);for(let i=0;i<2;i++){const r=await s.engine.get(id);await s.engine.command(id,'retry',{revision:r.revision},'owner');await s.engine.tick();}const final=await s.engine.get(id);assert.equal(calls,5);await assert.rejects(s.engine.command(id,'retry',{revision:final.revision},'owner'),/remaining attempts/);
});
test('cancellation fences late results and concurrent ticks do not duplicate reads',async()=>{
 let resolve,calls=0;const s=setup({tool:()=>{calls++;return new Promise(r=>resolve=r);}});const id=await start(s),first=s.engine.tick();await new Promise(r=>setImmediate(r));await s.engine.tick();assert.equal(calls,1);let run=await s.engine.get(id);await s.engine.command(id,'cancel',{revision:run.revision},'owner');resolve({id:'late',data});await first;run=await s.engine.get(id);assert.equal(run.state,'cancelled');assert.equal(run.evidence.length,0);
});
test('expired read lease recovers after restart; interrupted model calls never auto-repeat',async()=>{
 const s=setup();const id=await start(s);let r=await s.engine.get(id);r.state='running';r.steps[0]={...r.steps[0],status:'running',attempts:1,lease_until:0,token:'old'};await s.storage.put('run:'+id,r);await s.engine.tick();assert.equal((await s.engine.get(id)).steps[0].attempts,2);
 r=await complete(s,id);r.state='running';const model=r.steps.find(x=>x.id==='interpret');Object.assign(model,{kind:'model',status:'running',attempts:1,lease_until:0,token:'old'});await s.storage.put('run:'+id,r);await s.engine.tick();assert.equal((await s.engine.get(id)).error.code,'interrupted');assert.equal((await s.engine.get(id)).state,'failed');
});
test('creation quota and active cap are atomic under concurrent requests',async()=>{
 const s=setup();const results=await Promise.allSettled(Array.from({length:20},()=>s.engine.create({input,key:crypto.randomUUID()},'owner')));assert.equal(results.filter(r=>r.status==='fulfilled').length,10);
 const runs=await s.engine.list();const queued=await Promise.allSettled(runs.map(r=>s.engine.command(r.id,'queue',{revision:r.revision},'owner')));assert.equal(queued.filter(r=>r.status==='fulfilled').length,2);
});
test('review revisions preserve evidence, reject stale edits and require rejection reasons',async()=>{
 const s=setup(),id=await start(s);let r=await complete(s,id),evidence=structuredClone(r.evidence);
 await assert.rejects(s.engine.command(id,'approve',{revision:0,review_ms:2},'owner'),/changed/);
 await assert.rejects(s.engine.command(id,'reject',{revision:r.revision,review_ms:2},'owner'),/reason/);
 r=await s.engine.command(id,'reject',{revision:r.revision,review_ms:1200,reason:'Need better caveats'},'owner');
 r=await s.engine.command(id,'save',{revision:r.revision,review_ms:1000,fields:{recommendation:'Inspect evidence before deciding'}},'owner');
 r=await s.engine.command(id,'approve',{revision:r.revision,review_ms:500},'owner');assert.equal(r.state,'approved');assert.deepEqual(r.evidence,evidence);assert.equal(r.review.review_ms,2700);assert.equal(r.review.rework,1);assert.equal(r.history.filter(e=>e.type==='revision').length,3);
 await assert.rejects(s.engine.command(id,'save',{revision:r.revision,review_ms:0},'owner'),/Only a draft/);
});
test('operations and benchmark values derive only from stored measurements',async()=>{
 assert.equal(workflowMetrics([]).completion_rate,null);const s=setup(),id=await start(s);let r=await complete(s,id);r=await s.engine.command(id,'benchmark',{revision:r.revision,manual_ms:3600000},'owner');const b=benchmarkMetrics(r);assert.equal(b.assisted_ms,r.duration_ms);assert.equal(b.time_saved_ms,3600000-r.duration_ms);assert.equal(b.complete,false);assert.equal(workflowMetrics(await s.engine.list()).successful,1);assert.equal(workflowMetrics(await s.engine.list()).estimated_cost_usd,null);
});

test('funnel and quality templates execute through the same review and evidence engine',async()=>{
 for(const template of ['funnel','quality']){
  const s=setup({tool:async(name,window)=>({id:crypto.randomUUID(),tool:name,source:name==='funnel'||name==='overview'?'Supabase':'Supabase + PostHog',window,query:'approved aggregate query',checked_at:'2026-12-08T12:00:00Z',data:name==='funnel'?[{device:'Desktop',sessions:100,carts:50,checkouts:30,payments:20,purchases:10}]:name==='web_compare'?{status:'match',differences:[]}:name==='reconcile'?{missing_in_posthog:[],missing_in_database:[]}:{orders:10}})});
  const r=await s.engine.create({input:{template,dataset:'fieldwork_live_v2',start:'2026-11-01',end:'2026-11-24',ai:false},key:crypto.randomUUID()},'owner');await s.engine.command(r.id,'queue',{revision:0},'owner');const done=await complete(s,r.id);
  assert.equal(done.state,'awaiting_review');assert.ok(done.findings.some(c=>c.type==='hypothesis'));assert.equal(done.assessment.passed,true);assert.ok(done.draft.fields.recommendation);assert.equal(done.draft.workflow_review,undefined);
 }
});

test('optional interpretation uses only pinned evidence and existing bounded model tooling',async()=>{
 const old=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/responses');const body=JSON.parse(options.body);assert.equal(body.store,false);calls++;return Response.json(calls===1?{output:[{type:'function_call',name:'experiment',arguments:'{}',call_id:'cached'}]}:{output:[{type:'message',content:[{type:'output_text',text:'Supabase and PostHog describe demo activity. Human verification required.'}]}]});};
 try{const deps=workflowDependencies({OPENAI_API_KEY:'test-only-placeholder',OPENAI_MODEL:'test-model'}),result=await deps.interpret({input,findings:[],evidence:[{id:'e1',tool:'experiment',data}]});assert.equal(calls,2);assert.equal(result.mode,'agent');assert.equal(result.usage,null);assert.match(result.verification,/human/);}finally{globalThis.fetch=old;}
});
