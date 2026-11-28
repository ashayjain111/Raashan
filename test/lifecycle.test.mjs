import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {test} from 'node:test';
import {initialState,operate,snapshot} from '../lib/market.mjs';

test('HTTP pilot covers duplicate joins, pricing, full refunds, fulfillment, shortage and pickup',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'raashan-'));
  const child=spawn(process.execPath,['server.mjs'],{
    env:{...process.env,RAASHAN_MODE:'demo',PORT:'0',RAASHAN_DATA:join(dir,'state.json')},
    stdio:['ignore','pipe','inherit']
  });
  t.after(async()=>{
    const closed=once(child,'close');
    child.kill();
    await closed;
    await rm(dir,{recursive:true,force:true});
  });
  const [line]=await once(child.stdout,'data');
  const base=String(line).trim().split(' ').at(-1);
  async function call(role,action,body,status=200){
    const response=await fetch(base+'/api/'+action,{
      headers:{'x-demo-role':role,'content-type':'application/json'},method:body?'POST':'GET',body:body?JSON.stringify(body):undefined
    });
    const data=await response.json();
    assert.equal(response.status,status,JSON.stringify(data));
    return data;
  }
  assert.equal((await fetch(base)).status,200);
  assert.equal((await fetch(base+'/manifest.webmanifest')).status,200);
  const artwork=await fetch(base+'/pantry.jpg');
  assert.equal(artwork.headers.get('content-type'),'image/jpeg');
  assert.ok((await artwork.arrayBuffer()).byteLength>0);
  const created=await call('coordinator','create',{
    product:'p20',cutoff:Date.now()+3600000,tiers:[[2,15500],[5,14000]]
  });
  assert.ok((await call('resident','view')).deals.some(deal=>deal.id===created.id));
  const deal='weekly-p1',input={deal,quantity:2,request:randomUUID()};
  await call('supplier','join',input,403);
  const attempts=await Promise.all(Array.from({length:5},()=>call('resident','join',input)));
  assert.equal(new Set(attempts.map(o=>o.id)).size,1);
  await Promise.all([call('resident','join',{deal,quantity:3,request:randomUUID()}),call('resident','join',{deal:'weekly-p2',quantity:1,request:randomUUID()})]);
  await call('resident','close',{deal,preview:true},403);
  await call('coordinator','close',{deal,preview:true});
  await call('coordinator','close',{deal:'weekly-p2',preview:true});
  await call('resident','join',{deal,quantity:1,request:randomUUID()},409);
  let result=await call('resident','view');
  assert.equal(result.deals.find(d=>d.id===deal).units,5);
  const first=result.orders.find(o=>o.id===attempts[0].id);
  assert.equal(first.status,'confirmed');
  assert.equal(first.refund,3486);
  const cancelled=result.orders.find(o=>o.deal==='weekly-p2');
  assert.equal(cancelled.refund,cancelled.total);
  assert.equal(cancelled.status,'cancelled');
  assert.ok(first.code);
  assert.equal((await call('coordinator','view')).orders.find(o=>o.id===first.id).code,undefined);
  await call('supplier','deliver',{deal},409);
  await call('supplier','supplierConfirm',{deal});
  await call('supplier','deliver',{deal});
  await call('coordinator','shortage',{deal,order:first.id,missing:1,reason:'Damaged pack'});
  await call('coordinator','shortage',{deal,order:first.id,missing:1,reason:'Damaged pack'});
  const wrong=first.code==='000000'?'000001':'000000';
  await call('coordinator','pickup',{deal,order:first.id,code:wrong},403);
  await call('coordinator','pickup',{deal,order:first.id,code:first.code});
  await call('coordinator','pickup',{deal,order:first.id,code:first.code},409);
  result=await call('resident','view');
  assert.equal(result.orders.find(o=>o.id===first.id).status,'collected');
  assert.equal(result.ledger.filter(l=>l.order===first.id&&l.type==='refund').length,2);
  assert.equal((await call('admin','view')).audit.length,7);
});

test('captures are replay-safe and late captures generate a full refund',()=>{
  const now=Date.now(),state=initialState(true,now);
  const actor=state.members[0],system={role:'system',id:'system'};
  const deal=state.deals[0];
  const order=operate(state,actor,'join',{deal:deal.id,quantity:2,request:randomUUID()},now,false);
  operate(state,system,'bind',{id:order.id,gatewayOrder:'order_test'},now);
  const capture={gatewayOrder:'order_test',payment:'pay_test',amount:order.total,currency:'INR'};
  assert.throws(()=>operate(state,system,'capture',{...capture,amount:1},now),/mismatch/);
  operate(state,system,'capture',capture,deal.cutoff);
  operate(state,system,'capture',capture,deal.cutoff);
  assert.equal(deal.units,0);
  assert.equal(order.refund,order.total);
  assert.equal(state.ledger.length,2);
});

test('role and ownership checks hide other societies and other residents’ orders',()=>{
  const now=Date.now(),state=initialState(true,now);
  const actor=state.members[0],deal=state.deals[0];
  operate(state,actor,'join',{deal:deal.id,quantity:2,request:randomUUID()},now,true);
  assert.equal(snapshot(state,{...actor,id:'other'}).orders.length,0);
  assert.equal(snapshot(state,{...actor,society:'other'}).deals.length,0);
  assert.equal(snapshot(state,{role:'supplier',id:'other',supplier:'other',society:actor.society}).deals.length,0);
  assert.throws(()=>operate(state,{...actor,role:'coordinator',society:'other'},'close',{deal:deal.id,preview:true},now,true),/not found/);
});
