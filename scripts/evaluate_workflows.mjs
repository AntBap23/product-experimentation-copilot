import {writeFileSync,mkdirSync} from 'node:fs';
import {runEvaluations} from '../platform/workflow-evals.mjs';
const result=runEvaluations();mkdirSync('outputs',{recursive:true});writeFileSync('outputs/workflow-evaluations.json',JSON.stringify(result,null,2)+'\n');
console.log(`${result.passed}/${result.total} deterministic contract cases passed. Synthetic grader accuracy: ${100*result.corpus.grader_accuracy}%. No model calls.`);
if(result.passed!==result.total||result.corpus.grader_accuracy!==1)process.exitCode=1;
