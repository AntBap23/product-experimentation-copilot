import {HttpError} from '../platform/core.mjs';
import {workflowMetrics,benchmarkMetrics} from '../platform/workflows.mjs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const keys=(body,allowed)=>{if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k)))throw new HttpError(400,'Unsupported workflow parameters.');};
export async function workflowApi(request,env,{user,namespace,evaluations}={}){
 try{
  const owners=String(env.WORKFLOW_OWNER_IDS||'').split(',').map(s=>s.trim()).filter(Boolean);
  if(!user||!owners.includes(user))throw new HttpError(403,'Workflow operations require an explicitly authorized private analyst identity.');
  if(!namespace)throw new HttpError(503,'Workflow persistence is not configured for this private deployment.');
  const url=new URL(request.url);
  if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin)throw new HttpError(403,'Use workflows from their own application.');
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user));
  const actor=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const stub=namespace.get(namespace.idFromName(actor));
  const call=async(method,...args)=>{const result=await stub[method](...args);if(result.error)throw new HttpError(result.error.status,result.error.message);return result.value;};
  const match=url.pathname.match(/^\/api\/workflows(?:\/([-a-f0-9]{36})(?:\/(export))?)?$/);
  if(!match)throw new HttpError(404,'Workflow endpoint not found.');
  if(request.method==='GET'){
   if(!match[1]){const runs=await call('list');return json({runs,metrics:workflowMetrics(runs),evaluations:evaluations?evaluations():null});}
   const run=await call('get',match[1]);
   if(match[2]&&run.state!=='approved')throw new HttpError(409,'Approve this report before exporting it.');
   return json(match[2]?{execution:run,benchmark:benchmarkMetrics(run),exported_at:new Date().toISOString()}:{run,benchmark:benchmarkMetrics(run)});
  }
  if(request.method!=='POST'||match[2])throw new HttpError(405,'Method not allowed.');
  if(!request.headers.get('content-type')?.startsWith('application/json'))throw new HttpError(415,'Send workflow parameters as JSON.');
  let bytes=0;const chunks=[],reader=request.body?.getReader();
  if(reader)while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>64000){await reader.cancel();throw new HttpError(413,'Workflow request is too large.');}chunks.push(part.value);}
  const all=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}
  let body;try{body=JSON.parse(new TextDecoder().decode(all));}catch{throw new HttpError(400,'Send valid workflow JSON.');}
  if(!match[1]){keys(body,['input','key','workflow_id']);return json({run:await call('create',body,actor)},201);}
  keys(body,['action','revision','fields','reason','review_ms','manual_ms']);
  return json({run:await call('command',match[1],body.action,body,actor)});
 }catch(error){return json({error:error instanceof HttpError?error.message:'Workflow storage is temporarily unavailable. Refresh before retrying.',retryable:!(error instanceof HttpError)||error.status>=500},error instanceof HttpError?error.status:503);}
}
