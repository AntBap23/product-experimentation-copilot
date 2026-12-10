import {readdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
for(const site of ['fieldwork-agent','fieldwork-supply'])for(const name of readdirSync(new URL('../platform/',import.meta.url)).filter(n=>n.endsWith('.mjs'))){
 const target=new URL('../sites/'+site+'/lib/platform/'+name,import.meta.url),temporary=new URL(target.href+'.sync-'+process.pid);
 writeFileSync(temporary,readFileSync(new URL('../platform/'+name,import.meta.url)));renameSync(temporary,target);
}
console.log('Atomically synchronized canonical server modules without reading credentials.');
