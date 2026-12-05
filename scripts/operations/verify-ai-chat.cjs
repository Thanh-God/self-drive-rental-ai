// C4.3 desktop proof of the KDrive chat (updated in R8 for R1-R6 behaviour): real JAR + Vite + MySQL (c14 runner) + Gemini chat (RM-QWEN: local Qwen removed). No response mocking.
// Run only through run-browser.py --ai-chat. Every question is asked once; assertions and timings are written
// to the evidence folder even when a check fails.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1',PASSWORD='BranchBookingTestOnly123!',DN='Đà Nẵng · mẫu';
const ANSWER_TIMEOUT=90000;
// RT-G2: run-browser.py --ai-chat-provider gemini sets KDRIVE_CHAT_PACE_MS so every chat request waits before it
// leaves (free tier: 15 requests a minute). The wait is outside the backend; responses are never altered.
const PACE_MS=Number(process.env.KDRIVE_CHAT_PACE_MS||0);
const pace=()=>new Promise(resolve=>setTimeout(resolve,PACE_MS));

async function main(){
 const checks=[],timings=[],errors=[],consoleErrors=[],chatBodies=[],otherWrites=[],fixtureWrites=[];
 const check=(name,actual,expected=true)=>{checks.push({name,actual,expected});assert.deepEqual(actual,expected,name);};
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
  if(PACE_MS>0)await page.route('**/api/v1/ai/chat',async route=>{await pace();await route.continue();});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  page.on('request',r=>{
   if(r.method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'))chatBodies.push(r.postDataJSON());
   // A price quote on the vehicle page is read-only by contract.
   // The one licence PUT is this proof's own fixture setup (P2-M2.5), counted separately.
   else if(r.method()==='PUT'&&r.url().endsWith('/api/v1/me/license'))fixtureWrites.push('PUT /me/license');
   else if(['POST','PUT','PATCH','DELETE'].includes(r.method())&&!r.url().includes('/auth/')&&!r.url().endsWith('/bookings/quote'))otherWrites.push(r.method()+' '+new URL(r.url()).pathname);
  });
  const launcher=()=>page.getByRole('button',{name:'Mở Trợ lý KDrive',exact:true}),dialog=()=>page.getByRole('dialog',{name:'Trợ lý KDrive'});
  const input=()=>dialog().getByLabel('Câu hỏi cho trợ lý',{exact:true});
  const botBubbles=()=>dialog().locator('.assistant-bubble-bot');
  async function login(){await page.goto(origin+'/login');await page.getByLabel('Email',{exact:true}).fill('user@example.test');await page.getByLabel('Mật khẩu',{exact:true}).fill(PASSWORD);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(u=>u.pathname!=='/login');}
  async function logout(){await page.getByRole('button',{name:/Khách mẫu/}).click();await page.getByRole('button',{name:'Đăng xuất',exact:true}).filter({visible:true}).click();await page.waitForURL(u=>u.pathname==='/login');}
  /** Sends one question and waits for the backend answer; returns the JSON response. */
  async function ask(label,text){
   const before=await botBubbles().count();
   const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
   await input().fill(text);const t=Date.now();await input().press('Enter');
   const r=await response;const body=await r.json();timings.push({label,status:r.status(),ms:Date.now()-t,intent:body.intent});
   check(label+' HTTP 200',r.status(),200);
   await page.waitForFunction(n=>document.querySelectorAll('.assistant-bubble-bot').length>n,before,{timeout:ANSWER_TIMEOUT});
   await dialog().getByText('Đang trả lời',{exact:false}).waitFor({state:'detached',timeout:ANSWER_TIMEOUT});
   return body;
  }
  const dates=await page.evaluate(()=>{const d=n=>{const x=new Date(Date.now()+7*3600000+n*86400000);return{iso:x.toISOString().slice(0,10),vn:x.toISOString().slice(8,10)+'/'+x.toISOString().slice(5,7)+'/'+x.toISOString().slice(0,4)};};return[d(10),d(13)];});

  await login();await launcher().waitFor();check('Chatbox closed by default',await dialog().count(),0);
  const quotaLoad=page.waitForResponse(r=>r.url().endsWith('/api/v1/ai/quota'));await launcher().click();check('Quota read on open',(await quotaLoad).status(),200);
  await dialog().getByText('Chào bạn, mình là Trợ lý KDrive',{exact:false}).waitFor();
  check('Three suggestions',await dialog().locator('.assistant-suggestions button').count(),3);
  check('No date fields',await dialog().locator('input[type="date"]').count(),0);
  check('No old form button',await dialog().getByRole('button',{name:'Gợi ý xe phù hợp'}).count(),0);
  check('Starts with 6 questions',await dialog().locator('.assistant-quota').innerText(),'Còn 6/6 lượt hỏi AI hôm nay.');
  await page.screenshot({path:path.join(out,'chat-empty-1440.png')});

  const remaining=b=>b&&b.quota?b.quota.remaining:null;
  // R1 / D1: a policy answer is the approved entry, word for word.
  const policy=await ask('Q1 policy','Đơn chờ xác nhận được giữ bao lâu?');
  check('Q1 grounded answer',policy.intent,'ANSWER');check('Q1 cites K-B04',policy.citations.map(c=>c.id).includes('K-B04'),true);
  check('Q1 approved text verbatim',policy.reply.startsWith('Yêu cầu thuê được giữ lịch tối đa 2 giờ'),true);
  await dialog().locator('.assistant-sources').first().waitFor();
  check('Q1 source shown',(await dialog().locator('.assistant-sources').first().innerText()).startsWith('Nguồn:'),true);
  check('Suggestions gone after first question',await dialog().locator('.assistant-suggestions').count(),0);
  check('Q1 uses one question',remaining(policy),5);

  const off=await ask('Q2 off-topic','Thời tiết ở Hà Nội ngày mai thế nào?');
  check('Q2 refused',off.intent,'OUT_OF_SCOPE');check('Q2 approved refusal',off.reply,'Mình chỉ hỗ trợ các câu hỏi về dịch vụ thuê xe KDrive.');
  check('Q2 refusal has no source',off.citations.length,0);
  let left=remaining(off);

  // R5: a phone number written with spaces is refused by the server before the model, and costs nothing.
  {
   const phone='Gọi mình số 0901 234 567 nhé';
   const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
   await input().fill(phone);const t=Date.now();await input().press('Enter');const r=await response;
   timings.push({label:'N1 phone with spaces',status:r.status(),ms:Date.now()-t});
   check('N1 phone refused 400',r.status(),400);
   await dialog().locator('.assistant-error[role="alert"]').waitFor();
   check('N1 question given back to the input',await input().inputValue(),phone);
   check('N1 no user bubble kept',(await dialog().locator('.assistant-bubble-user').allInnerTexts()).some(t=>t.includes('0901')),false);
   const jwt=await page.evaluate(()=>localStorage.getItem('kdrive.jwt'));
   const q=await (await page.request.get(api+'/ai/quota',{headers:{'Authorization':'Bearer '+jwt}})).json();
   check('N1 allowance unchanged',q.remaining,left);
   await input().fill('');
  }

  // L1: the input keeps 500 characters of a long paste and says so; the server refuses 501 characters, free.
  {
   await input().fill('Mình muốn hỏi về đặt cọc. '.repeat(30));
   check('L1 long paste kept to 500 characters',(await input().inputValue()).length,500);
   check('L1 counter shows the limit',await dialog().locator('.assistant-count').innerText(),'500/500 ký tự');
   check('L1 cut announced',(await dialog().locator('.assistant-cut[role="status"]').innerText()).includes('tối đa 500 ký tự; phần dư đã bị cắt'),true);
   await input().fill('');
   check('L1 counter back to zero',await dialog().locator('.assistant-count').innerText(),'0/500 ký tự');
   const jwt=await page.evaluate(()=>localStorage.getItem('kdrive.jwt'));
   const headers={'Authorization':'Bearer '+jwt,'Content-Type':'application/json'};
   const tooLong=await page.request.post(api+'/ai/chat',{headers,data:{message:'x'.repeat(501)}});
   check('L1 server refuses 501 characters',tooLong.status(),400);
   const q=await (await page.request.get(api+'/ai/quota',{headers:{'Authorization':'Bearer '+jwt}})).json();
   check('L1 refusal is free',q.remaining,left);
  }

  // L2: a greeting is guided and a very short question is asked back, without the model or the allowance;
  // clicking a suggestion returns that approved entry, also free.
  {
   const hello=await ask('L2 greeting','Xin chào');
   check('L2 greeting guided',hello.intent,'CLARIFY');
   check('L2 greeting suggestions',hello.options.map(o=>o.id),['K-C01','K-B07','K-E02']);
   check('L2 greeting free',remaining(hello),left);
   const group=dialog().locator('.assistant-options').last();
   check('L2 suggestion buttons shown',await group.locator('button').count(),3);
   const chosenResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
   const before=await botBubbles().count();
   await group.getByRole('button',{name:'Thuê xe cần giấy tờ gì?',exact:true}).click();
   const cr=await chosenResponse;const chosen=await cr.json();timings.push({label:'L2 chosen suggestion',status:cr.status(),intent:chosen.intent});
   check('L2 chosen request carries the choice',chatBodies[chatBodies.length-1].choice,'K-C01');
   check('L2 chosen answer',[chosen.intent,chosen.citations.map(c=>c.id)],['ANSWER',['K-C01']]);
   check('L2 chosen free',remaining(chosen),left);
   await page.waitForFunction(n=>document.querySelectorAll('.assistant-bubble-bot').length>n,before,{timeout:ANSWER_TIMEOUT});
   check('L2 chosen question shown as the customer turn',(await dialog().locator('.assistant-bubble-user').last().innerText()).includes('Thuê xe cần giấy tờ gì?'),true);
   const vague=await ask('L2 vague','Hủy đơn?');
   check('L2 vague asked back',[vague.intent,vague.options.map(o=>o.id)],['CLARIFY',['K-E01','K-E02']]);
   check('L2 vague free',remaining(vague),left);
  }

  // L4: a message with several questions — the first is handled (here asked back, without the model), the others
  // come back as "Bạn còn hỏi" buttons; clicking one returns that approved entry, free.
  {
   const several=await ask('L4 several questions','Hủy đơn? Xe có bảo hiểm không?');
   check('L4 first question handled',several.intent,'CLARIFY');
   check('L4 follow-ups',several.followUps.map(o=>o.id),['K-H05']);
   check('L4 free',remaining(several),left);
   const group=dialog().locator('.assistant-follow-ups').last();
   check('L4 follow-up label',(await group.innerText()).includes('Bạn còn hỏi:'),true);
   check('L4 follow-up buttons shown',await group.locator('button').count(),1);
   const followResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
   const before=await botBubbles().count();
   await group.getByRole('button',{name:'Xe có bảo hiểm không?',exact:true}).click();
   const fr=await followResponse;const followed=await fr.json();timings.push({label:'L4 chosen follow-up',status:fr.status(),intent:followed.intent});
   check('L4 follow-up request carries the choice',chatBodies[chatBodies.length-1].choice,'K-H05');
   check('L4 follow-up answer',[followed.intent,followed.citations.map(c=>c.id),followed.followUps.length],['ANSWER',['K-H05'],0]);
   check('L4 follow-up free',remaining(followed),left);
   await page.waitForFunction(n=>document.querySelectorAll('.assistant-bubble-bot').length>n,before,{timeout:ANSWER_TIMEOUT});
  }

  // R3 (REVIEW #5): a question about vehicles is not a vehicle search.
  const seat=await ask('Q3 not a search','Xe có ghế trẻ em không?');
  check('Q3 no search intent',['SEARCH_VEHICLES','ASK_MISSING'].includes(seat.intent),false);
  check('Q3 no cards',seat.cards.length,0);check('Q3 no criteria',seat.criteria,null);
  if(seat.intent==='ANSWER'&&seat.citations.length===0)
   check('Q3 no-information offers Tìm xe link',await dialog().locator('.assistant-sources a[href="/vehicles"]').last().isVisible(),true);
  left=remaining(seat);

  const t1=await ask('Q4 search pickup','Mình muốn thuê xe tự lái, nhận tại '+DN+' ngày '+dates[0].vn+'.');
  check('Q4 asks for more',t1.intent,'ASK_MISSING');check('Q4 pickup date',t1.criteria&&t1.criteria.pickupDate,dates[0].iso);check('Q4 pickup branch',t1.criteria&&t1.criteria.pickupBranchId,'dn');
  check('Q4 uses one question',remaining(t1),left-1);left=remaining(t1);
  check('Tìm chuyến mới offered during a search',await dialog().getByRole('button',{name:'Tìm chuyến mới',exact:true}).isVisible(),true);
  // D2: each answer to the field the backend asked for is handled without the model and without the allowance.
  const reply={returnDate:'Ngày '+dates[1].vn+'.',pickupBranchId:'Nhận tại '+DN+'.',pickupDate:'Ngày '+dates[0].vn+'.'};
  check('Q4 only return date missing',t1.missing,['returnDate']);
  let turn=t1,fieldTurns=0;
  while(turn.intent==='ASK_MISSING'&&fieldTurns<3){
   const asked=turn.criteria&&turn.criteria.askedField;
   check('Field turn '+fieldTurns+' names the asked field',typeof asked==='string'&&asked in reply,true);
   turn=await ask('Q5.'+fieldTurns+' answer '+asked,reply[asked]);fieldTurns++;
   const sent=chatBodies[chatBodies.length-1];
   check('Field turn '+fieldTurns+' carries criteria',sent.criteria&&sent.criteria.pickupDate,dates[0].iso);
   check('Field turn '+fieldTurns+' free (D2)',remaining(turn),left);
  }
  const t3=turn;
  check('Q5 searched',t3.intent,'SEARCH_VEHICLES');check('Q5 has cards',t3.cards.length>=1,true);
  check('Q5 finishes after return date',fieldTurns,1);
  check('Q5 no missing fields',t3.missing,[]);
  check('Q5 no next field',t3.criteria.askedField,null);
  check('Q5 trip as asked',[t3.criteria.pickupDate,t3.criteria.returnDate,t3.criteria.pickupBranchId,t3.criteria.returnBranchId,t3.criteria.passengers,t3.criteria.budgetVndTotal],[dates[0].iso,dates[1].iso,'dn','dn',null,null]);
  check('Q5 totals from backend',t3.cards.every(c=>Number.isSafeInteger(c.total)&&c.total>0&&c.total===c.rentalTotal+c.oneWayFee),true);
  await dialog().locator('.assistant-chat-cards article').first().waitFor();
  check('Cards rendered',await dialog().locator('.assistant-chat-cards article').count(),t3.cards.length);
  for(const width of [1280,1440]){
   await page.setViewportSize({width,height:1000});
   check('No horizontal overflow '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   check('Panel inside viewport '+width,await dialog().evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0;}),true);
   check('Cards inside panel '+width,await dialog().evaluate(el=>{const p=el.getBoundingClientRect();return[...el.querySelectorAll('.assistant-chat-cards article')].every(a=>{const r=a.getBoundingClientRect();return r.left>=p.left&&r.right<=p.right;});}),true);
   await dialog().locator('.assistant-chat-cards').last().scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(out,'chat-cards-'+width+'.png')});
  }
  await dialog().locator('.assistant-chat-cards article a').first().click();
  await page.waitForURL(u=>u.pathname.startsWith('/vehicles/'));const detail=new URL(page.url());
  check('Xem xe vehicle',detail.pathname,'/vehicles/'+t3.cards[0].vehicleId);
  check('Xem xe start',detail.searchParams.get('start'),dates[0].iso);check('Xem xe end',detail.searchParams.get('end'),dates[1].iso);
  check('Xem xe branches',[detail.searchParams.get('pickupBranchId'),detail.searchParams.get('returnBranchId')],['dn','dn']);
  // P2-M2.5 (G8): the advised vehicle carries the trip into the price check, and the quote is the backend's.
  if(await dialog().count()>0)await dialog().getByRole('button',{name:'Đóng trợ lý',exact:true}).click();
  await page.getByRole('link',{name:'Kiểm tra giá & lịch',exact:true}).click();
  await page.waitForURL(u=>u.pathname==='/user/bookings/new');const form=new URL(page.url());
  check('Báo giá form vehicle',form.searchParams.get('vehicleId'),t3.cards[0].vehicleId);
  check('Báo giá form keeps the trip',[form.searchParams.get('start'),form.searchParams.get('end'),form.searchParams.get('pickupBranchId'),form.searchParams.get('returnBranchId')],[dates[0].iso,dates[1].iso,'dn','dn']);
  const quoteButton=()=>page.getByRole('button',{name:'Kiểm tra lịch & báo giá',exact:true});
  const quoteOnce=async()=>{const r=page.waitForResponse(x=>x.request().method()==='POST'&&x.url().endsWith('/bookings/quote'));await quoteButton().click();return r;};
  // Negative: the seeded customer has no driving licence on a fresh schema, so the backend refuses the quote.
  const refused=await quoteOnce();const refusedBody=await refused.json();
  check('Báo giá without GPLX is refused',refused.status(),400);
  await page.getByRole('link',{name:'Cập nhật giấy phép lái xe',exact:true}).waitFor();
  check('Báo giá refusal points to the GPLX profile',await page.getByRole('link',{name:'Cập nhật giấy phép lái xe',exact:true}).count(),1);
  timings.push({label:'quote without GPLX',status:refused.status(),message:refusedBody.message});
  // The customer declares a licence (fixture data through the API, as the booking proof does), then asks again.
  const jwt=await page.evaluate(()=>localStorage.getItem('kdrive.jwt'));
  const licence=await page.request.put(api+'/me/license',{headers:{Authorization:'Bearer '+jwt},data:{licenseNumber:'G8-FIXTURE-123',scheme:'VN_2025',licenseClass:'B',expiresOn:'2030-12-31',automaticOnly:false,version:0}});
  check('Fixture GPLX declared',licence.status(),200);
  const qr=await quoteOnce();const quote=await qr.json();const sentQuote=qr.request().postDataJSON();
  check('Báo giá HTTP 200',qr.status(),200);
  check('Báo giá is for the advised vehicle',sentQuote.vehicleId,t3.cards[0].vehicleId);
  check('Báo giá total is a positive whole VND amount',Number.isInteger(quote.total)&&quote.total>0,true);
  const quotePanel=page.getByRole('region',{name:'Báo giá chuyến đi'});await quotePanel.waitFor();
  check('Báo giá shows the backend total',(await quotePanel.innerText()).replace(/\D/g,'').includes(String(quote.total)),true);
  check('Báo giá creates no booking (negative: the quote is read-only)',otherWrites,[]);
  await page.screenshot({path:path.join(out,'chat-quote-1440.png'),fullPage:true});
  timings.push({label:'quote',ms:null,total:quote.total,rentalDays:quote.rentalDays});
  if(await dialog().count()===0)await launcher().click();
  check('Conversation kept across SPA navigation',await dialog().locator('.assistant-chat-cards article').count(),t3.cards.length);

  // D3: "Tìm chuyến mới" clears the criteria only; the conversation and its cards stay.
  await dialog().getByRole('button',{name:'Tìm chuyến mới',exact:true}).click();
  check('Tìm chuyến mới hidden once cleared',await dialog().getByRole('button',{name:'Tìm chuyến mới',exact:true}).count(),0);
  const faq=await ask('Q6 question after new trip','Hủy đơn có được hoàn tiền không?');
  const sent6=chatBodies[chatBodies.length-1];
  check('Q6 sends no criteria',sent6.criteria==null,true);
  check('Q6 keeps the conversation',await dialog().locator('.assistant-chat-cards article').count(),t3.cards.length);
  check('Q6 not a search',['SEARCH_VEHICLES','ASK_MISSING'].includes(faq.intent),false);
  check('Q6 uses one question',remaining(faq),left-1);left=remaining(faq);
  check('One question left for the logout check',left,1);
  check('Last-question notice',await dialog().locator('.assistant-quota').innerText(),'Còn 1/6 lượt hỏi AI hôm nay. Đây là lượt cuối; sau đó bạn vẫn tìm xe được ở trang Tìm xe.');

  // The last question, then log out while it is being answered.
  await input().fill('Xe có bảo hiểm không?');await input().press('Enter');
  await dialog().getByText('Đang trả lời',{exact:false}).waitFor();
  await logout();check('Logout removes assistant',await launcher().count(),0);
  await page.waitForTimeout(70000); // let the backend finish the abandoned question
  await login();const reload=page.waitForResponse(r=>r.url().endsWith('/api/v1/ai/quota'));await launcher().click();
  const q=await (await reload).json();
  check('New session has no old messages',await dialog().locator('.assistant-bubble-user').count(),0);
  let path6='answered-after-logout';
  if(q.remaining===1){path6='not-counted';await ask('Q7 last question (retry)','Xe có bảo hiểm không?');}
  else check('Quota used up by the abandoned answer',q.remaining,0);
  await dialog().locator('.assistant-quota-empty').waitFor();
  const notice=await dialog().locator('.assistant-quota-empty').innerText();
  check('Limit notice has sample hotline',notice.includes('10008888 (số mẫu dùng cho bản demo)'),true);
  check('M2-F5 limit notice names no form',/biểu mẫu/.test(notice),false);
  check('M2-F5 limit notice points to Tìm xe',notice.includes('trang Tìm xe'),true);
  check('M2-F5 Tìm xe link is there',await dialog().locator('a[href="/vehicles"]').count()>0,true);
  check('Input locked',await input().isDisabled(),true);
  await page.screenshot({path:path.join(out,'chat-limit-1440.png')});
  const token=await page.evaluate(()=>localStorage.getItem('kdrive.jwt'));
  // Straight to the backend (no browser CORS): the server itself must refuse, whatever the UI shows.
  const raw=await page.request.post(api+'/ai/chat',{headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},data:{message:'Còn lượt không?'}});
  const direct={status:raw.status(),code:(await raw.json()).code};
  check('Server refuses the 7th question',direct,{status:429,code:'AI_DAILY_LIMIT'});
  // Decision #3: a chosen approved entry is answered at 0 without the model and without the allowance.
  const chosen=await page.request.post(api+'/ai/chat',{headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},data:{message:'Đơn chờ xác nhận được giữ bao lâu?',choice:'K-B04'}});
  const chosenBody=await chosen.json();
  check('D3 chosen entry answered at 0',{status:chosen.status(),intent:chosenBody.intent,source:chosenBody.citations?.[0]?.id,remaining:chosenBody.quota?.remaining},{status:200,intent:'ANSWER',source:'K-B04',remaining:0});
  // TS7 uses a separate verified fixture USER: three charged turns at most, never borrowing
  // the exhausted main account's allowance. Same register/dev-log verification flow as the QR proof.
  {
   const email=`rt.r0.chat.${require('node:crypto').randomUUID()}@example.test`;
   const logStart=fs.readFileSync(path.join(out,'backend.log'),'utf8').length;
   const registration=await page.request.post(api+'/auth/register',{data:{email,fullName:'Khách thử chat R0',password:'R0-'+require('node:crypto').randomBytes(12).toString('hex')}});
   check('TS7 fixture registration',registration.status(),201);
   const headers={Authorization:'Bearer '+(await registration.json()).token};
   let otp=null;
   for(let i=0;i<50&&!otp;i++){
    const entries=[...fs.readFileSync(path.join(out,'backend.log'),'utf8').slice(logStart).matchAll(/OTP email chỉ thử nghiệm \(dev-log\), recipient=(\S+) code=(\d{6})/g)];
    otp=entries.filter(e=>e[1]===email[0]+'***'+email.slice(email.indexOf('@'))).at(-1)?.[2];
    if(!otp)await new Promise(resolve=>setTimeout(resolve,200));
   }
   assert.ok(otp,'TS7 fixture OTP missing (code withheld)');
   check('TS7 fixture verified',(await page.request.post(api+'/auth/email/verify',{headers,data:{code:otp}})).status(),200);
   const quotaResponse=await page.request.get(api+'/ai/quota',{headers});
   check('TS7 initial quota HTTP',quotaResponse.status(),200);
   const initialQuota=await quotaResponse.json();
   check('TS7 fresh allowance',[initialQuota.used,initialQuota.remaining],[0,6]);
   let used=0;
   async function fixtureAsk(label,message){
    check(label+' within six-turn allowance',used<6,true);
    await pace();const start=Date.now();
    const response=await page.request.post(api+'/ai/chat',{headers,data:{message},timeout:ANSWER_TIMEOUT});
    check(label+' HTTP',response.status(),200);
    const body=await response.json();used++;
    check(label+' quota',[body.quota.used,body.quota.remaining],[used,6-used]);
    timings.push({label,ms:Date.now()-start,intent:body.intent,used,remaining:body.quota.remaining});
    return body;
   }
   const prices=await fixtureAsk('TS7 budget only','Tôi có 3 triệu');
   check('TS7 budget returns catalog',prices.intent,'SEARCH_VEHICLES');
   check('TS7 only three required fields missing',prices.missing,['pickupDate','returnDate','pickupBranchId']);
   check('TS7 budget not invented',[prices.criteria.budgetVndTotal,prices.criteria.budgetPeriod,prices.criteria.passengers],[3000000,'TOTAL',null]);
   check('TS7 no invented trip',[prices.criteria.pickupDate,prices.criteria.returnDate,prices.criteria.pickupBranchId,prices.criteria.returnBranchId],[null,null,null,null]);
   check('TS7 actual catalog cards present',prices.cards.length>0,true);
   for(const card of prices.cards){
    const vehicleResponse=await page.request.get(api+'/vehicles/'+encodeURIComponent(card.vehicleId),{headers});
    check('TS7 catalog vehicle read '+card.vehicleId,vehicleResponse.status(),200);
    const vehicle=await vehicleResponse.json();
    check('TS7 catalog price from vehicle '+card.vehicleId,[card.vehicleName,card.dailyPrice,card.total,card.rentalTotal,card.oneWayFee,card.reasonCodes],[vehicle.name,vehicle.dailyPrice,vehicle.dailyPrice,vehicle.dailyPrice,0,['CATALOG_PRICE']]);
    check('TS7 catalog affordability '+card.vehicleId,card.dailyPrice>0&&card.dailyPrice<=3000000&&card.affordableDays===Math.floor(3000000/card.dailyPrice),true);
   }
   const trip='Tìm xe nhận và trả tại '+DN+' từ '+dates[0].vn+' đến '+dates[1].vn;
   const budget=await fixtureAsk('TS7 trip budget',trip+', tổng ngân sách 3 triệu.');
   check('TS7 budget trip searched',[budget.intent,budget.missing],['SEARCH_VEHICLES',[]]);
   check('TS7 explicit total budget',[budget.criteria.budgetVndTotal,budget.criteria.budgetPeriod],[3000000,'TOTAL']);
   check('TS7 budget trip kept',[budget.criteria.pickupDate,budget.criteria.returnDate,budget.criteria.pickupBranchId,budget.criteria.returnBranchId,budget.criteria.passengers],[dates[0].iso,dates[1].iso,'dn','dn',null]);
   check('TS7 budget trip has cards',budget.cards.length>0,true);
   check('TS7 budget totals and reason codes',budget.cards.every(c=>Number.isSafeInteger(c.total)&&c.total>0&&c.total<=3000000&&c.oneWayFee===0&&c.total===c.rentalTotal+c.oneWayFee&&c.reasonCodes.includes('WITHIN_TOTAL_BUDGET')),true);
   const empty=await fixtureAsk('TS7 no seats',trip+', 9 người.');
   check('TS7 no seats criteria',[empty.criteria.pickupDate,empty.criteria.returnDate,empty.criteria.pickupBranchId,empty.criteria.returnBranchId,empty.criteria.passengers,empty.criteria.budgetVndTotal],[dates[0].iso,dates[1].iso,'dn','dn',9,null]);
   check('TS7 empty search',[empty.intent,empty.cards,empty.missing],['SEARCH_VEHICLES',[],[]]);
   // ChatController has no top-level reason code for empty results. This prefix is composed
   // by RecommendationService.recommendChat, not the model (AiChatSearchHttpTest TS7).
   check('TS7 backend explains insufficient seats',empty.reply.startsWith('Xe trống không đủ chỗ cho 9 người.'),true);
   check('TS7 three of six turns used',used,3);
   check('Main account allowance remains exhausted',(await (await page.request.get(api+'/ai/quota',{headers:{Authorization:'Bearer '+token}})).json()).remaining,0);
  }
  check('No other data writes',otherWrites,[]);
  check('No runtime errors',errors,[]);
  timings.push({label:'question 6 path',path:path6});
 }finally{
  await browser.close();
  fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
  fs.writeFileSync(path.join(out,'chat-timings.json'),JSON.stringify(timings,null,2));
  fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({errors,consoleErrors},null,2));
 }
 console.log('PASS chat '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
