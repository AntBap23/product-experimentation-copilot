import {HttpError,windowArgs} from './core.mjs';
import {gradeClaims} from './workflow-claims.mjs';
import {experimentWindow,compareExperiments} from './experiment-live.mjs';

export const TEMPLATES={experiment:{name:'Experiment Readout',tools:['experiment','experiment_posthog']},funnel:{name:'Funnel Performance Investigation',tools:['funnel','overview','web_compare']},quality:{name:'Data Quality Investigation',tools:['web_compare','reconcile']}};
const ACTIVE=['queued','running'];
const clone=structuredClone;
const conflict=message=>{throw new HttpError(409,message)};
export function validateWorkflow(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['template','dataset','start','end','ai'].includes(k)))throw new HttpError(400,'Choose a supported workflow and its cohort and dates.');
 if(typeof input.template!=='string'||!Object.hasOwn(TEMPLATES,input.template)||typeof input.ai!=='boolean')throw new HttpError(400,'Choose a supported template and explicit AI setting.');
 const window=windowArgs(input);
 if(input.template==='experiment')experimentWindow(window);
 else if(window.dataset!=='fieldwork_live_v2')throw new HttpError(400,'Funnel and quality workflows use Website activity.');
 return {template:input.template,...window,ai:input.ai};
}
export function classifyError(error){
 const status=error?.status;
 if(error?.name==='TimeoutError'||error?.name==='AbortError')return {code:'timeout',retryable:true,message:'The source timed out. A bounded retry is available.'};
 if(status===429||status>=500)return {code:'source_unavailable',retryable:true,message:'A required source or model is unavailable. Check source access and limits.'};
 if(status===400||status===401||status===403)return {code:'configuration',retryable:false,message:'Check the workflow scope and server source configuration.'};
 return {code:'execution_error',retryable:false,message:'The step could not complete. Inspect the source configuration before creating a new execution.'};
}
const timestamp=now=>new Date(now).toISOString();
function event(run,type,now,detail={}){run.history.push({type,at:timestamp(now),...detail});}
const summary=r=>({id:r.id,workflow_id:r.workflow_id,template:r.input.template,input:r.input,state:r.state,created_at:r.created_at,started_at:r.started_at,completed_at:r.completed_at,duration_ms:r.duration_ms,error:r.error,review:r.review,assessment:r.assessment,revision:r.revision});

/** Owner-scoped storage; all state transitions are atomic. External I/O is outside transactions. */
export class WorkflowEngine{
 /** @param {any} storage @param {{tool?:Function,interpret?:Function,makeDraft?:Function,now?:()=>number}} [options] */
 constructor(storage,{tool,interpret,makeDraft,now=Date.now}={}){Object.assign(this,{storage,tool,interpret,makeDraft,now});}
 async list(){const ids=await this.storage.get('index')||[];return Promise.all(ids.map(async id=>summary(await this.get(id))));}
 async get(id){const run=await this.storage.get('run:'+id);if(!run)throw new HttpError(404,'Workflow execution not found.');return run;}
 /** @param {{input:any,key:string,workflow_id?:string|null}} options @param {string} actor */
 async create({input,key,workflow_id=null},actor){
  input=validateWorkflow(input);
  if(typeof key!=='string'||!/^[-a-zA-Z0-9]{16,80}$/.test(key))throw new HttpError(400,'A stable idempotency key of 16–80 characters is required.');
  const now=this.now();
  return this.storage.transaction(async tx=>{
   const existing=await tx.get('key:'+key);
   if(existing){const r=await tx.get('run:'+existing);if(JSON.stringify(r.input)!==JSON.stringify(input)||(workflow_id&&r.workflow_id!==workflow_id))conflict('This key already belongs to a different workflow input.');return r;}
   const ids=await tx.get('index')||[];
   if(ids.length>=200)throw new HttpError(429,'This owner workspace has reached its 200-execution retention limit. Export records before provisioning another workspace.');
   const day=timestamp(now).slice(0,10),daily=await tx.get('daily');
   if(daily?.day===day&&daily.count>=10)throw new HttpError(429,'The owner limit is 10 new workflow executions per UTC day.');
   if(workflow_id){const runs=await Promise.all(ids.map(id=>tx.get('run:'+id)));const previous=runs.find(r=>r.workflow_id===workflow_id);if(!previous||JSON.stringify(previous.input)!==JSON.stringify(input))throw new HttpError(400,'Repeat a known workflow with the same validated input.');}
   const run={id:crypto.randomUUID(),workflow_id:workflow_id||crypto.randomUUID(),input,state:'draft',revision:0,created_at:timestamp(now),started_at:null,completed_at:null,duration_ms:null,evidence:[],findings:[],draft:null,ai:null,error:null,review:{status:'pending',review_ms:0,rework:0},benchmark:null,history:[],steps:[...TEMPLATES[input.template].tools.map(tool=>({id:tool,kind:'read'})),{id:'validate',kind:'validate'},{id:'interpret',kind:input.ai?'model':'guided'},{id:'draft',kind:'draft'}].map(s=>({...s,status:'pending',attempts:0,started_at:null,completed_at:null,error:null}))};
   event(run,'created',now,{actor});await tx.put({['run:'+run.id]:run,['key:'+key]:run.id,index:[run.id,...ids],daily:{day,count:daily?.day===day?daily.count+1:1}});return run;
  });
 }
 async command(id,action,body={},actor){
  const now=this.now();
  return this.storage.transaction(async tx=>{
   const run=await tx.get('run:'+id);if(!run)throw new HttpError(404,'Workflow execution not found.');
   if(body.revision!==run.revision)conflict('This execution changed. Refresh before saving your decision.');
   if(action==='queue'){
    if(run.state!=='draft')conflict('Only a draft can be queued.');
    const ids=await tx.get('index')||[],runs=await Promise.all(ids.map(i=>tx.get('run:'+i)));
    if(runs.filter(r=>ACTIVE.includes(r.state)).length>=2)throw new HttpError(429,'At most two executions may be active for this owner.');
    run.state='queued';await tx.setAlarm(now+1);
   }else if(action==='cancel'){
    if(!['draft',...ACTIVE].includes(run.state))conflict('This execution cannot be cancelled.');
    run.state='cancelled';for(const step of run.steps)if(['running','pending'].includes(step.status)){step.status='cancelled';step.token=null;}
    finish(run,now);
   }else if(action==='retry'){
    const step=run.steps.find(s=>s.status==='failed');
    if(run.state!=='failed'||!step?.error?.retryable||step.kind!=='read'||step.attempts>=5)conflict('Only a failed safe read with remaining attempts can be retried.');
    const ids=await tx.get('index')||[],runs=await Promise.all(ids.map(i=>tx.get('run:'+i)));
    if(runs.filter(r=>ACTIVE.includes(r.state)).length>=2)throw new HttpError(429,'At most two executions may be active for this owner.');
    step.status='pending';step.error=null;run.error=null;run.state='queued';run.completed_at=null;await tx.setAlarm(now+1);
   }else if(action==='save'||action==='approve'||action==='reject'){
    if(!['awaiting_review','rejected'].includes(run.state)||!run.draft)conflict('Only a draft awaiting review or rejected draft may be reviewed.');
    if(!Number.isFinite(body.review_ms)||body.review_ms<0||body.review_ms>86400000)throw new HttpError(400,'Review time must be a recorded duration of up to one day.');
    if(body.fields){if(typeof body.fields!=='object'||Array.isArray(body.fields)||Object.entries(body.fields).some(([k,v])=>!Object.hasOwn(run.draft.fields,k)||typeof v!=='string'||v.length>6000))throw new HttpError(400,'Edit supported narrative fields using up to 6,000 characters each.');run.draft.fields={...run.draft.fields,...body.fields};}
    if(action==='reject'&&(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>2000))throw new HttpError(400,'Provide a rejection reason of up to 2,000 characters.');
    if(action==='approve'&&run.state==='rejected')conflict('Save the revised draft for review before approving.');
    run.review.review_ms+=body.review_ms;run.review.status=action==='approve'?'approved':action==='reject'?'rejected':'pending';
    run.state=action==='approve'?'approved':action==='reject'?'rejected':'awaiting_review';
    if(action==='reject')run.review.rework++;
    run.review.at=timestamp(now);run.review.actor=actor;run.review.reason=action==='reject'?body.reason.trim():null;
    run.draft.workflow_review={status:run.review.status,actor,at:timestamp(now),execution_id:run.id};
    event(run,'revision',now,{actor,fields:clone(run.draft.fields),decision:run.review.status,reason:run.review.reason});
   }else if(action==='benchmark'){
    if(!Number.isFinite(body.manual_ms)||body.manual_ms<=0||body.manual_ms>30*86400000)throw new HttpError(400,'Record a positive measured manual baseline, up to 30 days.');
    run.benchmark={manual_ms:body.manual_ms,recorded_at:timestamp(now),actor};
   }else throw new HttpError(400,'Unsupported workflow action.');
   run.revision++;event(run,action,now,{actor});
   if(new TextEncoder().encode(JSON.stringify(run)).byteLength>115000)throw new HttpError(413,'Revision history is full. Export the execution before creating another.');
   await tx.put('run:'+id,run);return run;
  });
 }
 async tick(){
  const now=this.now();
  const work=await this.storage.transaction(async tx=>{
   const ids=await tx.get('index')||[];let work=null,next=null;
   for(const id of ids){
    const run=await tx.get('run:'+id);if(!ACTIVE.includes(run.state))continue;
    let step=run.steps.find(s=>s.status==='running');
    if(step){
     if(step.lease_until>now){next=Math.min(next??Infinity,step.lease_until);continue;}
     step.token=null;step.error={code:'interrupted',retryable:step.kind==='read',message:step.kind==='model'?'Model execution was interrupted. It will not be repeated automatically.':'Execution was interrupted before its checkpoint.'};
     if(step.kind==='read'&&step.attempts<3)step.status='pending';else{step.status='failed';run.state='failed';run.error=step.error;finish(run,now);event(run,'interrupted',now,{step:step.id});await tx.put('run:'+id,run);continue;}
    }
    step=run.steps.find(s=>s.status==='pending');
    if(!step)continue;
    if(step.next_at>now){next=Math.min(next??Infinity,step.next_at);continue;}
    if(work){next=Math.min(next??Infinity,now+100);continue;}
    run.state='running';run.started_at??=timestamp(now);step.status='running';step.attempts++;step.started_at=timestamp(now);step.token=crypto.randomUUID();step.lease_until=now+360000;
    event(run,'step_started',now,{step:step.id,attempt:step.attempts});await tx.put('run:'+id,run);work={run,step:clone(step)};next=Math.min(next??Infinity,step.lease_until);
   }
   if(next!==null)await tx.setAlarm(next);return work;
  });
  if(!work)return;
  const {run,step}=work;let result,error;
  try{
   if(step.kind==='read')result=await this.tool(step.id,run.input);
   else if(step.kind==='validate')result=workflowFindings(run);
   else if(step.kind==='model')result=await this.interpret(run);
   else if(step.kind==='guided')result={mode:'guided',answer:'Structured findings use the existing metric tools. No model was called.',usage:null};
   else result=await this.makeDraft(run);
   if(new TextEncoder().encode(JSON.stringify(result)).byteLength>85000)throw new HttpError(400,'Evidence exceeds the supported aggregate size. Narrow the scope.');
  }catch(e){error=classifyError(e);}
  await this.storage.transaction(async tx=>{
   const current=await tx.get('run:'+run.id),s=current.steps.find(s=>s.id===step.id);
   if(current.state!=='running'||s.token!==step.token)return;
   s.token=null;
   if(error){
    s.error=error;
    if(s.kind==='read'&&error.retryable&&s.attempts<3){s.status='pending';s.next_at=this.now()+1000*2**s.attempts;event(current,'retry_scheduled',this.now(),{step:s.id,code:error.code});}
    else{s.status='failed';current.error=error;current.state='failed';finish(current,this.now());event(current,'failed',this.now(),{step:s.id,code:error.code});}
   }else{
    s.status='completed';s.completed_at=timestamp(this.now());s.error=null;
    if(s.kind==='read'){current.evidence.push(result);s.evidence_id=result.id;}
    else if(s.kind==='validate'){current.findings=result;current.assessment=gradeClaims(result,current.evidence);}
    else if(['guided','model'].includes(s.kind))current.ai=result;
    else {current.draft=result;current.draft.id=current.id;current.state='awaiting_review';finish(current,this.now());}
    event(current,'step_completed',this.now(),{step:s.id});
   }
   // DO KV values have a size limit. Fail explicitly instead of losing a checkpoint.
   if(new TextEncoder().encode(JSON.stringify(current)).byteLength>115000){current.evidence=[];current.draft=null;current.ai=null;current.state='failed';current.error={code:'evidence_limit',retryable:false,message:'Evidence is too large. Narrow the date window.'};finish(current,this.now());}
   current.revision++;await tx.put('run:'+current.id,current);
   const ids=await tx.get('index')||[];for(const id of ids){const r=id===current.id?current:await tx.get('run:'+id);if(ACTIVE.includes(r.state)){await tx.setAlarm(this.now()+100);break;}}
  });
 }
}
function finish(run,now){run.completed_at=timestamp(now);run.duration_ms=run.started_at?now-Date.parse(run.started_at):0;}
export function workflowFindings(run){
 const findings=[],add=(type,text,evidence,path,value)=>findings.push({id:'claim-'+(findings.length+1),type,text,evidence_ids:evidence?[evidence.id]:[],...(path?{assertion:{evidence_id:evidence.id,path,value}}:{})});
 const e=run.evidence[0],d=e?.data;
 if(run.input.template==='experiment'){
  for(const [i,v]of d.variants.entries()){add('fact',`${v.variant}: ${v.purchases} purchasing visitors.`,e,['variants',i,'purchases'],v.purchases);add('fact',`${v.variant}: ${v.visitors} exposed visitors.`,e,['variants',i,'visitors'],v.visitors);}
  add('fact',`Observed conversion difference: ${d.effect.absolute_pp===null?'unavailable':d.effect.absolute_pp+' percentage points'}.`,e,['effect','absolute_pp'],d.effect.absolute_pp);
  if(d.srm.warning)add('limitation','Allocation warning: investigate assignment integrity before interpreting a treatment difference.',e,['srm','warning'],true);
  if(!d.effect.ci95_pp)add('limitation','Statistical interval unavailable for this sample. No significance or shipping conclusion is supported.',e);
  add('limitation','Payment-error and engagement guardrails are descriptive; latency, retention, refunds and a planned stopping rule are unavailable.',e);
  const other=run.evidence.find(x=>x.tool==='experiment_posthog');if(other&&compareExperiments(d,other.data).status==='mismatch')add('limitation','Source variants differ; inspect both snapshots and delivery lag before interpreting outcomes.',other);
 }else if(run.input.template==='funnel'){
  for(const [i,row]of d.entries())for(const key of ['sessions','carts','checkouts','payments','purchases'])if(row[key]!=null)add('fact',`${row.device||'Device group'}: ${row[key]} sessions reaching ${key}.`,e,[i,key],row[key]);
  add('limitation','Step reach is not a strictly ordered funnel. PostHog canonical parity is supporting evidence, not a second independently calculated conversion funnel.',e);
  add('hypothesis','Potential friction or event delivery gaps may contribute to observed step differences; a cause is unverified.',e);
 }else{
  add('fact',`Canonical comparison status: ${d.status}; ${d.differences.length} aggregate differences.`,e,['differences','length'],d.differences.length);
  const ids=run.evidence.find(x=>x.tool==='reconcile');if(ids)add('fact',`Bounded order-ID check: ${ids.data.missing_in_posthog.length} absent in PostHog; ${ids.data.missing_in_database.length} absent in Supabase.`,ids,['missing_in_posthog','length'],ids.data.missing_in_posthog.length);
  add('hypothesis','Delivery lag, mapping differences or missing capture are possible explanations; this check does not establish a root cause.',e);
  add('limitation','Aggregate parity is not record-level equality. Order-ID reconciliation covers the latest 500 orders per source.',e);
 }
 add('recommendation','Review the pinned evidence, resolve exceptions and missing measurements, and record a human decision before any business action.',e);
 return findings;
}
export function workflowMetrics(runs){
 const count=state=>runs.filter(r=>r.state===state).length,total=runs.length,completed=runs.filter(r=>['awaiting_review','approved','rejected'].includes(r.state)),durations=runs.filter(r=>r.duration_ms!=null&&r.started_at),decisions=count('approved')+count('rejected');
 const reviewed=runs.filter(r=>r.review?.actor),reworked=reviewed.filter(r=>r.review.rework>0);
 const assessed=runs.filter(r=>r.assessment),claims=assessed.reduce((s,r)=>s+r.assessment.claim_count,0);
 const failures={};for(const r of runs)if(r.error)failures[r.error.code]=(failures[r.error.code]||0)+1;
 return {total,successful:completed.length,failed:count('failed'),pending:runs.filter(r=>['draft',...ACTIVE,'awaiting_review'].includes(r.state)).length,cancelled:count('cancelled'),completion_rate:total?completed.length/total:null,average_execution_ms:durations.length?durations.reduce((s,r)=>s+r.duration_ms,0)/durations.length:null,approved:count('approved'),rejected:count('rejected'),approval_rate:decisions?count('approved')/decisions:null,rejection_rate:decisions?count('rejected')/decisions:null,failures,rework_rate:reviewed.length?reworked.length/reviewed.length:null,total_review_ms:reviewed.reduce((s,r)=>s+r.review.review_ms,0),structured_claims:{executions:assessed.length,critical_numerical_errors:assessed.reduce((s,r)=>s+r.assessment.critical_numerical_errors,0),evidence_coverage:claims?assessed.reduce((s,r)=>s+r.assessment.evidence_covered,0)/claims:null,unsupported_claim_rate:claims?Math.min(1,assessed.reduce((s,r)=>s+r.assessment.unsupported_claims,0)/claims):null},model_usage:null,estimated_cost_usd:null};
}
export function benchmarkMetrics(run){
 if(!run.benchmark||run.duration_ms==null)return null;
 const manual=run.benchmark.manual_ms,execution=run.duration_ms,review=run.review.review_ms,total=execution+review;
 return {manual_ms:manual,execution_ms:execution,review_ms:review,assisted_ms:total,time_saved_ms:manual-total,reduction_pct:(manual-total)/manual*100,wall_clock_ms:run.completed_at?Date.parse(run.review.at||run.completed_at)-Date.parse(run.created_at):null,rework_count:run.review.rework,complete:run.state==='approved'};
}
