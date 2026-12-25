import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdir, mkdtemp, readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, extractRecord } from '../src/evaluate.mjs';

const root=fileURLToPath(new URL('../', import.meta.url));
const output=path.resolve(process.argv[2]??path.join(root,'proof'));
const work=await mkdtemp(path.join(tmpdir(),'restoregate-'));
const pub=path.join(work,'publisher'), recv=path.join(work,'receiver');
for(const d of [pub,recv,path.join(pub,'empty'),path.join(recv,'audit')])await mkdir(d,{recursive:true});
await mkdir(output); // Never overwrite an earlier evidence bundle.
const logs=path.join(output,'cli');await mkdir(logs);
const bin=(name)=>path.join(root,'node_modules','.bin',name);
const env=(home)=>({PATH:process.env.PATH,HOME:home,USERPROFILE:home,TMPDIR:work,
  ...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})});
let commandIndex=0;
async function cli(name,args,home,expectOk=true){
  const r=spawnSync(process.execPath,[bin(name),...args],{cwd:home,env:env(home),encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024});
  if(r.error)throw r.error;
  await writeFile(path.join(logs,String(++commandIndex).padStart(3,'0')+'-'+name+'.txt'),(r.stdout??'')+(r.stderr??''));
  if(expectOk)assert.equal(r.status,0,r.stderr||r.stdout);
  else assert.notEqual(r.status,0,'negative control unexpectedly succeeded');
  return r;
}
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
const cfg=path.join(pub,'box.config.json');
await cli('knolo-box',['init','--config',cfg,'--skills',path.join(root,'pack','skills'),'--managed-skills',path.join(pub,'empty'),'--agent','restoregate-publisher'],pub);
await cli('knolo-box',['build','--config',cfg],pub);
const built=path.join(pub,'.knolo','box');
const pins=await json(path.join(built,'pins.json'));
assert.deepEqual(Object.keys(pins.scopes),['skills']);
await cli('knolo-box',['export','--config',cfg,'--out',path.join(work,'export'),'--license','Apache-2.0'],pub);
const exported=path.join(work,'export');
const image=path.join(output,'skills.v5'), policyPath=path.join(output,'policy.json');
await copyFile(path.join(exported,'skills.v5'),image);
await copyFile(path.join(built,'policy.json'),policyPath);
const pin=pins.scopes.skills;
assert.equal(await sha(image),pin.sha256);
await writeFile(path.join(output,'pin.json'),JSON.stringify({sha256:pin.sha256,stateRoot:pin.stateRoot},null,2)+'\n');
await cli('knolo',['verify',image],recv);
const config=path.join(recv,'knolo-mcp.json');
await cli('knolo',['mount','add','sha256:'+pin.sha256,'--path',image,'--policy',policyPath,'--config',config,'--id','skills','--agent','restoregate-reviewer','--audit-dir',path.join(recv,'audit')],recv);

// JSON-RPC over stdio only, without a listening socket or model.
const child=spawn(process.execPath,[bin('knolo-mcp'),'--config',config],{cwd:recv,env:env(recv),stdio:['pipe','pipe','pipe']});
const pending=new Map();let seq=0;let stderr='';
child.stderr.setEncoding('utf8');child.stderr.on('data',c=>stderr+=c);
const reader=createInterface({input:child.stdout});
reader.on('line',line=>{
  let m;try{m=JSON.parse(line)}catch{return}
  const p=pending.get(m.id);if(!p)return;
  pending.delete(m.id);clearTimeout(p.timer);
  if(m.error)p.reject(new Error(JSON.stringify(m.error)));else p.resolve(m.result);
});
child.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('MCP exited '+stderr))}pending.clear()});
function rpc(method,params){
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error('MCP timeout '+method+' '+stderr));},30000);
    pending.set(id,{resolve,reject,timer});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  });
}
async function call(name,args){
  const r=await rpc('tools/call',{name,arguments:args});
  if(r.isError)throw new Error(JSON.stringify(r));
  return r.structuredContent??JSON.parse(r.content[0].text);
}
const results=[];
try {
  const init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'restoregate',version:'0.1.0'}});
  assert.equal(init.serverInfo.name,'knolo');
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const list=await rpc('tools/list',{});
  for(const name of ['knolo_search','knolo_get','knolo_verify','knolo_status'])assert.ok(list.tools.some(t=>t.name===name));
  const verify=await call('knolo_verify',{imageId:'skills'});
  assert.equal(verify.results[0].valid,true);
  assert.equal(verify.results[0].stateRoot,pin.stateRoot);
  assert.equal((await call('knolo_status',{})).mounts[0].stateRoot,pin.stateRoot);
  async function retrieve(code,marker){
    const search=await call('knolo_search',{query:'restoregate '+code,imageIds:['skills']});
    // No reliance on rank alone: accept exactly one retrieved record of the requested ID.
    const records=[];
    for(const hit of search.hits){
      if(!hit.excerpt?.includes(code))continue;
      assert.equal(hit.imageId,'skills');assert.equal(hit.stateRoot,pin.stateRoot);
      const got=await call('knolo_get',{imageId:hit.imageId,objectId:hit.objectId,stateRoot:hit.stateRoot});
      try {
        const data=extractRecord(got.content,marker);
        if(marker==='RG_POLICY' ? data.schema==='restoregate-policy-v1' : data.caseId===code)
          records.push({data,objectId:hit.objectId,source:hit.source??null});
      } catch {}
    }
    assert.equal(records.length,1,'unique exact evidence missing for '+code);
    const receipt=search.receipts[0];assert.match(receipt.receiptId,/^qr_/);
    const bundle=path.join(output,code+'.receipt.json');
    await cli('knolo',['receipt','export',receipt.receiptId,'--config',config,'--redact','--out',bundle],recv);
    await cli('knolo',['receipt','verify',bundle,'--pack',image],recv);
    await cli('knolo',['receipt','cite',bundle,'--pack',image,'--out',path.join(output,code+'.citation.json')],recv);
    return {...records[0],receiptId:receipt.receiptId,bundle:path.basename(bundle)};
  }
  const policy=await retrieve('rgpolicy001','RG_POLICY');
  const expected=['READY','HOLD','HOLD','BLOCK','BLOCK','HOLD','HOLD','HOLD'];
  for(let i=1;i<=expected.length;i++){
    const code='rgcase'+String(i).padStart(3,'0'), ev=await retrieve(code,'RG_EVIDENCE');
    const decision=evaluate(policy.data,ev.data);
    assert.equal(decision.status,expected[i-1],code);
    results.push({caseId:code,...decision,policyObjectId:policy.objectId,
      evidenceObjectId:ev.objectId,receipt:ev.bundle,policyReceipt:policy.bundle});
  }
  // Unknown case: no record with requested id, never fabricate READY from fuzzy hits.
  const unknown=await call('knolo_search',{query:'restoregate rgcase999',imageIds:['skills']});
  assert.equal(unknown.hits.some(h=>h.excerpt?.includes('rgcase999')),false);
  // Three negative controls using separate temporary copies, keeping source proof untouched.
  const b=await json(path.join(output,'rgcase001.receipt.json'));
  const tampered=path.join(work,'tampered.json');
  b.pack.byteSha256='0'.repeat(64);
  await writeFile(tampered,JSON.stringify(b));
  await cli('knolo',['receipt','verify',tampered,'--pack',image],recv,false);
  await cli('knolo',['receipt','cite',tampered,'--pack',image],recv,false);
  const corrupted=path.join(work,'corrupted.v5');
  const bytes=await readFile(image);bytes[Math.floor(bytes.length/2)]^=1;await writeFile(corrupted,bytes);
  await cli('knolo',['receipt','verify',path.join(output,'rgcase001.receipt.json'),'--pack',corrupted],recv,false);
  await writeFile(path.join(output,'report.json'),JSON.stringify({schema:'restoregate-report-v1',
    imagePin:{sha256:pin.sha256,stateRoot:pin.stateRoot},policy:policy.data,
    results,controls:{unknownCase:'no exact match',alteredPin:'verify and cite rejected',alteredImage:'verify rejected'},
    note:'Receipts replay retrieval and integrity, not the truth of observations or decision.'},null,2)+'\n');
  console.log('Verified '+results.length+' decisions, 9 exported/verified/cited receipts, 4 negative control outcomes.');
  console.log(pin.sha256,pin.stateRoot);
} finally { reader.close(); child.stdin.end(); child.kill('SIGTERM'); }
