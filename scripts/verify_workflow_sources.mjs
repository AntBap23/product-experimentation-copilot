// Opt-in read-only integration check. Never run automatically in CI.
// Reads only existing source credentials in memory; no model key is loaded.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const envFile=process.argv[process.argv.indexOf('--env-file')+1];
if(!process.argv.includes('--env-file')||!envFile)throw Error('Pass an existing server env file with --env-file.');
const allowed=new Set(['SUPABASE_URL','SUPABASE_SECRET_KEY','POSTHOG_PROJECT_ID','POSTHOG_PERSONAL_API_KEY','POSTHOG_APP_HOST']);
const bindings={WORKFLOW_OWNER_IDS:'source-verification'};
for(const line of readFileSync(envFile,'utf8').split('\n')){const at=line.indexOf('=');const key=line.slice(0,at).trim();if(at>0&&allowed.has(key))bindings[key]=line.slice(at+1).trim().replace(/^(['"])(.*)\1$/,'$2');}
const require=createRequire(new URL('../sites/fieldwork-agent/package.json',import.meta.url)),{build}=require('esbuild'),{Miniflare}=require('miniflare');
const root=fileURLToPath(new URL('../',import.meta.url));
const bundle=await build({stdin:{contents:`import {WorkflowOperations} from './sites/fieldwork-agent/worker/workflows.ts';import {workflowApi} from './sites/fieldwork-agent/lib/workflows/api.mjs';export {WorkflowOperations};export default {fetch(request,env){return workflowApi(request,env,{user:'source-verification',namespace:env.WORKFLOW_OPERATIONS});}};`,resolveDir:root},bundle:true,write:false,format:'esm',platform:'neutral',external:['cloudflare:workers']});
const mf=new Miniflare({host:'127.0.0.1',modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-15',bindings,durableObjects:{WORKFLOW_OPERATIONS:{className:'WorkflowOperations',useSQLite:true}}});
const request=async(path='',body)=>{const r=await mf.dispatchFetch('https://local.test/api/workflows'+path,{...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});const result=await r.json();if(!r.ok)throw Error(`Verification request failed: HTTP ${r.status}`);return result;};
try{
 let {run}=await request('',{key:crypto.randomUUID(),input:{template:'experiment',dataset:'fieldwork_experiment_live_v1',start:'2026-10-27',end:'2026-11-24',ai:false}});
 await request('/'+run.id,{action:'queue',revision:run.revision});
 const until=Date.now()+180000;
 do{await new Promise(r=>setTimeout(r,500));({run}=await request('/'+run.id));}while(['queued','running'].includes(run.state)&&Date.now()<until);
 const result={checked_at:new Date().toISOString(),state:run.state,window:run.input,execution_ms:run.duration_ms,sources:run.evidence.map(e=>({source:e.source,tool:e.tool,checked_at:e.checked_at,variant_count:e.data.variants?.length})),step_statuses:run.steps.map(s=>({step:s.id,status:s.status,attempts:s.attempts})),error:run.error,structured_assessment:run.assessment||null,model_calls:0,production_writes:0};
 mkdirSync('outputs',{recursive:true});writeFileSync('outputs/workflow-source-verification.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));if(run.state!=='awaiting_review')process.exitCode=1;
}finally{await mf.dispose();}
