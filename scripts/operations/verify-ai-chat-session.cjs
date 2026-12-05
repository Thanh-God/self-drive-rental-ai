// K5d desktop proof of the chat search session (K2-L12 behaviour): real JAR + Vite + MySQL (c14 runner) + Gemini chat (RM-QWEN: local Qwen removed).
// No response mocking. Run only through run-browser.py --ai-chat. Every question is asked once; assertions and timings
// are written to the evidence folder even when a check fails.
// Covered: a policy question inside a search keeps the session (Q3/Q4), changing only the pickup day keeps the other
// criteria (K3/L12), a stop message clears the session for free (Q5), a how-to question is not refused as a request to
// act (Q1/L6), and selling a 7-seat car on a date is not a search (L1).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',PASSWORD='BranchBookingTestOnly123!',DN='Đà Nẵng · mẫu';
const ANSWER_TIMEOUT=90000,SEARCH=['SEARCH_VEHICLES','ASK_MISSING'];

async function main(){
 const checks=[],timings=[],errors=[],consoleErrors=[],chatBodies=[],otherWrites=[],failed=[];
 // Each check is recorded; a failed one does not stop the later steps, and the proof still fails at the end.
 const check=(name,actual,expected=true)=>{let pass=true;try{assert.deepEqual(actual,expected,name);}catch{pass=false;failed.push(name);}checks.push({name,actual,expected,pass});};
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  page.on('request',r=>{
   if(r.method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'))chatBodies.push(r.postDataJSON());
   else if(['POST','PUT','PATCH','DELETE'].includes(r.method())&&!r.url().includes('/auth/'))otherWrites.push(r.method()+' '+new URL(r.url()).pathname);
  });
  const launcher=()=>page.getByRole('button',{name:'Mở Trợ lý KDrive',exact:true}),dialog=()=>page.getByRole('dialog',{name:'Trợ lý KDrive'});
  const input=()=>dialog().getByLabel('Câu hỏi cho trợ lý',{exact:true});
  const newTrip=()=>dialog().getByRole('button',{name:'Tìm chuyến mới',exact:true});
  async function ask(label,text){
   const before=await dialog().locator('.assistant-bubble-bot').count();
   const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/ai/chat'),{timeout:ANSWER_TIMEOUT});
   await input().fill(text);const t=Date.now();await input().press('Enter');
   const r=await response;const body=await r.json();
   timings.push({label,status:r.status(),ms:Date.now()-t,intent:body.intent,remaining:body.quota&&body.quota.remaining});
   check(label+' HTTP 200',r.status(),200);
   await page.waitForFunction(n=>document.querySelectorAll('.assistant-bubble-bot').length>n,before,{timeout:ANSWER_TIMEOUT});
   await dialog().getByText('Đang trả lời',{exact:false}).waitFor({state:'detached',timeout:ANSWER_TIMEOUT});
   return {body,sent:chatBodies[chatBodies.length-1]};
  }
  const remaining=b=>b&&b.quota?b.quota.remaining:null;
  const trip=c=>c&&{pickupDate:c.pickupDate,returnDate:c.returnDate,pickupBranchId:c.pickupBranchId,passengers:c.passengers};
  const dates=await page.evaluate(()=>{const d=n=>{const x=new Date(Date.now()+7*3600000+n*86400000);return{iso:x.toISOString().slice(0,10),vn:x.toISOString().slice(8,10)+'/'+x.toISOString().slice(5,7)+'/'+x.toISOString().slice(0,4)};};return[d(10),d(13),d(11)];});

  await page.goto(origin+'/login');await page.getByLabel('Email',{exact:true}).fill('user@example.test');
  await page.getByLabel('Mật khẩu',{exact:true}).fill(PASSWORD);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(u=>u.pathname!=='/login');await launcher().click();
  await dialog().getByText('Chào bạn, mình là Trợ lý KDrive',{exact:false}).waitFor();
  check('Starts with 6 questions',await dialog().locator('.assistant-quota').innerText(),'Còn 6/6 lượt hỏi AI hôm nay.');

  // S1: a search with people, pickup branch and both days.
  const s1=await ask('S1 search','Mình muốn thuê xe tự lái cho 5 người, nhận tại '+DN+' ngày '+dates[0].vn+', trả ngày '+dates[1].vn+'.');
  check('S1 is a search',SEARCH.includes(s1.body.intent),true);
  check('S1 criteria read',trip(s1.body.criteria),{pickupDate:dates[0].iso,returnDate:dates[1].iso,pickupBranchId:'dn',passengers:5});
  check('S1 one question',remaining(s1.body),5);
  let left=remaining(s1.body);
  if(s1.body.intent==='ASK_MISSING')check('S1 Tìm chuyến mới offered',await newTrip().isVisible(),true);

  // S2 (Q3/Q4): a policy question inside the search is not a search and the session comes back unchanged.
  const s2=await ask('S2 policy inside the search','Cọc giữ chỗ tính thế nào?');
  check('S2 sent the session',trip(s2.sent.criteria),trip(s1.body.criteria));
  check('S2 not a search',SEARCH.includes(s2.body.intent),false);
  check('S2 not refused',s2.body.intent==='OUT_OF_SCOPE',false);
  check('S2 no cards',s2.body.cards.length,0);
  check('S2 session returned as sent',s2.body.criteria,s2.sent.criteria);
  check('S2 Tìm chuyến mới still offered',await newTrip().isVisible(),true);
  await page.screenshot({path:path.join(out,'session-policy-1440.png')});
  left=remaining(s2.body);

  // S3 (K3/L12): changing only the pickup day keeps the people, the return day and the pickup branch.
  const s3=await ask('S3 change pickup day','Đổi ngày nhận sang '+dates[2].vn+' nhé.');
  check('S3 browser kept the session after the policy answer',trip(s3.sent.criteria),trip(s1.body.criteria));
  check('S3 still a search',SEARCH.includes(s3.body.intent),true);
  check('S3 only the pickup day changed',trip(s3.body.criteria),{pickupDate:dates[2].iso,returnDate:dates[1].iso,pickupBranchId:'dn',passengers:5});
  left=remaining(s3.body);

  // S4 (Q5): a stop message clears the session, without the model and without the allowance.
  const s4=await ask('S4 stop','Thôi, mình không tìm xe nữa.');
  // A reply without criteria does not clear the session the browser holds (contract), so the S3 sent criteria stand in.
  check('S4 sent the session',trip(s4.sent.criteria),trip(s3.body.criteria||s3.sent.criteria));
  check('S4 not a search',SEARCH.includes(s4.body.intent),false);
  check('S4 criteria all null',!!s4.body.criteria&&Object.values(s4.body.criteria).every(v=>v===null),true);
  check('S4 no cards',s4.body.cards.length,0);
  check('S4 free',remaining(s4.body),left);
  check('S4 Tìm chuyến mới gone',await newTrip().count(),0);
  await page.screenshot({path:path.join(out,'session-stopped-1440.png')});

  // S5 (Q1/L6): after the stop the browser sends no criteria; a how-to question goes to the model, not refused.
  const s5=await ask('S5 how-to question','Giải thích cách hủy đơn giúp mình với.');
  check('S5 browser dropped the session',s5.sent.criteria==null,true);
  check('S5 answered, not refused',s5.body.intent,'ANSWER');
  check('S5 not a search',s5.body.criteria,null);
  check('S5 one question',remaining(s5.body),left-1);left=remaining(s5.body);

  // S6 (L1): selling a 7-seat car on a date is not a search.
  const s6=await ask('S6 selling a car','Mình muốn bán chiếc xe 7 chỗ của mình vào ngày '+dates[0].vn+'.');
  check('S6 not a search',SEARCH.includes(s6.body.intent),false);
  check('S6 no criteria',s6.body.criteria,null);
  check('S6 no cards',s6.body.cards.length,0);

  check('No data writes',otherWrites,[]);
  check('No runtime errors',errors,[]);
 }finally{
  await browser.close();
  fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
  fs.writeFileSync(path.join(out,'chat-timings.json'),JSON.stringify(timings,null,2));
  fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({errors,consoleErrors},null,2));
 }
 assert.deepEqual(failed,[],'failed checks');
 console.log('PASS chat session '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
