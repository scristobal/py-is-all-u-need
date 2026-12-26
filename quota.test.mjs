import test from 'node:test';
import assert from 'node:assert/strict';
import {allowance,QuotaGate,retryDelay,workers} from './quota.mjs';

const ok={stopReason:'stop'};
const rejected={stopReason:'error',errorMessage:'You have hit your ChatGPT usage limit.'};
function fixture(usage=async()=>null){
  const events=[], sleeps=[];
  let time=1_000_000,tokens=0;
  const gate=new QuotaGate({publish:event=>events.push(event),token:()=>String(++tokens),usage,
    now:()=>time,sleep:async ms=>{sleeps.push(ms);time+=ms;}});
  return {gate,events,sleeps};
}

test('account details and non-exhausted weekly reset are not used to schedule retries',()=>{
  const info=allowance({email:'private',account_id:'secret',rate_limit:{allowed:true,
    primary_window:{used_percent:15,limit_window_seconds:604800,reset_at:5000}}},1000);
  assert.deepEqual(info,{checkedAt:1000,blocked:false,resetAt:0,
    windows:[{remaining:85,seconds:604800,resetAt:5000000}]});
  assert.equal(retryDelay('You have hit your ChatGPT usage limit. Try again in ~5 min.'),360000);
  assert.equal(retryDelay('busy',{status:429,headers:{'retry-after':'90'}}),90000);
  assert.equal(retryDelay('invalid credentials'),null);
});

test('known reset waits before sending, then reads usage and refreshes the token',async()=>{
  const {gate,sleeps}=fixture(async key=>key==='1'?allowance({rate_limit:{limit_reached:true,
    primary_window:{used_percent:12,reset_at:9000},secondary_window:{used_percent:100,reset_at:1120}}}):null);
  const {result,waiting}=await gate.request(async key=>{assert.equal(key,'2');return ok;});
  assert.equal(result,ok);
  assert.deepEqual(sleeps,[125000]);
  assert.equal(waiting,125000);
});

test('three workers share one pause; only one probes, and repeated denials back off',async()=>{
  const {gate,sleeps,events}=fixture();
  assert.equal(workers,3);
  let sends=0;
  const jobs=Array.from({length:workers},()=>gate.request(async()=>{
    const n=++sends;
    await new Promise(resolve=>setImmediate(resolve));
    if(n===4 || n===5) assert.equal(sends,n,'no concurrent probe');
    return n<=4?rejected:ok;
  }));
  const results=await Promise.all(jobs);
  assert.ok(results.every(r=>r.result===ok));
  assert.equal(sends,7);
  assert.deepEqual(sleeps,[900000,1800000]);
  assert.equal(events.at(-1).state,'running');
});

test('retry-after applies to the rejected request, not the entire exchange',async()=>{
  const {gate,sleeps}=fixture();
  let calls=0;
  await gate.request(async()=>{calls++;return ok;});
  const {result}=await gate.request(async (key,onResponse)=>{
    if(++calls===2){onResponse({status:429,headers:{'retry-after-ms':'45000'}});return rejected;}
    return ok;
  });
  assert.equal(result,ok);
  assert.equal(calls,3);
  assert.deepEqual(sleeps,[50000]);
});

test('non-quota errors stop without retry',async()=>{
  const {gate,sleeps}=fixture();
  await assert.rejects(gate.request(async()=>({stopReason:'error',errorMessage:'invalid model'})),/invalid model/);
  assert.deepEqual(sleeps,[]);
});
