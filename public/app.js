const main=document.querySelector('#main');
const account=document.querySelector('#account');
const dialog=document.querySelector('#dialog');
const content=document.querySelector('#dialog-content');
const notice=document.querySelector('#notice');
const roleNames={resident:'Resident',coordinator:'Coordinator',supplier:'Wholesaler',admin:'Platform admin'};
const money=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:value%100?2:0}).format(value/100);
const date=value=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(value)+' IST';
const label=value=>value.replaceAll('_',' ');
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let config,market,renderedMarket,session,noticeTimer,refreshing=false,refreshVersion=0,authRefresh;
let role=sessionStorage.getItem('raashan-role')||'resident',tab='deals',category='All';
let selected=new URLSearchParams(location.search).get('deal');
let checkoutScript, search='', pantryIntroduced=false;
const product=id=>market.products.find(p=>p.id===id);
const getDeal=id=>market.deals.find(d=>d.id===id);

function message(text){
  notice.textContent=text;
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>notice.textContent='',5200);
}
function saveSession(value){
  session=value;
  if(value)sessionStorage.setItem('raashan-session',JSON.stringify(value));
  else sessionStorage.removeItem('raashan-session');
}
async function auth(grant,payload){
  const response=await fetch(config.url+'/auth/v1/token?grant_type='+grant,{
    method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},body:JSON.stringify(payload)
  });
  const data=await response.json();
  if(!response.ok)throw new Error(grant==='password'?'Check your username, password, and Gmail verification.':'Sign-in could not finish. Please try again.');
  return {access_token:data.access_token,refresh_token:data.refresh_token,
    expires_at:data.expires_at??Math.floor(Date.now()/1000)+data.expires_in};
}
const verifierKey='raashan-google-verifier';
const hex=bytes=>Array.from(bytes,value=>value.toString(16).padStart(2,'0')).join('');
async function beginVerification(kind){
  const verifier=hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  sessionStorage.setItem(verifierKey,JSON.stringify({verifier,deal:selected,kind}));
  const callback=new URL('/',location.origin);
  callback.searchParams.set('auth','google');
  return {callback,challenge};
}
async function startGoogle(){
  const {callback,challenge}=await beginVerification('google');
  const target=new URL(config.url+'/auth/v1/authorize');
  target.search=new URLSearchParams({provider:'google',redirect_to:callback.href,
    code_challenge:challenge,code_challenge_method:'s256',prompt:'select_account'});
  location.assign(target);
}
async function registerWithPassword(fields){
  const email=fields.email.trim().toLowerCase();
  if(!/^[-a-z0-9._+]+@gmail\.com$/.test(email))throw new Error('Enter a valid @gmail.com address.');
  const {callback,challenge}=await beginVerification('email');
  const target=new URL(config.url+'/auth/v1/signup');
  target.searchParams.set('redirect_to',callback.href);
  const response=await fetch(target,{
    method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},
    body:JSON.stringify({email,password:fields.password,code_challenge:challenge,code_challenge_method:'s256'})
  });
  if(!response.ok){
    sessionStorage.removeItem(verifierKey);
    const details=await response.json().catch(()=>({}));
    if(details.code!=='user_already_exists')throw new Error('Could not send a confirmation email. Check your details and try again later.');
  }
}
async function finishVerification(){
  const callback=new URL(location.href);
  if(callback.searchParams.get('auth')!=='google')return;
  const code=callback.searchParams.get('code');
  const saved=sessionStorage.getItem(verifierKey);
  sessionStorage.removeItem(verifierKey);
  let pending;
  try{pending=JSON.parse(saved);}catch{}
  for(const field of ['auth','code','error','error_code','error_description'])callback.searchParams.delete(field);
  if(typeof pending?.deal==='string'){
    selected=pending.deal;
    callback.searchParams.set('deal',selected);
  }
  history.replaceState(null,'',callback.pathname+callback.search);
  saveSession(null);
  if(!code||!pending?.verifier)throw new Error('Sign-in could not finish in this browser. If you confirmed your Gmail, sign in with your username and password.');
  const candidate=await auth('pkce',{auth_code:code,code_verifier:pending.verifier});
  if(pending.kind==='email'){
    message('Gmail confirmed. You can now sign in with your username and password.');
    return;
  }
  await acceptSession(candidate);
}
async function acceptSession(candidate){
  const response=await fetch('/api/session',{headers:{Authorization:'Bearer '+candidate.access_token},cache:'no-store'});
  const verified=await response.json();
  if(!response.ok)throw new Error(verified.error||'Could not verify your Gmail account.');
  saveSession(candidate);
}
async function api(action,input){
  const headers={'Content-Type':'application/json'};
  if(config.demo)headers['X-Demo-Role']=role;
  else if(session){
    if(session.expires_at*1000<Date.now()+30000){
      try{
        authRefresh??=auth('refresh_token',{refresh_token:session.refresh_token}).then(saveSession).finally(()=>authRefresh=null);
        await authRefresh;
      }
      catch(error){saveSession(null);throw error;}
    }
    headers.Authorization='Bearer '+session.access_token;
  }
  const response=await fetch('/api/'+action,{method:input?'POST':'GET',headers,body:input?JSON.stringify(input):undefined,cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'Could not complete the request.');
  return data;
}
function renderAccount(){
  account.className='account';
  const markup=config.demo
    ? '<span>Demo role</span><select id="role" aria-label="Demo role">'+Object.entries(roleNames).map(([id,name])=>'<option value="'+id+'" '+(id===role?'selected':'')+'>'+name+'</option>').join('')+'</select>'
    : session?'<button class="secondary" data-action="logout">Sign out</button>':'';
  if(account.dataset.markup!==markup){
    account.innerHTML=markup;
    account.dataset.markup=markup;
  }
}
function render(){
  renderAccount();
  document.querySelectorAll('nav [data-tab]').forEach(button=>{
    button.classList.toggle('selected',button.dataset.tab===tab);
    button.setAttribute('aria-pressed',String(button.dataset.tab===tab));
    button.textContent=button.dataset.tab==='deals'?'Deals':(!market||market.role==='resident')?'My orders':'Dashboard';
  });
  if(!config.demo&&!session){
    main.innerHTML=hero('Society group buying','#sign-in-section','Sign in to browse deals')+
      '<section id="sign-in-section" class="panel section"><h2>Sign in or create an account</h2><p class="muted">Use a verified @gmail.com address. A society invitation unlocks deals.</p><div class="google-sign-in"><button class="secondary" type="button" data-action="google">Continue with Google</button></div>'+
      '<div class="auth-forms"><form id="password-sign-in" class="stack"><h3>Sign in</h3><label>Username<input name="username" autocomplete="username" required maxlength="64" placeholder="The part before @gmail.com"></label><label>Password<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label><p class="form-error" role="alert" hidden></p><div><button class="primary">Sign in</button></div></form>'+
      '<form id="password-sign-up" class="stack"><h3>Create an account</h3><label>Gmail address<input type="email" name="email" autocomplete="email" placeholder="you@gmail.com" required maxlength="74"></label><p class="small muted">Your username is the part before @gmail.com.</p><label>Password<input name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" required></label><p class="small form-status" role="status"></p><p class="form-error" role="alert" hidden></p><div><button class="primary">Send verification email</button></div></form></div></section>';
    return;
  }
  if(!market)return;
  renderedMarket=market;
  const banner=config.demo?'<p class="notice"><strong>Demo mode</strong><span>Payments and refunds are simulated.</span></p>':'';
  main.innerHTML=banner+(tab==='deals'?dealsPage():ordersPage());
}
function hero(society,href,cta){
  const entrance=pantryIntroduced?'':' pantry-entrance';
  pantryIntroduced=true;
  return '<section class="hero"><div class="hero-copy"><p class="eyebrow"><span></span>'+esc(society)+'</p><h1><span>Better prices.</span><em>Together.</em></h1><p>Pool pantry orders with your neighbours, unlock wholesale prices, and collect everything at one society pickup.</p><a class="primary hero-cta" href="'+href+'">'+cta+' <span aria-hidden="true">↗</span></a></div>'+
    '<div class="hero-art'+entrance+'"><img src="/pantry.jpg" alt="" width="1000" height="667" fetchpriority="high">'+
    '<div class="pantry-stage" aria-hidden="true"><div class="pantry-orbit"></div><div class="pantry-model">'+
    carton('Atta','Flour')+carton('Rice','Rice')+carton('Dal','Pulses')+'</div></div>'+
    '</div></section>'+
    '<div class="buying-steps" aria-label="How group buying works"><div><strong>Join a deal</strong><span>Choose your staples and pack size</span></div><div><strong>Unlock a lower tier</strong><span>Paid packs move the group price down</span></div><div><strong>Pick up together</strong><span>Collect at your housing society</span></div></div>';
}
function carton(name,kind){
  return '<span class="carton carton-'+kind+'"><span class="carton-front"><small>raashan.</small><strong>'+esc(name)+'</strong><i></i></span><span class="carton-back">raashan.</span><span class="carton-side"></span><span class="carton-side carton-left"></span><span class="carton-top"></span><span class="carton-top carton-bottom"></span></span>';
}
function filteredDeals(){
  const query=search.trim().toLowerCase();
  return market.deals.filter(deal=>{
    const item=product(deal.product);
    return (category==='All'||item.category===category)&&(!selected||deal.id===selected)&&
      (item.name+' '+item.category+' '+item.pack).toLowerCase().includes(query);
  });
}
function dealResults(visible){
  return visible.length?'<div class="grid">'+visible.map(dealCard).join('')+'</div>':
    '<p class="empty">'+(selected&&!search?'This deal is unavailable for your society.':'No deals match these filters.')+'</p>';
}
function dealsPage(){
  const visible=filteredDeals();
  const categories=['All',...new Set(market.deals.map(d=>product(d.product).category))];
  return hero(market.society||'Society group buying','#society-deals','Browse society deals')+
    '<section class="section" id="society-deals"><div class="section-title"><div><h2>Society deals</h2><p class="muted">More paid packs unlock lower prices.</p></div>'+
    (selected?'<button class="secondary" data-action="all">Show all deals</button>':'')+'</div>'+
    '<div class="deal-toolbar"><div class="filters" aria-label="Deal categories">'+categories.map(item=>'<button class="pill '+(item===category?'active':'')+'" data-category="'+esc(item)+'" aria-pressed="'+(item===category)+'">'+esc(item)+'</button>').join('')+'</div>'+
    '<label class="deal-search"><span>Search deals</span><input id="deal-search" type="search" value="'+esc(search)+'" placeholder="Search pantry staples"></label></div>'+
    '<p class="result-count small muted" id="result-count" role="status">'+visible.length+' '+(visible.length===1?'deal':'deals')+'</p>'+
    '<div id="deal-results">'+dealResults(visible)+'</div></section>';
}
function dealCard(deal){
  const p=product(deal.product);
  const next=deal.tiers.find(([minimum])=>minimum>deal.units);
  const reached=deal.tiers.filter(([minimum])=>minimum<=deal.units).at(-1);
  const price=deal.price??reached?.[1]??deal.tiers[0][1];
  const best=deal.tiers.at(-1)[1];
  const target=next?.[0]??deal.tiers.at(-1)[0];
  return '<article class="card"><div class="product-visual '+esc(p.category)+'" aria-hidden="true">'+carton(p.name,p.category)+'</div>'+
    '<div><div class="row"><span class="tag">'+p.category+'</span><span class="status" data-status="'+deal.status+'">'+label(deal.status)+'</span></div><h3>'+esc(p.name)+'</h3><p class="muted">'+esc(p.pack)+' pack</p></div>'+
    '<div><span class="price">'+money(price)+'</span><span class="compare">'+(deal.status==='open'&&reached?'current tier / pack':'per pack')+'</span><div class="small muted">'+(deal.status==='open'?'Lowest possible price '+money(best)+' · ':'')+esc(p.reference)+' '+money(p.retail)+'</div>'+ (deal.status==='open'&&next ? '<p class="tier-preview">At '+next[0]+' paid packs, the price per pack becomes <strong>'+money(next[1])+'</strong>.</p>' : '')+'</div>'+
    '<div><div class="row small"><strong>'+deal.units+' packs paid</strong><span>'+(!next?'Best tier reached':Math.max(0,target-deal.units)+' to '+(reached?'next tier':'minimum'))+'</span></div><div class="progress" role="progressbar" aria-label="Packs paid" aria-valuenow="'+Math.min(deal.units,target)+'" aria-valuemin="0" aria-valuemax="'+target+'"><span style="width:'+Math.min(100,deal.units/target*100)+'%"></span></div></div>'+
    '<p class="small muted">Cutoff '+date(deal.cutoff)+'</p>'+
    '<div class="row actions">'+(market.role==='resident'&&deal.status==='open'?'<button class="primary" data-action="open" data-id="'+deal.id+'">Join deal</button>':'')+
    '<button class="secondary" data-action="share" data-id="'+deal.id+'">Share</button></div></article>';
}
function ordersPage(){
  const admin=market.role==='admin';
  const coordinator=market.role==='coordinator';
  const supplier=market.role==='supplier';
  const group=admin?'<h3>Society and supplier approvals</h3>'+[...market.societies.map(g=>({...g,kind:'society'})),...market.suppliers.map(g=>({...g,kind:'supplier'}))].map(g=>'<div class="row panel"><strong>'+esc(g.name)+'</strong>'+(g.approved?'<span class="tag">Approved</span>':'<button class="primary" data-action="approve" data-kind="'+g.kind+'" data-id="'+g.id+'">Approve</button>')+'</div>').join(''):'';
  return '<div class="section-title"><div><h2>'+({'resident':'My orders','coordinator':'Coordinator dashboard','supplier':'Wholesale deliveries','admin':'Platform dashboard'}[market.role])+'</h2><p class="muted">'+esc(supplier?market.supplier:market.society||'Raashan pilot')+'</p></div></div>'+
    group+(coordinator?createForm():'')+
    (market.role==='resident'?(market.orders.map(orderCard).join('')||'<p class="empty">Your orders will appear here after you join a deal.</p>'):
      (market.deals.map(workCard).join('')||'<p class="empty">No deals yet.</p>'))+
    (admin?'<h3>Recent audit activity</h3><div class="panel">'+(market.audit.map(a=>'<div class="row"><span>'+esc(a.action)+' · '+esc(a.target)+'</span><span class="muted small">'+date(a.at)+'</span></div>').join('')||'No activity yet.')+'</div>':'');
}
function createForm(){
  return '<section class="panel"><h3>Open a weekly deal</h3><form id="create" class="stack"><div class="fields"><label>Product<select name="product">'+market.products.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' · '+esc(p.pack)+'</option>').join('')+'</select></label><label>Cutoff (device local time)<input name="cutoff" type="datetime-local" required></label>'+
    [1,2,3].map(i=>'<label>Tier '+i+' packs<input name="q'+i+'" type="number" min="1" max="100000" '+(i===1?'required':'')+'></label><label>Tier '+i+' price (₹)<input name="p'+i+'" type="number" min="0.01" max="100000" step="0.01" '+(i===1?'required':'')+'></label>').join('')+
    '</div><div><button class="primary">Open deal</button></div></form></section>';
}
function orderCard(order){
  const deal=getDeal(order.deal);
  const p=product(deal.product);
  const entries=market.ledger.filter(l=>l.order===order.id&&l.type==='refund');
  return '<article class="panel"><div class="row"><h3>'+esc(p.name)+'</h3><span class="tag">'+label(order.status)+'</span></div>'+
    '<p class="muted">'+order.quantity+' packs · '+(order.status==='pending'?'Due ':'Paid ')+money(order.total)+(deal.price?' · Locked at '+money(deal.price)+' / pack':'')+'</p>'+
    (order.status==='pending'&&market.role==='resident'&&deal.status==='open'?'<button class="secondary" data-action="resume" data-id="'+order.id+'">Resume checkout</button>':'')+
    entries.map(l=>'<p class="small">Refund '+money(l.amount)+' · '+esc(l.reason)+' · '+label(l.status)+'</p>').join('')+
    (deal.status==='delivered'&&order.code?'<p>Show this code at pickup <span class="order-code">'+esc(order.code)+'</span></p>':'')+'</article>';
}
function workCard(deal){
  const p=product(deal.product);
  const orders=market.orders.filter(order=>order.deal===deal.id);
  const isSupplier=market.role==='supplier';
  const button=(action,text)=>'<button class="primary" data-action="'+action+'" data-id="'+deal.id+'">'+text+'</button>';
  return '<section class="panel"><div class="row"><h3>'+esc(p.name)+' · '+esc(p.pack)+'</h3><span class="tag">'+label(deal.status)+'</span></div><p class="muted">'+deal.units+' paid packs · Cutoff '+date(deal.cutoff)+'</p>'+
    (deal.price?'<p>'+deal.units+' packs for bulk fulfillment · '+money(deal.price)+' per pack</p>':'')+
    (isSupplier&&deal.status==='locked'?button('supplierConfirm','Confirm bulk order'):'')+
    (isSupplier&&deal.status==='supplier_confirmed'?button('deliver','Mark delivered'):'')+
    (!isSupplier&&deal.status==='open'&&(config.demo||Date.now()>=deal.cutoff)?button('close',config.demo?'Simulate cutoff':'Close deal'):'')+
    orders.map(order=>'<div class="subform"><strong>Order '+order.id.slice(0,8)+'</strong> · '+order.quantity+' packs · '+label(order.status)+' · '+money(order.total)+' · '+order.shortage+' affected'+
    market.ledger.filter(l=>l.order===order.id&&l.type==='refund').map(l=>'<div class="small muted">Refund '+money(l.amount)+' · '+label(l.status)+'</div>').join('')+
    (deal.status==='delivered'&&order.status==='confirmed'?'<form data-operation="pickup" data-deal="'+deal.id+'" data-order="'+order.id+'" class="fields"><label>Pickup code<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></label><div><button class="secondary">Confirm pickup</button></div></form>':'')+
    (['supplier_confirmed','delivered'].includes(deal.status)&&['confirmed','collected'].includes(order.status)&&order.shortage<order.quantity?'<form data-operation="shortage" data-deal="'+deal.id+'" data-order="'+order.id+'" class="fields"><label>Total affected packs<input name="missing" type="number" min="'+(order.shortage+1)+'" max="'+order.quantity+'" required></label><label>Reason<input name="reason" minlength="3" maxlength="120" required></label><div><button class="secondary">Record adjustment</button></div></form>':'')+
    '</div>').join('')+'</section>';
}
function openDeal(id){
  const deal=getDeal(id),p=product(deal.product);
  content.innerHTML='<h2 id="deal-title">'+esc(p.name)+'</h2><p class="muted">'+esc(p.pack)+' per pack · Cutoff '+date(deal.cutoff)+'</p><ul class="tier-list">'+deal.tiers.map(([q,price])=>'<li><span>'+q+' paid packs</span><strong>'+money(price)+' / pack</strong></li>').join('')+'</ul>'+
    '<p class="small muted">Pay the first tier up front. The difference is refunded if a lower price unlocks. If the minimum is missed, you receive a full refund.</p>'+
    '<form id="join" class="stack" data-id="'+id+'" data-request="'+crypto.randomUUID()+'"><label>Packs<input name="quantity" type="number" min="1" max="50" value="1" required></label><p class="form-error" role="alert" hidden></p><button class="primary">Pay '+money(deal.tiers[0][1])+ (config.demo?' in demo':'')+'</button></form>';
  dialog.showModal();
}
async function openCheckout(options){
  if(!window.Razorpay){
    checkoutScript??=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://checkout.razorpay.com/v1/checkout.js';
      script.onload=resolve;
      script.onerror=()=>{checkoutScript=null;script.remove();reject(new Error('Checkout could not load. Retry from My orders.'));};
      document.head.append(script);
    });
    await checkoutScript;
  }
  new window.Razorpay({...options,handler:()=>{message('Payment received by Razorpay. Waiting for confirmation.');void refresh(true);}}).open();
}
async function finishJoin(result){
  if(dialog.open)dialog.close();
  tab='orders';
  await refresh(true);
  if(result.checkout)await openCheckout(result.checkout);
  else message('Order saved.');
}
async function refresh(force=false){
  if(refreshing&&!force)return;
  const version=++refreshVersion;
  refreshing=true;
  const activeRole=role,activeSession=session;
  try{
    const result=await api('view');
    if(version!==refreshVersion||activeRole!==role||(!config.demo&&activeSession&&!session))return;
    const changed=JSON.stringify(renderedMarket)!==JSON.stringify(result);
    market=result;
    if(force||(changed&&!dialog.open&&!main.contains(document.activeElement)))render();
  }catch(error){
    if(version!==refreshVersion)return;
    if(!session&&!config.demo)render();
    else if(force){
      renderAccount();
      main.innerHTML='<div class="empty"><p>'+esc(error.message)+'</p><button class="secondary" data-action="retry">Retry</button></div>';
    }
  }finally{if(version===refreshVersion)refreshing=false;}
}

function updateDealResults(){
  const visible=filteredDeals();
  document.querySelector('#deal-results').innerHTML=dealResults(visible);
  document.querySelector('#result-count').textContent=visible.length+' '+(visible.length===1?'deal':'deals');
}
const allowMotion=matchMedia('(prefers-reduced-motion: no-preference)');
let sceneDrag;
function rotateStage(stage,angle){
  stage.dataset.angle=angle;
  stage.style.setProperty('--turn',angle+'deg');
}
document.addEventListener('pointerdown',event=>{
  const scene=event.target.closest('.hero-art');
  if(!scene||event.target.closest('button')||event.button!==0||!event.isPrimary)return;
  const stage=scene.querySelector('.pantry-stage');
  sceneDrag={id:event.pointerId,start:event.clientX,scene,stage,angle:Number(stage.dataset.angle)||0};
  scene.setPointerCapture(event.pointerId);
  scene.classList.add('is-dragging');
});
document.addEventListener('pointermove',event=>{
  if(sceneDrag?.id===event.pointerId){
    const offset=event.clientX-sceneDrag.start;
    if(Math.abs(offset)>4||sceneDrag.moved){
      sceneDrag.moved=true;
      rotateStage(sceneDrag.stage,sceneDrag.angle+offset*.9);
    }
    return;
  }
  if(!allowMotion.matches||event.pointerType!=='mouse')return;
  const scene=event.target.closest('.hero-art');
  if(!scene)return;
  const bounds=scene.getBoundingClientRect();
  scene.style.setProperty('--look-x',((event.clientX-bounds.left)/bounds.width-.5)*20+'deg');
  scene.style.setProperty('--look-y',((event.clientY-bounds.top)/bounds.height-.5)*-15+'deg');
});
document.addEventListener('pointerout',event=>{
  const scene=event.target.closest?.('.hero-art');
  if(!scene||scene.contains(event.relatedTarget))return;
  scene.style.removeProperty('--look-x');
  scene.style.removeProperty('--look-y');
});
function finishSceneDrag(event){
  if(sceneDrag?.id!==event.pointerId)return;
  if(event.type==='pointercancel')rotateStage(sceneDrag.stage,sceneDrag.angle);
  sceneDrag.scene.classList.remove('is-dragging');
  sceneDrag=null;
}
document.addEventListener('pointerup',finishSceneDrag);
document.addEventListener('pointercancel',finishSceneDrag);
document.addEventListener('change',event=>{
  if(event.target.id!=='role')return;
  role=event.target.value;sessionStorage.setItem('raashan-role',role);
  market=null;tab='deals';search='';category='All';main.textContent='Loading…';void refresh(true);
});
document.addEventListener('input',event=>{
  if(event.target.id==='deal-search'){
    search=event.target.value;
    updateDealResults();
    return;
  }
  if(event.target.name!=='quantity'||event.target.form?.id!=='join')return;
  const deal=getDeal(event.target.form.dataset.id);
  event.target.form.querySelector('button').textContent='Pay '+money((Number(event.target.value)||0)*deal.tiers[0][1])+(config.demo?' in demo':'');
});
document.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  if(!button||!config)return;
  const {tab:next,category:filter,action,id,kind}=button.dataset;
  if(next){tab=next;render();return;}
  if(filter){
    category=filter;
    main.querySelectorAll('[data-category]').forEach(pill=>{
      const active=pill.dataset.category===category;
      pill.classList.toggle('active',active);
      pill.setAttribute('aria-pressed',String(active));
    });
    updateDealResults();
    return;
  }
  if(!action)return;
  try{
    if(action==='google')return await startGoogle();
    if(action==='open')return openDeal(id);
    if(action==='all'){selected=null;category='All';search='';history.replaceState(null,'','/');return render();}
    if(action==='retry')return await refresh(true);
    if(action==='logout'){
      const token=session.access_token;
      saveSession(null);market=null;render();
      await fetch(config.url+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:config.key,Authorization:'Bearer '+token}});
      return;
    }
    if(action==='share'){
      const url=new URL('/',location.origin);url.searchParams.set('deal',id);
      window.open('https://wa.me/?text='+encodeURIComponent('Join our society group buy on Raashan '+url.href),'_blank','noopener,noreferrer');
      return;
    }
    button.disabled=true;
    if(action==='resume'){
      const order=market.orders.find(order=>order.id===id);
      return await finishJoin(await api('join',{deal:order.deal,quantity:order.quantity,request:order.request}));
    }
    await api(action,action==='approve'?{id,kind}:{deal:id,preview:config.demo});
    await refresh(true);
    message('Updated successfully.');
  }catch(error){message(error.message);}
  finally{button.disabled=false;}
});
document.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.method==='dialog'||(!form.id&&!form.dataset.operation))return;
  event.preventDefault();
  const button=form.querySelector('button');
  const fields=Object.fromEntries(new FormData(form));
  const formError=form.querySelector('.form-error');
  if(formError)formError.hidden=true;
  button.disabled=true;
  try{
    if(form.id==='password-sign-up'){
      await registerWithPassword(fields);
      form.reset();
      form.querySelector('.form-status').textContent='Check Gmail for a verification link. If you already have an account, use the original sign-in method.';
      return;
    }
    if(form.id==='password-sign-in'){
      const username=fields.username.trim().toLowerCase();
      if(!/^[-a-z0-9._+]+$/.test(username))throw new Error('Enter the username before @gmail.com.');
      await acceptSession(await auth('password',{email:username+'@gmail.com',password:fields.password}));
      return await refresh(true);
    }
    if(form.id==='join'){
      const result=await api('join',{deal:form.dataset.id,quantity:Number(fields.quantity),request:form.dataset.request});
      return await finishJoin(result);
    }
    if(form.id==='create'){
      const tiers=[];
      for(let i=1;i<=3;i++){
        const q=fields['q'+i],p=fields['p'+i];
        if(Boolean(q)!==Boolean(p))throw new Error('Enter both the quantity and price for each tier.');
        if(q)tiers.push([Number(q),Math.round(Number(p)*100)]);
      }
      await api('create',{product:fields.product,cutoff:new Date(fields.cutoff).getTime(),tiers});
    }else{
      await api(form.dataset.operation,{deal:form.dataset.deal,order:form.dataset.order,code:fields.code,missing:Number(fields.missing),reason:fields.reason});
    }
    await refresh(true);
    message('Updated successfully.');
  }catch(error){
    if(formError&&(dialog.open||form.id.startsWith('password-'))){
      formError.textContent=error.message;
      formError.hidden=false;
    }else message(error.message);
  }
  finally{button.disabled=false;}
});
try{
  const response=await fetch('/api/config');
  const values=await response.json();
  if(!response.ok)throw new Error(values.error);
  config=values;
  try{session=JSON.parse(sessionStorage.getItem('raashan-session'));}catch{session=null;}
  if(!config.demo){
    try{await finishVerification();}catch(error){message(error.message);}
  }
  if(config.demo||session)await refresh(true);
  else render();
  setInterval(()=>{if(!document.hidden&&(config.demo||session))void refresh();},15000);
  if('serviceWorker' in navigator)void navigator.serviceWorker.register('/sw.js').catch(console.warn);
}catch(error){main.innerHTML='<p class="empty">'+esc(error.message||'Raashan could not load.')+'</p>';}
