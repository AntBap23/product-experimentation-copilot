import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

test('public deployment preserves hosted variables and refuses a private build',()=>{
 const root=mkdtempSync(join(tmpdir(),'fieldwork-deploy-'));
 try{
 mkdirSync(join(root,'dist/server'),{recursive:true});
 mkdirSync(join(root,'node_modules/wrangler/bin'),{recursive:true});
 // Simulate Wrangler's documented replacement behavior without a network call.
 writeFileSync(join(root,'node_modules/wrangler/bin/wrangler.js'),`const args=process.argv.slice(2);console.log(JSON.stringify({vars:args.includes('--keep-vars')?{PUBLIC_STOREFRONT_URL:'https://store.example'}:{}}));`);
 const path=join(root,'dist/server/wrangler.json');
 writeFileSync(path,JSON.stringify({name:'fieldwork-analytics-demo',durable_objects:{bindings:[{name:'PUBLIC_DEMO_USAGE'}]}}));
 const script=resolve('sites/fieldwork-agent/scripts/run-resume.mjs');
 const result=spawnSync(process.execPath,[script,'deploy'],{cwd:root,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.equal(JSON.parse(result.stdout).vars.PUBLIC_STOREFRONT_URL,'https://store.example');
 writeFileSync(path,JSON.stringify({name:'private-site'}));
 const rejected=spawnSync(process.execPath,[script,'deploy'],{cwd:root,encoding:'utf8'});
 assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/not the standalone resume demo/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
