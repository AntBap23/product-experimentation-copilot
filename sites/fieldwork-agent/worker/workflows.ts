import {DurableObject} from 'cloudflare:workers';
import {HttpError} from '../lib/platform/core.mjs';
import {WorkflowEngine} from '../lib/platform/workflows.mjs';
import {workflowDependencies} from '../lib/workflows/adapter.mjs';

export class WorkflowOperations extends DurableObject<Record<string,string>> {
 private async result(work:()=>Promise<unknown>){try{return {value:await work()};}catch(error){return {error:{status:error instanceof HttpError?error.status:503,message:error instanceof HttpError?error.message:'Workflow storage could not complete the request.'}};}}
 private engine(){return new WorkflowEngine(this.ctx.storage,workflowDependencies(this.env));}
 async list(){return this.result(()=>this.engine().list());}
 async get(id:string){return this.result(()=>this.engine().get(id));}
 async create(body:{input:object;key:string;workflow_id?:string},actor:string){return this.result(()=>this.engine().create(body,actor));}
 async command(id:string,action:string,body:object,actor:string){return this.result(()=>this.engine().command(id,action,body,actor));}
 async alarm(){await this.engine().tick();}
}
