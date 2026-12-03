import {createHmac,timingSafeEqual} from 'node:crypto';
import {demoUsers,operate,snapshot,Problem} from './market.mjs';
import {demo,settings,transact} from './store.mjs';

const system={id:'system',role:'system'};
const publicActions=new Set(['create','approve','join','close','supplierConfirm','deliver','pickup','shortage']);
function check(test,message,status){if(!test)throw new Problem(message,status);}
function safeEqual(left,right){
  return typeof left==='string'&&typeof right==='string'&&Buffer.byteLength(left)===Buffer.byteLength(right)&&timingSafeEqual(Buffer.from(left),Buffer.from(right));
}
async function body(req){
  const chunks=[];
  let length=0;
  for await(const chunk of req){
    const bytes=Buffer.from(chunk);
    length+=bytes.length;
    check(length<=65536,'Request is too large',413);
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}
function parse(raw){
  try{const data=JSON.parse(raw);if(data&&typeof data==='object'&&!Array.isArray(data))return data;}
  catch{}
  throw new Problem('Invalid JSON request');
}
export function hasVerifiedGmail(user,authorization){
  const email=typeof user?.email==='string'?user.email.trim().toLowerCase():'';
  if(!user?.id||!user.email_confirmed_at||!/^[-a-z0-9._+]+@gmail\.com$/.test(email))return false;
  // Supabase has already verified this exact bearer token via the User API.
  try{
    const claims=JSON.parse(Buffer.from(authorization.split('.')[1],'base64url').toString('utf8'));
    if(claims.sub!==user.id||!Array.isArray(claims.amr)||!Array.isArray(user.identities))return false;
    const methods=new Set(claims.amr.map(entry=>entry.method));
    return user.identities.some(identity=>{
      if(identity.identity_data?.email?.toLowerCase()!==email)return false;
      if(identity.provider==='google')return methods.has('oauth')&&identity.identity_data.email_verified===true;
      return identity.provider==='email'&&methods.has('password');
    });
  }catch{return false;}
}
async function identity(req){
  if(demo){
    const actor=demoUsers.find(user=>user.id===(req.headers['x-demo-role']||'resident'));
    check(actor,'Unknown demo role',401);return actor;
  }
  const token=req.headers.authorization;
  check(typeof token==='string'&&token.startsWith('Bearer '),'Sign in to continue',401);
  const {url,publishable}=settings(false);
  const res=await fetch(url+'/auth/v1/user',{headers:{apikey:publishable,Authorization:token},signal:AbortSignal.timeout(8000)});
  check(res.ok,'Sign in again to continue',401);
  const user=await res.json();
  check(hasVerifiedGmail(user,token),'Sign in with a verified @gmail.com account.',403);
  return {id:user.id,email:user.email};
}
function member(state,id){
  const actor=state.members.find(user=>user.id===id);
  check(actor,'Your account needs a society invitation',403);
  return actor;
}
function limit(state,id,action,now){
  const key=id+'-'+action;
  const previous=state.limits[key];
  if(!previous||now-previous.start>60000)state.limits[key]={start:now,count:1};
  else{
    previous.count++;
    check(previous.count<=(action==='pickup'?8:35),'Too many attempts. Try again in a minute.',429);
  }
}
async function gateway(path,method='GET',data){
  const key=process.env.RAZORPAY_KEY_ID;
  const secret=process.env.RAZORPAY_KEY_SECRET;
  check(key?.startsWith('rzp_test_')&&secret,'Razorpay test credentials are required',503);
  const res=await fetch('https://api.razorpay.com/v1'+path,{
    method,headers:{Authorization:'Basic '+Buffer.from(key+':'+secret).toString('base64'),'Content-Type':'application/json'},
    body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(8000)
  });
  check(res.ok,'Payment provider could not complete the request',502);
  return res.json();
}
async function checkout(order){
  if(order.demo||order.status!=='pending')return {id:order.id,status:order.status};
  let gatewayOrder=order.gatewayOrder;
  if(!gatewayOrder){
    const receipt=order.id;
    const existing=await gateway('/orders?receipt='+encodeURIComponent(receipt));
    const remote=existing.items?.find(item=>item.receipt===receipt)||
      await gateway('/orders','POST',{amount:order.total,currency:'INR',receipt});
    check(remote.amount===order.total&&remote.currency==='INR','Gateway order amount mismatch',502);
    gatewayOrder=remote.id;
    await transact(state=>operate(state,system,'bind',{id:order.id,gatewayOrder}));
  }
  return {id:order.id,checkout:{key:process.env.RAZORPAY_KEY_ID,order_id:gatewayOrder,amount:order.total,currency:'INR',name:'Raashan'}};
}
async function settleRefunds(){
  const pending=await transact(state=>state.ledger.filter(item=>item.type==='refund'&&item.status!=='settled').slice(0,20).map(item=>({
    ...item,payment:state.orders.find(order=>order.id===item.order)?.payment
  })));
  let processed=0;
  for(const item of pending){
    if(!item.payment)continue;
    const path='/payments/'+encodeURIComponent(item.payment)+'/refund';
    const result=await gateway(path+'s?count=100');
    let refund=result.items?.find(refund=>refund.receipt===item.id);
    if(!refund){
      const claimed=await transact(state=>{
        const row=state.ledger.find(row=>row.id===item.id);
        if(row.status!=='pending')return false;
        operate(state,system,'refundStatus',{id:item.id,status:'submitting'});
        return true;
      });
      if(!claimed)continue;
      refund=await gateway(path,'POST',{amount:item.amount,receipt:item.id});
    }
    await transact(state=>operate(state,system,'refundStatus',{
      id:item.id,status:refund.status==='processed'?'settled':refund.status==='failed'?'review':'submitted',provider:refund.id
    }));
    processed++;
  }
  return processed;
}
export async function respond(req,res) {
  const send=(status,data)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(data));
  };
  try{
    const action=new URL(req.url,'http://localhost').pathname.split('/').at(-1);
    if(action==='config'&&req.method==='GET'){
      const config=demo?{}:settings(false);
      return send(200,{demo,url:config.url,key:config.publishable});
    }
    if(action==='cron'&&['GET','POST'].includes(req.method)){
      const secret=process.env.CRON_SECRET;
      check(!demo&&secret&&safeEqual(req.headers.authorization,'Bearer '+secret),'Access denied',403);
      await transact(state=>operate(state,system,'tick'));
      return send(200,{processed:await settleRefunds()});
    }
    if(action==='webhook'&&req.method==='POST'){
      const raw=await body(req);
      const secret=process.env.RAZORPAY_WEBHOOK_SECRET;
      check(!demo&&secret&&safeEqual(req.headers['x-razorpay-signature'],createHmac('sha256',secret).update(raw).digest('hex')),'Invalid webhook signature',403);
      const event=parse(raw);
      if(event.event==='payment.captured'){
        const p=event.payload?.payment?.entity;
        check(p?.status==='captured'&&typeof p.id==='string'&&typeof p.order_id==='string','Invalid capture payload',400);
        await transact(state=>operate(state,system,'capture',{payment:p.id,gatewayOrder:p.order_id,amount:p.amount,currency:p.currency}));
      }
      return send(200,{received:true});
    }
    const actor=await identity(req);
    if(action==='session'&&req.method==='GET')return send(200,{email:actor.email});
    if(action==='view'&&req.method==='GET'){
      return send(200,await transact(state=>{
        operate(state,system,'tick');
        return snapshot(state,member(state,actor.id));
      }));
    }
    check(req.method==='POST'&&publicActions.has(action),'Unknown operation',404);
    check((req.headers['content-type']||'').startsWith('application/json'),'JSON required',415);
    const input=parse(await body(req));
    const result=await transact(state=>{
      const user=member(state,actor.id);
      const now=Date.now();
      limit(state,actor.id,action,now);
      try{return operate(state,user,action,input,now,demo);}
      catch(error){
        if(!(error instanceof Problem))throw error;
        return {failure:error.message,status:error.status};
      }
    });
    if(result.failure)throw new Problem(result.failure,result.status);
    return send(200,action==='join'?await checkout(result):result);
  }catch(error){
    if(!(error instanceof Problem))console.error(error.name,error.message);
    return send(error instanceof Problem?error.status:500,{error:error instanceof Problem?error.message:'Something went wrong. Please retry.'});
  }
}
