// P7b desktop proof: the chat lists catalog places along a branch-to-branch route on the real regional OSRM graph,
// real JAR + Vite + MySQL, and its link opens the trip route tab with both branches filled in.
// Run only through the c14 suite profile "routing-places" (run-routing-proof.py starts the registered OSRM fixture and
// sets AI_ROUTING_ENABLED=true). Test facts in the isolated fixture schema only: a synthetic "Huế · thử" branch and
// synthetic places on the routed line (labelled SYNTHETIC; not catalog data). No response mocking; no Gemini call.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1',PASSWORD='BranchBookingTestOnly123!';
const DN=[16.0544,108.2022],HUE=[16.4637,107.5909],FAR_HOI_AN=[15.8778,108.3308],ROUTE_TIMEOUT=60000,ANSWER_TIMEOUT=90000;

async function main(){
 const checks=[],errors=[],consoleErrors=[],chatBodies=[];
 const check=(name,actual,expected=true)=>{checks.push({name,actual,expected});assert.deepEqual(actual,expected,name);};
 const browser=await chromium.launch({headless:true});
 // Letters only, so the branch name reads like a place name in the chat.
 const tag=[...crypto.randomBytes(4)].map(b=>String.fromCharCode(97+b%26)).join('');
 try{
  const setup=await browser.newContext();
  const call=async(method,url,token,data)=>{const r=await setup.request.fetch(api+url,{method,headers:token?{Authorization:'Bearer '+token}:{},data,timeout:ROUTE_TIMEOUT});return {status:r.status(),body:await r.json().catch(()=>null)};};
  const login=async email=>{const r=await call('POST','/auth/login',null,{email,password:PASSWORD});check(email+' login',r.status,200);return r.body.token;};
  const admin=await login('admin@example.test'),user=await login('user@example.test');

  // 1. Synthetic return branch and coordinates for both ends.
  const hueName='Huế · thử '+tag;
  const hue=await call('POST','/admin/branches',admin,{name:hueName,address:'Điểm thử P7b (không phải chi nhánh thật)'});check('Test branch created',hue.status,200);
  for(const [id,[lat,lon]] of [['dn',DN],[hue.body.id,HUE]]){
   const version=(await call('GET','/admin/branch-coordinates',admin)).body.find(b=>b.branchId===id).version;
   check('Coordinates saved for '+id,(await call('PUT','/admin/branches/'+id+'/coordinates',admin,{latitude:lat,longitude:lon,expectedVersion:version})).status,200);
  }
  const date=new Date(Date.now()+7*3600000+10*86400000).toISOString().slice(0,10);
  const bare=await call('POST','/ai/trip-routes/suggest',user,{pickupBranchId:'dn',returnBranchId:hue.body.id,date});
  check('Live main route VERIFIED',[bare.status,bare.body.status],[200,'VERIFIED']);
  check('Routed line has real geometry',bare.body.path.length>=10,true);

  // 2. Synthetic places: three crowded at the start, three spread along, one far away, one inactive on the line.
  const cat=await call('POST','/admin/location-categories',admin,{name:'P7b lộ trình '+tag});check('Category setup',cat.status,201);
  const at=f=>{const p=bare.body.path[Math.floor((bare.body.path.length-1)*f)];return [Number(p.latitude.toFixed(6)),Number(p.longitude.toFixed(6))];};
  const places={};
  for(const [key,where,status] of [['start1',at(0.02),'ACTIVE'],['start2',at(0.04),'ACTIVE'],['start3',at(0.06),'ACTIVE'],
    ['third',at(0.3),'ACTIVE'],['middle',at(0.55),'ACTIVE'],['late',at(0.85),'ACTIVE'],['far',FAR_HOI_AN,'ACTIVE'],['inactive',at(0.45),'INACTIVE']]){
   const name=`Điểm thử ${key} P7b ${tag}`;
   const r=await call('POST','/admin/locations',admin,{categoryId:cat.body.id,name,latitude:where[0],longitude:where[1],status});
   check('Create place '+key,r.status,201);places[key]={id:r.body.id,name};
  }

  // 3. The customer asks in the chat widget.
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(20000);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname==='/api/v1/ai/chat')chatBodies.push(r.postDataJSON());});
  await page.goto(origin+'/login');await page.getByLabel('Email',{exact:true}).fill('user@example.test');
  await page.getByLabel('Mật khẩu',{exact:true}).fill(PASSWORD);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(u=>u.pathname!=='/login');
  const quota=async()=>(await call('GET','/ai/quota',user)).body.used;
  const usedBefore=await quota();
  await page.getByRole('button',{name:'Mở Trợ lý KDrive',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Trợ lý KDrive'}),latest=()=>dialog.locator('.assistant-turn').last();
  async function ask(message){
   const before=await dialog.locator('.assistant-turn').count();
   await dialog.getByLabel('Câu hỏi cho trợ lý',{exact:true}).fill(message);
   const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
   await dialog.getByLabel('Câu hỏi cho trợ lý',{exact:true}).press('Enter');
   const r=await response;const body=await r.json();
   check(message+' HTTP',r.status(),200);
   await page.waitForFunction(n=>document.querySelectorAll('.assistant-turn').length>n,before,{timeout:ANSWER_TIMEOUT});
   check(message+' UI reply',(await latest().locator('.assistant-bubble-bot').innerText()).replace(/^Trợ lý:\s*/,''),body.reply);
   return body;
  }
  const body=await ask(`Từ Đà Nẵng · mẫu đến ${hueName} có chỗ nào tham quan ghé được không?`);
  check('Answer intent and approved entry',[body.intent,body.citations.map(c=>c.id)],['ANSWER',['K-D07']]);
  const rp=body.routePlaces;
  check('Route places verified between the two branches',[rp.status,rp.pickupBranchId,rp.returnBranchId],['VERIFIED','dn',hue.body.id]);
  check('At most five places',rp.places.length<=5&&rp.places.length>0,true);
  const listed=rp.places.map(p=>p.locationId);
  for(const key of ['third','middle','late']) check(key+' place listed: spread over the route',listed.includes(places[key].id),true);
  check('Start cluster does not crowd out the route',['start1','start2','start3'].filter(k=>listed.includes(places[k].id)).length<=2,true);
  check('Far and inactive places left out',[listed.includes(places.far.id),listed.includes(places.inactive.id)],[false,false]);
  const order=['third','middle','late'].map(k=>listed.indexOf(places[k].id));
  check('Listed in route order',order[0]<order[1]&&order[1]<order[2],true);
  check('Every detour is a real non-negative estimate',rp.places.every(p=>Number.isFinite(p.detourKm)&&p.detourKm>=0),true);
  check('Reply lists the places in that order',rp.places.every((p,i)=>body.reply.includes(`${i+1}. ${p.name}`)),true);
  check('Reply never calls them famous',/nổi bật|nổi tiếng/.test(body.reply),false);
  check('No allowance used',[body.quota.used,await quota()],[usedBefore,usedBefore]);
  const link=latest().getByRole('link',{name:/Mở lộ trình chuyến đi/});
  check('Link to the trip route tab',await link.getAttribute('href'),`/ai/itinerary?tab=route&pickupBranchId=dn&returnBranchId=${encodeURIComponent(hue.body.id)}`);
  await page.screenshot({path:path.join(out,'p7b-chat-route-places-1440.png'),fullPage:false});

  // 4. A same-branch question keeps the guide and offers no link.
  const guide=await ask('từ Đà Nẵng · mẫu đến Đà Nẵng · mẫu có điểm tham quan nào không');
  check('Same branch keeps the guide',[guide.routePlaces===undefined||guide.routePlaces===null,/Lộ trình chuyến đi/.test(guide.reply)],[true,true]);
  check('Guide turn has no route link',await latest().getByRole('link',{name:/Mở lộ trình chuyến đi/}).count(),0);
  check('Still no allowance used',await quota(),usedBefore);

  // 5. The link opens the trip route tab with both branches filled in.
  await dialog.locator('.assistant-turn').nth(-2).getByRole('link',{name:/Mở lộ trình chuyến đi/}).click();
  await page.waitForURL(u=>u.pathname==='/ai/itinerary');
  check('Trip route tab selected',await page.getByRole('tab',{name:'Lộ trình chuyến đi'}).getAttribute('aria-selected'),'true');
  const panel=page.getByRole('region',{name:'Gợi ý lộ trình'});
  await panel.getByLabel('Chi nhánh nhận').locator(`option[value="${hue.body.id}"]`).waitFor({state:'attached'});
  check('Pickup branch filled in',await panel.getByLabel('Chi nhánh nhận').inputValue(),'dn');
  check('Return branch filled in',await panel.getByLabel('Chi nhánh trả').inputValue(),hue.body.id);
  await page.screenshot({path:path.join(out,'p7b-itinerary-route-tab-1440.png'),fullPage:false});
  check('Two chat requests from the browser',chatBodies.length,2);
  check('No runtime errors',errors,[]);
  check('No console errors',consoleErrors,[]);
  await setup.close();
 }finally{
  await browser.close();
  fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
  fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({errors,consoleErrors},null,2));
 }
 console.log('PASS route places chat '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
