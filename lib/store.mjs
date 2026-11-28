import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {dirname} from 'node:path';
import {initialState,Problem} from './market.mjs';

export const demo=process.env.RAASHAN_MODE==='demo'||(!process.env.RAASHAN_MODE&&!process.env.VERCEL);
const path=process.env.RAASHAN_DATA||'.data/market.json';
let queue=Promise.resolve();
function local(change){
  const task=queue.then(async()=>{
    let data;
    try{data=JSON.parse(await readFile(path,'utf8'));}
    catch(error){if(error.code!=='ENOENT')throw error;data=initialState(true);}
    const result=change(data);
    await mkdir(dirname(path),{recursive:true});
    await writeFile(path+'.tmp',JSON.stringify(data),{mode:0o600});
    await rename(path+'.tmp',path);
    return result;
  });
  queue=task.catch(()=>{});
  return task;
}
export function settings(requireSecret=true) {
  const url=process.env.SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY;
  if(!url||(requireSecret&&!key)||!process.env.SUPABASE_PUBLISHABLE_KEY)throw new Problem('Cloud configuration is incomplete',503);
  return {url,key,publishable:process.env.SUPABASE_PUBLISHABLE_KEY};
}
async function cloud(change){
  const {url,key}=settings();
  const endpoint=url+'/rest/v1/raashan_market';
  const headers={apikey:key,'Content-Type':'application/json',Prefer:'return=representation'};
  if(key.startsWith('ey'))headers.Authorization='Bearer '+key;
  for(let attempt=0;attempt<12;attempt++){
    const res=await fetch(endpoint+'?id=eq.1&select=version,data',{headers,cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw new Problem('Market storage unavailable',503);
    const [row]=await res.json();
    if(!row)throw new Problem('Market migration has not been applied',503);
    const state=row.data??initialState();
    const before=JSON.stringify(state);
    const result=change(state);
    if(JSON.stringify(state)===before)return result;
    const save=await fetch(endpoint+'?id=eq.1&version=eq.'+row.version,{
      method:'PATCH',headers,body:JSON.stringify({version:row.version+1,data:state}),signal:AbortSignal.timeout(8000)
    });
    if(!save.ok)throw new Problem('Market storage unavailable',503);
    if((await save.json()).length)return result;
    await new Promise(resolve=>setTimeout(resolve,15+Math.random()*45));
  }
  throw new Problem('Market is busy. Please retry.',409);
}
export const transact=change=>demo?local(change):cloud(change);
