import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate, extractRecord } from '../src/evaluate.mjs';
const load=(p,m)=>extractRecord(readFileSync(new URL('../pack/skills/'+p+'/SKILL.md',import.meta.url),'utf8'),m);
const policy=load('policy','RG_POLICY');
const evidence=i=>load('case-r'+String(i).padStart(2,'0'),'RG_EVIDENCE');
const cases=[
 ['READY',[]],['HOLD',['NO_CURRENT_ISOLATED_RESTORE:key-recovery']],
 ['HOLD',['NO_CURRENT_ISOLATED_RESTORE:key-recovery']],['BLOCK',['CONTENT_MISMATCH:configuration']],
 ['BLOCK',['CONFLICTING_RESULTS:database','CONTENT_MISMATCH:database']],
 ['HOLD',['NO_CURRENT_ISOLATED_RESTORE:key-recovery','WRONG_SNAPSHOT:key-recovery']],
 ['HOLD',['NO_CURRENT_ISOLATED_RESTORE:key-recovery']],['HOLD',['UNAVAILABLE:key-recovery']]
];
for(const [i,[status,reasons]] of cases.entries())test('fixture '+(i+1),()=>assert.deepEqual(evaluate(policy,evidence(i+1)),{status,reasons}));
test('unknown policy field fails closed',()=>assert.equal(evaluate({...policy,forged:true},evidence(1)).status,'HOLD'));
test('invalid calendar date fails closed',()=>assert.equal(evaluate(policy,{...evidence(1),assessedAt:'2026-02-30T10:00:00Z'}).status,'HOLD'));
test('future observation cannot fill required role',()=>{const e=evidence(1);e.observations[2].checkedAt='2026-12-26T10:00:00Z';assert.equal(evaluate(policy,e).status,'HOLD')});
test('duplicate equal observations are harmless',()=>{const e=evidence(1);e.observations.push({...e.observations[0]});assert.equal(evaluate(policy,e).status,'READY')});
test('order does not change conflict result',()=>{const e=evidence(5);const first=evaluate(policy,e);e.observations.reverse();assert.deepEqual(evaluate(policy,e),first)});
test('missing or duplicate machine record rejected',()=>{assert.throws(()=>extractRecord('nothing','RG_EVIDENCE'));assert.throws(()=>extractRecord('RG_EVIDENCE {}\nRG_EVIDENCE {}','RG_EVIDENCE'))});
test('unknown observation fields fail closed',()=>{const e=evidence(1);e.observations[1].extra=true;assert.equal(evaluate(policy,e).status,'HOLD')});
