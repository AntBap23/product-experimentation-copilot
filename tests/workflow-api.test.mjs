import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkflowEngine} from '../platform/workflows.mjs';
import {workflowApi} from '../sites/fieldwork-agent/lib/workflows/api.mjs';
import {publicDemoApi} from '../sites/fieldwork-agent/deploy/public-api.mjs';
import {runEvaluations,gradeClaims} from '../platform/workflow-evals.mjs';
import {readFileSync} from 'node:fs';
const memory=()=>{const map=new Map();let queue=Promise.resolve();const tx={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{for(const [key,value]of typeof k==='string'?[[k,v]]:Object.entries(k))map.set(key,structuredClone(value));},setAlarm:async()=>{}};return {...tx,transaction(work){const r=queue.then(()=>work(tx));queue=r.catch(()=>{});return r;}};};
const origin='https://private.test';
const req=(path='',body,headers={})=>new Request(origin+'/api/workflows'+path,{...(body?{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)}:{headers})});
const input={template:'quality',dataset:'fieldwork_live_v2',start:'2026-11-01',end:'2026-11-24',ai:false};
function namespace(){const engines=new Map();return {idFromName:n=>n,get:id=>new Proxy({}, {get:(_,method)=>async(...args)=>{if(!engines.has(id))engines.set(id,new WorkflowEngine(memory()));try{return {value:await engines.get(id)[method](...args)};}catch(e){return {error:{status:e.status||503,message:e.message}};}}})};}
test('workflow routes fail closed for anonymous, non-owner and missing binding',async()=>{
 const env={WORKFLOW_OWNER_IDS:'owner'},ns=namespace();for(const user of [undefined,'other'])assert.equal((await workflowApi(req(),env,{user,namespace:ns})).status,403);
 assert.equal((await workflowApi(req(),env,{user:'owner'})).status,503);
 assert.equal((await workflowApi(req(),{}, {user:'owner',namespace:ns})).status,403);
 const spoof=req('',undefined,{'oai-authenticated-user-id':'owner'});assert.equal((await workflowApi(spoof,env,{namespace:ns})).status,403);
});
test('public target rejects workflow endpoints before authorization or quota dispatch',async()=>{
 for(const path of ['', '/abc', '/abc/export'])assert.equal((await publicDemoApi(req(path,{action:'approve'}),{},{})).status,404);
});
test('owner workflows are isolated, strict, same-origin and optimistic',async()=>{
 const ns=namespace(),env={WORKFLOW_OWNER_IDS:'owner,second'},call=(r,user='owner')=>workflowApi(r,env,{user,namespace:ns,evaluations:runEvaluations});
 assert.equal((await call(req('',{input,key:crypto.randomUUID()},{origin:'https://foreign.test'}))).status,403);
 assert.equal((await call(req('',{input,key:crypto.randomUUID(),actor:'spoof'}))).status,400);
 const made=await call(req('',{input,key:crypto.randomUUID()}));assert.equal(made.status,201);const {run}=await made.json();
 assert.equal((await call(req('/'+run.id),'second')).status,404);
 assert.equal((await call(req('/'+run.id+'/export'))).status,409);
 assert.equal((await call(req('/'+run.id,{action:'queue',revision:0}))).status,200);
 assert.equal((await call(req('/'+run.id,{action:'cancel',revision:0}))).status,409);
 const list=await(await call(req())).json();assert.equal(list.metrics.total,1);assert.equal(list.evaluations.passed,list.evaluations.total);
});
test('workflow request body is bounded before dispatch',async()=>{
 const r=await workflowApi(req('',{input,key:'x'.repeat(65000)}),{WORKFLOW_OWNER_IDS:'owner'},{user:'owner',namespace:namespace()});assert.equal(r.status,413);
});
test('all deterministic evaluation contracts and labeled grader cases pass without model calls',()=>{
 const report=runEvaluations();assert.ok(report.total>=25);assert.equal(report.passed,report.total);assert.equal(report.corpus.grader_accuracy,1);assert.ok(report.corpus.critical_numerical_errors>0);
 assert.equal(gradeClaims([{type:'fact',text:'imaginary',evidence_ids:['fake'],assertion:{evidence_id:'fake',path:['orders'],value:500}}],[]).passed,false);
});
test('canonical server modules stay synchronized without reading credentials',()=>{
 for(const site of ['fieldwork-agent','fieldwork-supply'])for(const name of ['workflows.mjs','workflow-evals.mjs','workflow-claims.mjs'])assert.equal(readFileSync(new URL('../platform/'+name,import.meta.url),'utf8'),readFileSync(new URL('../sites/'+site+'/lib/platform/'+name,import.meta.url),'utf8'));
});
