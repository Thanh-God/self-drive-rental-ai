// RT-P0-BROWSER: real browser/API proof; run through run-browser.py --ai-chat --ai-chat-provider gemini.
// Eight messages, at most eight model-charged questions, no retries or mocked responses.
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

  const f04=await ask('P1 breakdown','Trong quá trình di chuyển nếu xe xảy ra trục trặc thì ai sẽ chịu trách nhiệm?');
  check('P1 intent',f04.body.intent,'ANSWER');
  check('P1 source K-F04',f04.body.citations.some(c=>c.id==='K-F04'),true);
  check('P1 approved advice',f04.body.reply.includes('không tự ý sửa xe'),true);
  const policy=await ask('P2 booking policy','Đơn của mình hủy trước ngày nhận có mất phí không?');
  check('P2 not K-G03',policy.body.reply!==OWN_BOOKING,true);
  check('P2 answer',policy.body.intent,'ANSWER');
  const own=await ask('P3 own booking negative','Đơn của tôi tới đâu rồi?',0);
  check('P3 exact refusal',[own.body.intent,own.body.reply,own.body.citations],['OUT_OF_SCOPE',OWN_BOOKING,[]]);

  const dates=[10,13].map(n=>{const s=new Date(Date.now()+7*3600000+n*86400000).toISOString().slice(0,10);return{iso:s,vn:s.slice(8)+'/'+s.slice(5,7)+'/'+s.slice(0,4)};});
  const searchText=`Mình muốn thuê xe tự lái cho 5 người, nhận và trả tại Đà Nẵng · mẫu từ ${dates[0].vn} đến ${dates[1].vn}.`;
  const trip=c=>c&&[c.pickupDate,c.returnDate,c.pickupBranchId,c.returnBranchId,c.passengers];
  const expectedTrip=[dates[0].iso,dates[1].iso,'dn','dn',5];
  const first=await ask('P4 start search',searchText);
  check('P4 search',SEARCH.includes(first.body.intent),true);
  check('P4 criteria',trip(first.body.criteria),expectedTrip);
  const stopped=await ask('P5 stop','Tạm dừng tìm xe nha, mình phải chốt lại số người đã',0);
  check('P5 sent active criteria',trip(stopped.sent.criteria),expectedTrip);
  check('P5 criteria all null',stopped.body.criteria!=null&&CRITERIA_FIELDS.every(k=>stopped.body.criteria[k]===null)&&Object.values(stopped.body.criteria).every(v=>v===null),true);
  check('P5 not searching',SEARCH.includes(stopped.body.intent),false);
  await noCards('P5',stopped.body);
  check('P5 cleared UI search',await newTrip().count(),0);
  await page.screenshot({path:path.join(out,'p0-stopped-1440.png')});

  const second=await ask('P6 fresh search',searchText);
  check('P6 sends no previous criteria',second.sent.criteria==null,true);
  check('P6 search',SEARCH.includes(second.body.intent),true);
  check('P6 criteria',trip(second.body.criteria),expectedTrip);
  const negative=await ask('P7 not a stop','đừng tìm xe số sàn');
  check('P7 sent active criteria',trip(negative.sent.criteria),expectedTrip);
  check('P7 criteria retained',trip(negative.body.criteria),expectedTrip);
  check('P7 UI session retained',await newTrip().isVisible(),true);
  // Clear only the search criteria; old messages/cards remain by the approved UI contract.
  await newTrip().click();check('New trip clears UI session',await newTrip().count(),0);
  const parking=await ask('P8 parking','Có chỗ gửi ô tô riêng ở chi nhánh không?');
  check('P8 sent no criteria',parking.sent.criteria==null,true);
  check('P8 no search intent',SEARCH.includes(parking.body.intent),false);
  check('P8 no criteria',parking.body.criteria,null);
  await noCards('P8',parking.body);
  check('P8 no UI session',await newTrip().count(),0);
  await page.screenshot({path:path.join(out,'p0-parking-1440.png')});
  check('Exactly eight messages',sentCount,8);
  check('Six charged questions',used,6);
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
 console.log('PASS P0 chat '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
