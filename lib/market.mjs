import {randomInt, randomUUID} from 'node:crypto';

export const roles = ['resident','coordinator','supplier','admin'];
export const demoUsers = roles.map(role => ({id:role,role,society:'gulmohar',supplier:'grainhouse'}));
const catalog = [
 ['Whole Wheat Atta','5 kg','Flour',295,249],['Aged Basmati Rice','5 kg','Rice',620,539],
 ['Toor Dal','1 kg','Pulses',189,159],['Cold-Pressed Mustard Oil','1 L','Oil',245,205],
 ['White Sugar','1 kg','Pantry',55,48],['Chana Dal','1 kg','Pulses',120,99],
 ['Moong Dal','1 kg','Pulses',170,145],['Masoor Dal','1 kg','Pulses',140,115],
 ['Sona Masoori Rice','5 kg','Rice',390,340],['Brown Rice','1 kg','Rice',120,99],
 ['Besan','1 kg','Flour',135,110],['Ragi Flour','1 kg','Flour',95,80],
 ['Maida','1 kg','Flour',65,55],['Sooji','1 kg','Flour',70,60],
 ['Sunflower Oil','1 L','Oil',155,135],['Groundnut Oil','1 L','Oil',240,205],
 ['Jaggery','1 kg','Pantry',95,82],['Iodised Salt','1 kg','Pantry',30,25],
 ['Kabuli Chana','1 kg','Pulses',170,145],['Rajma','1 kg','Pulses',185,155],
];

export function initialState(demo=false, now=Date.now()) {
  const products=catalog.map(([name,pack,category,retail,price],i)=>({
    id:'p'+(i+1),name,pack,category,retail:retail*100,price:price*100,
    reference:'Illustrative pilot price'
  }));
  const deals=demo?products.slice(0,6).map((p,i)=>({
    id:'weekly-'+p.id,product:p.id,society:'gulmohar',supplier:'grainhouse',
    tiers:[[2,p.price],[5,Math.round(p.price*.93)],[10,Math.round(p.price*.86)]],
    cutoff:now+86400000*(2+i%3),units:0,status:'open',price:null
  })):[];
  return {products,deals,orders:[],ledger:[],audit:[],limits:{},members:demo?demoUsers:[],
    societies:[{id:'gulmohar',name:'Gulmohar Heights',approved:demo}],
    suppliers:[{id:'grainhouse',name:'Grainhouse Wholesale',approved:demo}]};
}
export class Problem extends Error {
  constructor(message,status=400){super(message);this.status=status;}
}
const requireThat=(condition,message,status)=>{if(!condition)throw new Problem(message,status);};
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const staff=(actor,deal)=>actor.role==='admin' ||
  (actor.role==='coordinator'&&actor.society===deal.society);
const supplier=(actor,deal)=>actor.role==='supplier'&&actor.supplier===deal.supplier;
function log(state,actor,action,target,now) {
  state.audit.push({actor:actor.id,action,target,at:now});
}
function entry(state,order,type,amount,now,reason='') {
  if(!amount)return;
  state.ledger.push({id:randomUUID(),order:order.id,type,amount,reason,at:now,
    status:type==='payment'||order.demo?'settled':'pending'});
}
function refund(state,order,amount,now,reason) {
  requireThat(amount>=0&&order.refund+amount<=order.total,'Invalid refund amount');
  order.refund+=amount;
  entry(state,order,'refund',amount,now,reason);
}
function close(state,deal,now) {
  if(deal.status!=='open'||now<deal.cutoff)return;
  const reached=deal.tiers.filter(([minimum])=>minimum<=deal.units).at(-1);
  deal.price=reached?.[1]??null;
  deal.status=reached?'locked':'cancelled';
  for(const order of state.orders.filter(o=>o.deal===deal.id&&o.status==='paid')) {
    refund(state,order,order.total-(deal.price??0)*order.quantity,now,reached?'Tier difference':'Minimum missed');
    order.status=reached?'confirmed':'cancelled';
    if(reached)order.code=String(randomInt(0,1000000)).padStart(6,'0');
  }
  log(state,{id:'system'},'close',deal.id,now);
}

export function snapshot(state,actor) {
  const deals=state.deals.filter(d=>actor.role==='admin'||(actor.role==='supplier'?supplier(actor,d):d.society===actor.society));
  const dealIds=new Set(deals.map(d=>d.id));
  const orders=state.orders.filter(o=>dealIds.has(o.deal)&&(o.user===actor.id||actor.role==='admin'||actor.role==='coordinator'))
    .map(({code,user,gatewayOrder,payment,request,...order})=>({...order,...(user===actor.id?{code,request}:{}), ...(actor.role==='admin'?{payment}: {})}));
  const orderIds=new Set(orders.map(o=>o.id));
  return {role:actor.role,products:state.products,deals,orders,
    society:state.societies.find(s=>s.id===actor.society)?.name,
    supplier:state.suppliers.find(s=>s.id===actor.supplier)?.name,
    societies:actor.role==='admin'?state.societies:[],suppliers:actor.role==='admin'?state.suppliers:[],
    ledger:state.ledger.filter(l=>orderIds.has(l.order)),
    audit:actor.role==='admin'?state.audit.slice(-50).reverse():[]};
}

export function operate(state,actor,action,input={},now=Date.now(),demo=false) {
  if(action==='tick'){
    requireThat(actor.role==='system','Access denied',403);
    state.deals.forEach(deal=>close(state,deal,now));
    return {};
  }
  if(action==='capture'){
    requireThat(actor.role==='system','Access denied',403);
    const duplicate=state.orders.find(o=>o.payment===input.payment);
    if(duplicate)return {id:duplicate.id};
    const order=state.orders.find(o=>o.gatewayOrder===input.gatewayOrder);
    requireThat(order&&order.total===input.amount&&input.currency==='INR','Unknown payment or amount mismatch',409);
    requireThat(order.status==='pending','Order already paid',409);
    const deal=state.deals.find(d=>d.id===order.deal);
    order.payment=input.payment;
    entry(state,order,'payment',order.total,now);
    if(deal.status!=='open'||now>=deal.cutoff){
      order.status='cancelled';
      refund(state,order,order.total,now,'Payment arrived after cutoff');
    }else{
      order.status='paid';
      deal.units+=order.quantity;
    }
    return {id:order.id};
  }
  if(action==='bind'){
    requireThat(actor.role==='system','Access denied',403);
    const order=state.orders.find(o=>o.id===input.id&&o.status==='pending');
    requireThat(order,'Pending order unavailable',409);
    requireThat(!order.gatewayOrder||order.gatewayOrder===input.gatewayOrder,'Gateway order already exists',409);
    order.gatewayOrder=input.gatewayOrder;
    return {id:order.id};
  }
  if(action==='refundStatus'){
    requireThat(actor.role==='system','Access denied',403);
    const item=state.ledger.find(l=>l.id===input.id&&l.type==='refund');
    requireThat(item,'Refund not found',404);
    if(item.status==='settled')return {};
    item.status=input.status;
    item.provider=input.provider;
    return {};
  }
  if(action==='create'){
    requireThat(actor.role==='coordinator','Coordinator access required',403);
    requireThat(state.societies.some(s=>s.id===actor.society&&s.approved)&&state.suppliers.some(s=>s.id===actor.supplier&&s.approved),'Society and supplier require approval',403);
    requireThat(state.products.some(p=>p.id===input.product),'Select a product');
    requireThat(integer(input.cutoff,now+60000,now+31*86400000),'Choose a cutoff from one minute to 31 days away');
    requireThat(Array.isArray(input.tiers)&&input.tiers.length>=1&&input.tiers.length<=6&&input.tiers.every((t,i,a)=>
      Array.isArray(t)&&t.length===2&&integer(t[0],1,100000)&&integer(t[1],1,10000000)&&(!i||(t[0]>a[i-1][0]&&t[1]<a[i-1][1]))),
      'Tier quantities must increase and prices must decrease');
    const deal={id:randomUUID(),product:input.product,society:actor.society,supplier:actor.supplier,tiers:input.tiers,cutoff:input.cutoff,units:0,status:'open',price:null};
    state.deals.unshift(deal);
    log(state,actor,action,deal.id,now);
    return {id:deal.id};
  }
  if(action==='approve'){
    requireThat(actor.role==='admin','Admin access required',403);
    const group=(input.kind==='society'?state.societies:input.kind==='supplier'?state.suppliers:[]).find(g=>g.id===input.id);
    requireThat(group,'Unknown society or supplier',404);
    group.approved=true;
    log(state,actor,action,group.id,now);
    return {};
  }
  const deal=state.deals.find(d=>d.id===input.deal);
  requireThat(deal&&(deal.society===actor.society||supplier(actor,deal)||actor.role==='admin'),'Deal not found',404);
  if(action==='join'){
    requireThat(actor.role==='resident'&&actor.society===deal.society,'Resident access required',403);
    requireThat(integer(input.quantity,1,50)&&typeof input.request==='string'&&/^[a-f0-9-]{36}$/i.test(input.request),'Invalid quantity or request ID');
    const previous=state.orders.find(o=>o.user===actor.id&&o.request===input.request);
    if(previous){
      requireThat(previous.deal===deal.id&&previous.quantity===input.quantity,'Request already used',409);
      return previous;
    }
    requireThat(deal.status==='open'&&now<deal.cutoff,'Deal is closed',409);
    const order={id:randomUUID(),request:input.request,user:actor.id,deal:deal.id,quantity:input.quantity,
      total:input.quantity*deal.tiers[0][1],refund:0,shortage:0,status:demo?'paid':'pending',demo};
    state.orders.push(order);
    if(demo){
      deal.units+=order.quantity;
      entry(state,order,'payment',order.total,now);
    }
    return order;
  }
  if(action==='close'){
    requireThat(staff(actor,deal),'Access denied',403);
    if(demo&&input.preview===true&&deal.status==='open')deal.cutoff=now;
    requireThat(now>=deal.cutoff,'The cutoff has not passed',409);
    close(state,deal,now);
    return {};
  }
  if(action==='supplierConfirm'||action==='deliver'){
    requireThat(supplier(actor,deal),'Assigned supplier access required',403);
    const [from,to]=action==='supplierConfirm'?['locked','supplier_confirmed']:['supplier_confirmed','delivered'];
    requireThat(deal.status===from||deal.status===to,'Deal cannot move to that stage',409);
    if(deal.status===from){deal.status=to;log(state,actor,action,deal.id,now);}
    return {};
  }
  requireThat(staff(actor,deal),'Coordinator access required',403);
  const order=state.orders.find(o=>o.id===input.order&&o.deal===deal.id);
  requireThat(order,'Order not found',404);
  if(action==='pickup'){
    requireThat(deal.status==='delivered'&&order.status==='confirmed','Order is not available for pickup',409);
    requireThat(typeof input.code==='string'&&/^\d{6}$/.test(input.code)&&input.code===order.code,'Pickup code is incorrect',403);
    order.status='collected';
    delete order.code;
    log(state,actor,action,order.id,now);
    return {};
  }
  if(action==='shortage'){
    requireThat(['supplier_confirmed','delivered'].includes(deal.status)&&['confirmed','collected'].includes(order.status),'Order is not ready for adjustment',409);
    requireThat(integer(input.missing,1,order.quantity)&&typeof input.reason==='string'&&input.reason.trim().length>=3&&input.reason.length<=120,'Enter the affected pack count and reason');
    if(input.missing===order.shortage)return {};
    requireThat(input.missing>order.shortage,'Affected count must increase',409);
    refund(state,order,(input.missing-order.shortage)*deal.price,now,input.reason.trim());
    order.shortage=input.missing;
    log(state,actor,action,order.id,now);
    return {};
  }
  throw new Problem('Unknown action',404);
}
