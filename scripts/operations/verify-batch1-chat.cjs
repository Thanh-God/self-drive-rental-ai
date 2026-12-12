// BATCH1-CHAT (12/12/2026): real browser/API proof of P2-P4; run through run-browser.py --ai-chat --ai-chat-provider gemini.
// Four messages: two route-guide answers without the model, two searches charged to Gemini; no retries or mocks.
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
  const rp=await ask('P2 route places','từ Kdrive Đà Nẵng đến Kdrive Huế có địa điểm tham quan nổi bật nào mà tôi có thể ghé thăm không',0);
  check('P2 places intent',rp.body.intent,'ANSWER');
  check('P2 places source K-D07',rp.body.citations.map(c=>c.id),['K-D07']);
  check('P2 places points to route tab',rp.body.reply.includes('Lộ trình chuyến đi'),true);
  check('P2 places never ranks',/nổi bật|nổi tiếng/.test(rp.body.reply),false);
  await noCards('P2 places',rp.body);
  const fuel=await ask('P2 fuel','trên tuyến đường di chuyển giữa 2 Kdrive có bao nhiêu trạm đổ xăng',0);
  check('P2 fuel intent',fuel.body.intent,'ANSWER');
  check('P2 fuel source K-D08',fuel.body.citations.map(c=>c.id),['K-D08']);
  check('P2 fuel no count',/[0-9]+\s*trạm/.test(fuel.body.reply),false);
  check('P2 fuel says no data',fuel.body.reply.includes('chưa có dữ liệu'),true);
  await page.screenshot({path:path.join(out,'batch1-route-guide-1440.png')});

  const vn=new Date(Date.now()+7*3600000),y=vn.getUTCFullYear(),m=vn.getUTCMonth()+1;
  const next={y:m===12?y+1:y,m:m===12?1:m+1},mm=String(next.m).padStart(2,'0');
  const iso=d=>`${next.y}-${mm}-${String(d).padStart(2,'0')}`;
  const budget=await ask('P3 short daily budget',`Tìm xe 4 chỗ nhận và trả tại Đà Nẵng · mẫu từ ${iso(3).slice(8)}/${mm}/${next.y} đến ${iso(5).slice(8)}/${mm}/${next.y}, dưới 700k/ngày`);
  check('P3 search',SEARCH.includes(budget.body.intent),true);
  check('P3 budget 700k daily',[budget.body.criteria?.budgetVndTotal,budget.body.criteria?.budgetPeriod],[700000,'DAILY']);
  check('P3 cards within daily budget',(budget.body.cards||[]).every(c=>c.dailyPrice==null||c.dailyPrice<=700000),true);
  await dialog().getByRole('button',{name:'Tìm chuyến mới',exact:true}).click();
  const range=await ask('P4 day range',`Thuê xe 4 chỗ nhận và trả tại Đà Nẵng · mẫu từ 10 đến 14/${mm}/${next.y}`);
  check('P4 search',SEARCH.includes(range.body.intent),true);
  check('P4 pickup 10 return 14',[range.body.criteria?.pickupDate,range.body.criteria?.returnDate],[iso(10),iso(14)]);
  await page.screenshot({path:path.join(out,'batch1-search-1440.png')});
  check('Exactly four messages',sentCount,4);
  check('Two charged questions',used,2);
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
 console.log('PASS batch1 chat '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
