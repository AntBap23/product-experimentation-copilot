import {runTool,openAIAnalysis,HttpError} from '../platform/core.mjs';
import {compareExperiments} from '../platform/experiment-live.mjs';
import {createReadoutDraft} from '../readout/readout.mjs';

export function workflowDependencies(env){return {
 tool:(name,input)=>runTool(name,input,env),
 interpret:async run=>{
  if(!env.OPENAI_API_KEY||!env.OPENAI_MODEL)throw new HttpError(400,'The existing OpenAI analyst must be configured before selecting AI interpretation.');
  // Reuse the existing bounded Responses loop and pinned tool outputs. No new queries,
  // arbitrary SQL, write tools, or unbounded conversations enter workflow storage.
  const result=await openAIAnalysis(`Prepare a descriptive ${run.input.template} investigation from the pinned evidence. Distinguish facts, hypotheses, limitations and recommended investigation steps. Do not infer causality, significance, root causes or authorization to ship. Cite the data systems and scope.`,run.input,env,async name=>{
   const e=run.evidence.find(e=>e.tool===name);if(!e)throw new HttpError(400,'This workflow only provides its pinned evidence tools.');return e;
  });
  return {mode:result.mode,model:result.model,answer:result.answer,notes:result.notes,usage:null,verification:'Model prose requires human verification against the structured findings.'};
 },
 makeDraft:run=>{
  if(run.input.template==='experiment'){
   const e=run.evidence.find(e=>e.tool==='experiment'),other=run.evidence.find(e=>e.tool==='experiment_posthog');
   const snapshot={data:e.data,evidence:e,other_evidence:other,comparison:other?compareExperiments(e.data,other.data):{status:'unavailable'},checked_at:e.checked_at};
   return createReadoutDraft(snapshot,{answer:run.ai?.mode==='agent'?run.ai:null,contextEvidence:run.evidence});
  }
  return {version:1,created_at:new Date().toISOString(),contextEvidence:structuredClone(run.evidence),fields:{title:run.input.template==='funnel'?'Funnel performance investigation':'Data quality investigation',executiveSummary:run.findings.filter(c=>c.type==='fact').map(c=>c.text).join('\n'),conclusion:'Descriptive evidence; a root cause has not been established.',recommendation:run.findings.filter(c=>c.type==='recommendation').map(c=>c.text).join('\n'),risks:run.findings.filter(c=>c.type==='limitation').map(c=>c.text).join('\n'),nextSteps:'Validate source completeness and investigate the flagged exceptions.',analystNotes:run.ai?.mode==='agent'?run.ai.answer:'',reviewer:'',owner:'',decision:'Needs human review'}};
 }
};}
