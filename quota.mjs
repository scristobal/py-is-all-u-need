import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const minute=60_000;
export const workers=3;

export function bearer(){
  return execFileSync('pi',['auth','print-bearer-token','--provider','openai-codex','--min-expiry','5m'],
    {encoding:'utf8',timeout:30_000}).trim();
}

// Only these numeric fields leave the usage reader. Never persist the account response.
export function allowance(body,now=Date.now()){
  const limit=body.rate_limit;
  const windows=[limit?.primary_window,limit?.secondary_window].filter(Boolean).map(w=>({
    seconds:Number.isFinite(w.limit_window_seconds)?w.limit_window_seconds:null,
    remaining:Number.isFinite(w.used_percent)?Math.max(0,Math.min(100,100-w.used_percent)):null,
    resetAt:Number.isFinite(w.reset_at)?w.reset_at*1000:
      Number.isFinite(w.reset_after_seconds)?now+w.reset_after_seconds*1000:null
  }));
  const blocked=limit?.allowed===false || limit?.limit_reached===true || body.spend_control?.reached===true ||
    (limit?.allowed!==true && windows.some(w=>w.remaining===0));
  // A non-exhausted weekly window is not the reset time of an unrelated limit.
  const resetAt=Math.max(0,...windows.filter(w=>w.remaining===0).map(w=>w.resetAt??0));
  return {checkedAt:now,windows,blocked,resetAt};
}

export async function readUsage(token){
  try {
    const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
    const account=claims['https://api.openai.com/auth']?.chatgpt_account_id;
    if(!account) return null;
    const response=await fetch('https://chatgpt.com/backend-api/wham/usage',{
      headers:{authorization:`Bearer ${token}`,'chatgpt-account-id':account},
      redirect:'error',signal:AbortSignal.timeout(10_000)
    });
    return response.ok?allowance(await response.json()):null;
  } catch {return null;}
}

// Positive delays are lower bounds. Null means this is not a quota error.
export function retryDelay(message,response,now=Date.now()){
  if(response?.status!==429 && !/usage_limit_reached|chatgpt usage limit|rate.limit.exceeded|too many requests|\b429\b/i.test(message)) return null;
  const h=response?.headers??{};
  const retry=h['retry-after'];
  const mins=message.match(/try again in ~?([\d.]+) min/i);
  return Math.max(0, Number(h['retry-after-ms'])||0,
    Number.isFinite(Number(retry))?Number(retry)*1000:(Date.parse(retry)-now)||0,
    mins?Math.ceil(Number(mins[1])+0.5)*minute:0);
}

// A single gate covers every worker, including requests within an active trial.
// A rejected exchange is retried in place, never replaying earlier tool effects.
export class QuotaGate {
  constructor({publish,token=bearer,usage=readUsage,now=Date.now,sleep=delay}){
    Object.assign(this,{publish,token,usage,now,sleep});
    this.nextCheck=0;
    this.backoff=15*minute;
    this.controller=new AbortController();
  }
  status(state,retryAt=null){
    this.publish({state,retryAt,workers,usage:this.snapshot??null,updatedAt:this.now()});
  }
  stop(){this.controller.abort();}
  async refresh(){
    this.apiKey=this.token();
    this.snapshot=await this.usage(this.apiKey);
    this.nextCheck=this.now()+2*minute;
  }
  async check(retry=null){
    await this.refresh();
    while(retry!==null || this.snapshot?.blocked){
      const now=this.now();
      const reset=this.snapshot?.resetAt??0;
      const wait=Math.max(retry??0,reset-now);
      const retryAt=now+(wait>0?wait+5000:this.backoff);
      if(wait<=0) this.backoff=Math.min(this.backoff*2,60*minute);
      this.status('paused',retryAt);
      while(this.now()<retryAt){
        await this.sleep(Math.min(retryAt-this.now(),24*60*minute),undefined,{signal:this.controller.signal});
      }
      await this.refresh(); // Also rotates OAuth credentials after a long pause.
      retry=null;
      this.probe=true;
    }
    this.status(this.probe?'checking':'running');
  }
  hold(promise){
    this.barrier=promise.finally(()=>{this.barrier=null;});
    return this.barrier;
  }
  async request(send){
    let waiting=0;
    while(true){
      const start=this.now();
      this.controller.signal.throwIfAborted();
      if(this.barrier || this.now()>=this.nextCheck){
        await (this.barrier??this.hold(this.check()));
        waiting+=this.now()-start;
        continue;
      }
      // Only one worker probes after a pause. Others wait for a successful response.
      const probing=this.probe;
      let response;
      const attempt=async()=>{
        let result;
        try {
          result=await send(this.apiKey,r=>{response=r;});
          if(['error','aborted'].includes(result.stopReason)) throw Error(result.errorMessage||result.stopReason);
        } catch(error){
          const retry=retryDelay(error.message,response,this.now());
          if(retry===null) throw error;
          if(probing) await this.check(retry);
          else await (this.barrier??this.hold(this.check(retry)));
          return null;
        }
        if(probing){this.probe=false;this.backoff=15*minute;this.status('running');}
        return result;
      };
      const result=await (probing?this.hold(attempt()):attempt());
      if(result) return {result,waiting};
      waiting+=this.now()-start;
    }
  }
}
