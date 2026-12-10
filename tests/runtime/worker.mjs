// Isolated runtime fixture. NEVER use this identity adapter or synthetic source
// override in a deployable Worker. Production uses trusted Sites identity.
import {WorkflowOperations} from '../../sites/fieldwork-agent/worker/workflows.ts';
import {WorkflowEngine} from '../../sites/fieldwork-agent/lib/platform/workflows.mjs';
import {workflowDependencies} from '../../sites/fieldwork-agent/lib/workflows/adapter.mjs';
import {workflowApi} from '../../sites/fieldwork-agent/lib/workflows/api.mjs';
import data from '../fixtures/experiment-summary.json';
export class TestWorkflowOperations extends WorkflowOperations{
 engine(){return new WorkflowEngine(this.ctx.storage,{...workflowDependencies({}),tool:async(name,input)=>({id:crypto.randomUUID(),tool:name,source:name==='experiment'?'Supabase':'PostHog',window:input,query:'synthetic runtime fixture',data,checked_at:new Date().toISOString()})});}
}
export default {fetch(request,env){return workflowApi(request,{WORKFLOW_OWNER_IDS:'owner,second'},{user:request.headers.get('x-test-user')||undefined,namespace:env.WORKFLOW_OPERATIONS});}};
