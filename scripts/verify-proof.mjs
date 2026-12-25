import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile, mkdtemp, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, extractRecord } from '../src/evaluate.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const dir=path.resolve(process.argv[2]??path.join(root,'proof'));
const image=path.join(dir,'skills.v5'), policyPath=path.join(dir,'policy.json');
const json=async name=>JSON.parse(await readFile(path.join(dir,name),'utf8'));
const pin=await json('pin.json'), report=await json('report.json');
assert.deepEqual(report.imagePin,pin);
assert.equal(createHash('sha256').update(await readFile(image)).digest('hex'),pin.sha256);
const work=await mkdtemp(path.join(tmpdir(),'restoregate-verify-'));
const env={PATH:process.env.PATH,HOME:work,USERPROFILE:work,TMPDIR:work,
  ...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})};
const bin=name=>path.join(root,'node_modules','.bin',name);
function cli(args){
  const r=spawnSync(process.execPath,[bin('knolo'),...args],{cwd:work,env,encoding:'utf8',timeout:60000});
  if(r.error)throw r.error;
  assert.equal(r.status,0,r.stderr);
  return r.stdout;
}
cli(['verify',image]);
const config=path.join(work,'mcp.json');
await mkdir(path.join(work,'audit'));
cli(['mount','add','sha256:'+pin.sha256,'--path',image,'--policy',policyPath,'--config',config,'--id','skills','--agent','restoregate-independent-verifier','--audit-dir',path.join(work,'audit')]);
const child=spawn(process.execPath,[bin('knolo-mcp'),'--config',config],{cwd:work,env,stdio:['pipe','pipe','pipe']});
let stderr='',id=0;const pending=new Map();
child.stderr.setEncoding('utf8');child.stderr.on('data',x=>stderr+=x);
const rl=createInterface({input:child.stdout});
rl.on('line',line=>{
  let m;try{m=JSON.parse(line)}catch{return}
  const p=pending.get(m.id);if(!p)return;
  clearTimeout(p.timer);pending.delete(m.id);
  m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);
});
child.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('MCP stopped '+stderr))}pending.clear()});
function rpc(method,params){
  const n=++id;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(n);reject(new Error('MCP timed out '+stderr))},30000);
    pending.set(n,{resolve,reject,timer});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:n,method,params})+'\n');
  });
}
async function record(code,marker,objectId){
  const file=path.join(dir,code+'.receipt.json');
  const bundle=await json(code+'.receipt.json');
  assert.equal(bundle.receipt.query,'restoregate '+code);
  assert.equal(bundle.receipt.queryResult.stateRoot,pin.stateRoot);
  assert.equal(bundle.pack.byteSha256,pin.sha256);
  assert.ok(bundle.receipt.queryResult.hits.some(h=>h.objectId===objectId));
  const verified=JSON.parse(cli(['receipt','verify',file,'--pack',image]));
  assert.equal(verified.ok,true);
  const citation=JSON.parse(cli(['receipt','cite',file,'--pack',image]));
  assert.deepEqual(citation,await json(code+'.citation.json'));
  const got=await rpc('tools/call',{name:'knolo_get',arguments:{imageId:'skills',objectId,stateRoot:pin.stateRoot}});
  assert.notEqual(got.isError,true);
  return extractRecord(got.structuredContent.content,marker);
}
try{
  const init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'restoregate-verifier',version:'0.1.0'}});
  assert.equal(init.serverInfo.name,'knolo');
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  assert.equal(report.results.length,8);
  const policyId=report.results[0].policyObjectId;
  const policy=await record('rgpolicy001','RG_POLICY',policyId);
  assert.deepEqual(policy,report.policy);
  for(const [i,r] of report.results.entries()){
    const code='rgcase'+String(i+1).padStart(3,'0');
    assert.equal(r.caseId,code);assert.equal(r.policyObjectId,policyId);
    assert.equal(r.receipt,code+'.receipt.json');assert.equal(r.policyReceipt,'rgpolicy001.receipt.json');
    const ev=await record(code,'RG_EVIDENCE',r.evidenceObjectId);
    assert.equal(ev.caseId,code);
    assert.deepEqual(evaluate(policy,ev),{status:r.status,reasons:r.reasons});
    console.log(code,r.status,r.reasons.join(', '));
  }
  console.log('PASS: pinned image, nine portable receipt/citation pairs and eight independently recomputed decisions.');
} finally {rl.close();child.stdin.end();child.kill('SIGTERM')}
