import {env as workerEnv} from 'cloudflare:workers';
import {runEvaluations} from '../../../lib/platform/workflow-evals.mjs';
import {workflowApi} from '../../../lib/workflows/api.mjs';
import { api } from '../../../lib/platform/http.mjs';
import { config } from '../../../lib/config';
import { getChatGPTUser } from '../../chatgpt-auth';
export const dynamic = 'force-dynamic';
async function handle(request:Request) {
 const user=await getChatGPTUser();
 if(new URL(request.url).pathname.startsWith('/api/workflows'))return workflowApi(request,config(),{user:user?.userId,evaluations:runEvaluations,namespace:(workerEnv as Cloudflare.Env).WORKFLOW_OPERATIONS});
 return api(request,config(),{user:user?.userId,app:'analytics'});
}
export {handle as GET,handle as POST};
