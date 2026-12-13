// A21-FALLBACK (14/12/2026): real browser/API proof of the rule-based chat fallback; run through run-browser.py --ai-chat
// --ai-chat-provider gemini. The runner leaves the backend one Gemini call (app.gemini-daily-limit=1) and turns the fallback
// on: the first search is answered by Gemini and charged; every later model call is refused by the daily limit and the
// backend answers by its rules, with a notice, without charging. A branch question (A2.2) never reaches the model.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1';
const PACE_MS=Number(process.env.KDRIVE_CHAT_PACE_MS||0),ANSWER_TIMEOUT=90000;
const pace=()=>new Promise(resolve=>setTimeout(resolve,PACE_MS));
const SEARCH=['SEARCH_VEHICLES','ASK_MISSING'];
// Approved K-G03 text, kdrive-knowledge.json; a policy question must not receive this refusal.
const OWN_BOOKING='Mình không xem được đơn thuê của bạn. Bạn mở trang Đơn thuê để xem trạng thái đơn.';
const BUSY='Trợ lý AI đang bận nên mình trả lời theo dữ liệu có sẵn.';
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
   check(label+' bounded messages',sentCount<8,true);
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
  const vn=new Date(Date.now()+7*3600000),y=vn.getUTCFullYear(),m=vn.getUTCMonth()+1;
  const next={y:m===12?y+1:y,m:m===12?1:m+1},mm=String(next.m).padStart(2,'0');
  const iso=d=>`${next.y}-${mm}-${String(d).padStart(2,'0')}`;
  const trip=`Tìm xe ở Đà Nẵng · mẫu từ 03/${mm}/${next.y} đến 06/${mm}/${next.y}`;
  const ids=body=>(body.cards||[]).map(c=>c.vehicleId).sort();

  // 1. The one Gemini call the backend is allowed: an ordinary search, charged, no notice.
  const live=await ask('Gemini search',trip);
  check('Gemini search intent',live.body.intent,'SEARCH_VEHICLES');
  check('Gemini search has cards',ids(live.body).length>=1,true);
  check('Gemini search no notice',live.body.reply.includes('Trợ lý AI'),false);

  // 2. An approved question: Gemini is refused by the daily limit; the approved entry, not charged.
  const known=await ask('Fallback approved question','Nhận và trả xe ở đâu?',0);
  check('Fallback approved intent',known.body.intent,'ANSWER');
  check('Fallback approved citation',(known.body.citations||[]).map(c=>c.id),['K-D01']);
  check('Fallback approved notice',known.body.reply.endsWith('\n\n'+BUSY),true);
  await page.screenshot({path:path.join(out,'fallback-approved-1440.png')});

  // 3. The same search again: read by the rules, the same cars, not charged.
  await newTrip().click();
  const ruled=await ask('Fallback search',trip,0);
  check('Fallback search intent',ruled.body.intent,'SEARCH_VEHICLES');
  check('Fallback search dates',[ruled.body.criteria?.pickupDate,ruled.body.criteria?.returnDate],[iso(3),iso(6)]);
  check('Fallback search same cars',ids(ruled.body),ids(live.body));
  check('Fallback search notice',ruled.body.reply.endsWith('\n\n'+BUSY),true);
  check('Fallback search UI cards',await latest().locator('.assistant-chat-cards article').count(),ruled.body.cards.length);
  await page.screenshot({path:path.join(out,'fallback-search-1440.png')});

  // 4. Inside the search, a change the rules cannot read: asked back, criteria kept, not charged.
  const vague=await ask('Fallback unreadable change','Cho mình đổi sang xe nào sang hơn chút',0);
  check('Fallback ask-back intent',vague.body.intent,'CLARIFY');
  check('Fallback ask-back keeps dates',[vague.body.criteria?.pickupDate,vague.body.criteria?.returnDate],[iso(3),iso(6)]);
  check('Fallback ask-back notice',vague.body.reply.includes('Trợ lý AI tạm thời không khả dụng'),true);

  // 5. A question with no approved answer: "no information" with the notice, not charged.
  await newTrip().click();
  const unknown=await ask('Fallback no information','Xe bên bạn có được rửa sạch trước khi giao không',0);
  check('Fallback no-info intent',unknown.body.intent,'ANSWER');
  check('Fallback no-info no citation',(unknown.body.citations||[]).map(c=>c.id),[]);
  check('Fallback no-info notice',unknown.body.reply.includes('Trợ lý AI tạm thời không khả dụng'),true);

  // 6. A2.2: a branch question never reaches the model.
  const branch=await ask('Branch question','Sài Gòn có chi nhánh không',0);
  check('Branch intent',branch.body.intent,'ANSWER');
  check('Branch citation',(branch.body.citations||[]).map(c=>c.id),['K-D01']);
  check('Branch reply',branch.body.reply.startsWith('Hiện KDrive chưa có chi nhánh ở TP. Hồ Chí Minh.'),true);
  check('Branch no notice',branch.body.reply.includes('Trợ lý AI'),false);
  await page.screenshot({path:path.join(out,'branch-question-1440.png')});
  check('Exactly six messages',sentCount,6);
  check('One charged question',used,1);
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
 console.log('PASS chat fallback '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
