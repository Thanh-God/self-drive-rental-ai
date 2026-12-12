// P8-QUALITY (12/12/2026): real browser/API proof of the chat's quality wishes; run through run-browser.py --ai-chat
// --ai-chat-provider gemini. Admin (fixture account, API only) creates one approved tag and puts it on the last car of
// a plain search; three searches charged to Gemini then show that car first, the reasons, the notes and the kept wish.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1';
const PACE_MS=Number(process.env.KDRIVE_CHAT_PACE_MS||0),ANSWER_TIMEOUT=90000;
const pace=()=>new Promise(resolve=>setTimeout(resolve,PACE_MS));
const SEARCH=['SEARCH_VEHICLES','ASK_MISSING'];
// Approved K-G03 text, kdrive-knowledge.json; a policy question must not receive this refusal.
const OWN_BOOKING='Mình không xem được đơn thuê của bạn. Bạn mở trang Đơn thuê để xem trạng thái đơn.';
const CRITERIA_FIELDS=['pickupDate','returnDate','pickupBranchId','returnBranchId','passengers','budgetVndTotal','transmission','askedField','budgetPeriod'];

async function main(){
 const checks=[],timings=[],errors=[],consoleErrors=[],chatBodies=[],otherWrites=[];
 let browser,used=0,sentCount=0;
 const check=(name,actual,expected=true)=>{
  let pass=false;
  try{assert.deepEqual(actual,expected,name);pass=true;}
  finally{checks.push({name,actual,expected,pass});}
 };
 try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  page.on('request',r=>{
   const url=new URL(r.url());
   if(r.method()==='POST'&&url.pathname==='/api/v1/ai/chat')chatBodies.push(r.postDataJSON());
   else if(['POST','PUT','PATCH','DELETE'].includes(r.method())&&
    !(url.origin===origin&&r.method()==='POST'&&['/api/v1/auth/login','/api/v1/auth/refresh'].includes(url.pathname)))
    otherWrites.push(r.method()+' '+url.origin+url.pathname);
  });
  const dialog=()=>page.getByRole('dialog',{name:'Trợ lý KDrive'});
  const input=()=>dialog().getByLabel('Câu hỏi cho trợ lý',{exact:true});
  const newTrip=()=>dialog().getByRole('button',{name:'Tìm chuyến mới',exact:true});
  const latest=()=>dialog().locator('.assistant-turn').last();
  let headers;
  async function quota(label){
   const r=await page.request.get(api+'/ai/quota',{headers});
   check(label+' GET quota HTTP',r.status(),200);
   const q=await r.json();
   check(label+' GET quota',[q.limit,q.used,q.remaining],[10,used,10-used]);
   return q;
  }
  async function ask(label,message,charge=1){
   check(label+' bounded messages',sentCount<10,true);
   await pace();
   const before=await dialog().locator('.assistant-turn').count();
   const timing={label,message};timings.push(timing);
   const started=Date.now();
   try{
    await input().fill(message);
    const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
    sentCount++;await input().press('Enter');
    const r=await response;timing.status=r.status();
    const body=await r.json();timing.intent=body.intent;timing.quota=body.quota;
    timing.reply=body.reply;timing.missing=body.missing;timing.criteria=body.criteria;timing.cards=(body.cards||[]).map(c=>[c.vehicleId,c.reasonCodes]);
    check(label+' HTTP',r.status(),200);
    used+=charge;
    check(label+' response quota',[body.quota?.limit,body.quota?.used,body.quota?.remaining],[10,used,10-used]);
    const q=await quota(label);
    check(label+' response matches GET quota',body.quota,q);
    await page.waitForFunction(n=>document.querySelectorAll('.assistant-turn').length>n,before,{timeout:ANSWER_TIMEOUT});
    await dialog().getByText('Đang trả lời',{exact:false}).waitFor({state:'detached',timeout:ANSWER_TIMEOUT});
    check(label+' UI quota',await dialog().locator('.assistant-quota').innerText(),`Còn ${10-used}/10 lượt hỏi AI hôm nay.`);
    check(label+' UI reply',(await latest().locator('.assistant-bubble-bot').innerText()).replace(/^Trợ lý:\s*/,''),body.reply);
    check(label+' one browser request',chatBodies.length,sentCount);
    return {body,sent:chatBodies.at(-1)};
   }finally{timing.ms=Date.now()-started;}
  }
  async function noCards(label,body){
   check(label+' API no cards',body.cards,[]);
   check(label+' latest UI no cards',await latest().locator('.assistant-chat-cards article').count(),0);
  }
  await page.goto(origin+'/login');
  await page.getByLabel('Email',{exact:true}).fill('user@example.test');
  await page.getByLabel('Mật khẩu',{exact:true}).fill('BranchBookingTestOnly123!');
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(u=>u.pathname!=='/login');
  headers={Authorization:'Bearer '+await page.evaluate(()=>localStorage.getItem('kdrive.jwt'))};
  const opened=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().endsWith('/api/v1/ai/quota'));
  await page.getByRole('button',{name:'Mở Trợ lý KDrive',exact:true}).click();
  const initial=await opened;check('Open quota HTTP',initial.status(),200);
  const initialQuota=await initial.json();
  check('Open quota',[initialQuota.limit,initialQuota.used,initialQuota.remaining],[10,0,10]);
  await dialog().locator('.assistant-quota').waitFor();
  check('Open UI quota',await dialog().locator('.assistant-quota').innerText(),'Còn 10/10 lượt hỏi AI hôm nay.');
  await quota('Initial');
  const adminLogin=await fetch(api+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({email:'admin@example.test',password:'BranchBookingTestOnly123!'})});
  check('Admin login HTTP',adminLogin.status,200);
  const admin={'content-type':'application/json',Authorization:'Bearer '+(await adminLogin.json()).token};
  const FUEL='Tiết kiệm nhiên liệu';
  const vn=new Date(Date.now()+7*3600000),y=vn.getUTCFullYear(),m=vn.getUTCMonth()+1;
  const next={y:m===12?y+1:y,m:m===12?1:m+1},mm=String(next.m).padStart(2,'0');
  const iso=d=>`${next.y}-${mm}-${String(d).padStart(2,'0')}`;
  const trip=`Tìm xe nhận và trả tại Đà Nẵng · mẫu từ 03/${mm}/${next.y} đến 06/${mm}/${next.y}`;
  const ids=body=>(body.cards||[]).map(c=>c.vehicleId);

  const plain=await ask('P8 plain search',trip);
  check('P8 plain intent',plain.body.intent,'SEARCH_VEHICLES');
  check('P8 plain at least two cards',ids(plain.body).length>=2,true);
  check('P8 plain no quality codes',(plain.body.cards||[]).some(c=>c.reasonCodes.some(r=>r.startsWith('QUALITY_MATCH:'))),false);
  check('P8 plain no qualityTags field',plain.body.criteria&&'qualityTags' in plain.body.criteria,false);
  const tagged=ids(plain.body).at(-1);

  const created=await fetch(api+'/admin/amenities',{method:'POST',headers:admin,body:JSON.stringify({name:FUEL})});
  check('Admin create tag HTTP',created.status,201);
  const amenity=await created.json();
  const links=await (await fetch(api+`/admin/vehicles/${tagged}/amenities`,{headers:admin})).json();
  const put=await fetch(api+`/admin/vehicles/${tagged}/amenities`,{method:'PUT',headers:admin,
   body:JSON.stringify({amenityIds:[...links.amenities.map(a=>a.id),amenity.id],expectedRevision:links.revision})});
  check('Admin tag car HTTP',put.status,200);

  await newTrip().click();
  const wish=await ask('P8 wish search',trip+', xe phải tiết kiệm nhiên liệu và ghế ngồi êm ái, chạy xe trên đường không quá sóc');
  check('P8 wish intent',wish.body.intent,'SEARCH_VEHICLES');
  check('P8 tagged car first',ids(wish.body)[0],tagged);
  check('P8 no car hidden',[...ids(wish.body)].sort(),[...ids(plain.body)].sort());
  check('P8 first card code',wish.body.cards[0].reasonCodes.includes('QUALITY_MATCH:'+FUEL),true);
  check('P8 kept tags',wish.body.criteria?.qualityTags,[FUEL,'Ghế êm, rộng']);
  check('P8 reply notes',wish.body.reply.endsWith(`Xe có nhãn "${FUEL}" được xếp trước; xe chưa có nhãn vẫn hiện để bạn so sánh. `
   +'Hệ thống chưa có dữ liệu nhãn "Ghế êm, rộng" nên chưa ưu tiên được theo ý này. Mình chưa lọc được theo: chạy êm, ít xóc.'),true);
  const firstCard=latest().locator('.assistant-chat-cards article').first();
  check('P8 UI first card reason',(await firstCard.innerText()).includes('Có: '+FUEL),true);
  check('P8 UI second card no reason',(await latest().locator('.assistant-chat-cards article').nth(1).innerText()).includes('Có: '),false);
  await page.screenshot({path:path.join(out,'p8-quality-wish-1440.png')});

  const follow=await ask('P8 follow-up keeps wish',`Mình đổi ngày trả sang 07/${mm}/${next.y} nhé`);
  check('P8 follow-up sent tags',follow.sent.criteria?.qualityTags,[FUEL,'Ghế êm, rộng']);
  check('P8 follow-up return date',follow.body.criteria?.returnDate,iso(7));
  check('P8 follow-up tagged car first',ids(follow.body)[0],tagged);
  check('Exactly three messages',sentCount,3);
  check('Three charged questions',used,3);
 }catch(e){
  checks.push({name:'Proof completed',pass:false,error:e.message});throw e;
 }finally{
  try{if(browser)await browser.close();}
  finally{
   checks.push({name:'No other writes',actual:otherWrites,expected:[],pass:otherWrites.length===0});
   checks.push({name:'No page errors',actual:errors,expected:[],pass:errors.length===0});
   checks.push({name:'No console errors',actual:consoleErrors,expected:[],pass:consoleErrors.length===0});
   fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
   fs.writeFileSync(path.join(out,'chat-timings.json'),JSON.stringify(timings,null,2));
   fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({errors,consoleErrors,otherWrites},null,2));
  }
 }
 assert.ok(checks.every(c=>c.pass),'failed checks; see browser-assertions.json');
 console.log('PASS p8 quality chat '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
