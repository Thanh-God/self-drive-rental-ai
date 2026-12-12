// P1-HOLD-NOTICE (12/12/2026): real browser/API/MySQL proof through run-browser.py on the guarded C14 browser schema.
// Customer A holds a car with an unpaid PENDING request; customer B sees the temporary-hold notice (no details of A),
// gets the car once A's hold lapses, and sees the generic overlap message for a confirmed booking. No API mocks.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {chromium}=require(process.env.C11_PLAYWRIGHT);
const out=process.env.C11_EVIDENCE,origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1';
const fixture=JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE,'fixture.json')));
const config=fs.readFileSync(path.join(out,'application.private.properties'),'utf8');
const dbPassword=config.match(/^spring.datasource.password=(.*)$/m)[1];
const accountPassword=config.match(/^app.seed-password=(.*)$/m)[1];
const schema=config.match(/jdbc:mysql:\/\/127.0.0.1:33676\/([^?]+)/)[1];
assert.match(schema,/^kdrive_c14_browser_[a-f0-9]+$/);assert.equal(fixture.port,33676);
const HOLD='Xe đang được giữ tạm cho một yêu cầu khác trong thời gian này. Lượt giữ có thể hết hạn trong tối đa 2 giờ; bạn có thể thử lại sau hoặc chọn xe khác.';
const GENERIC='Xe đã có đơn trùng khoảng thuê.';
const checks=[],errors=[],consoleErrors=[];
function check(name,actual,expected=true){let pass=false;try{assert.deepEqual(actual,expected,name);pass=true;}finally{checks.push({name,actual,expected,pass});}}
function sql(q){try{return cp.execFileSync('docker',['exec','-e','MYSQL_PWD='+dbPassword,fixture.name,'mysql','--default-character-set=utf8mb4','-uroot','-N','--raw',schema,'-e',q],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();}catch{throw Error('Isolated SQL failed; private details withheld');}}
async function http(method,url,body,token,expected){
 const r=await fetch(api+url,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const text=await r.text();if(expected!==undefined)assert.equal(r.status,expected,method+' '+url+' '+text.slice(0,200));
 return {status:r.status,body:text?JSON.parse(text):null,text};
}
const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const day=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
async function main(){
 let browser;
 try{
  check('fresh fixture has no bookings',sql('SELECT COUNT(*) FROM bookings'),'0');
  // A second customer, synthetic and only in this schema: same password hash as the seeded customer, email verified.
  sql("INSERT INTO users(id,email,password_hash,full_name,role,status,token_version,version,email_verification_required) SELECT 'p1-customer-b','customer.b@example.test',password_hash,'Khách B mẫu','USER','ACTIVE',0,0,false FROM users WHERE id='demo-user'");
  sql("UPDATE vehicles SET current_branch_id='dn',status='ACTIVE' WHERE id IN ('v1','v3')");
  const a=(await http('POST','/auth/login',{email:'user@example.test',password:accountPassword},null,200)).body.token;
  const b=(await http('POST','/auth/login',{email:'customer.b@example.test',password:accountPassword},null,200)).body.token;
  const staff=(await http('POST','/auth/login',{email:'staff.dn@example.test',password:accountPassword},null,200)).body.token;
  // A booking needs a licence with both photo sides (synthetic PNG only); confirmation needs the pickup Staff's review.
  browser=await chromium.launch({headless:true});
  const blank=await browser.newPage({viewport:{width:320,height:200}});await blank.setContent('<body style="background:#e8f0ff;font:20px sans-serif">P1 synthetic licence</body>');const image=await blank.screenshot();await blank.close();
  for(const [label,token] of [['A',a],['B',b]]){
   const licence=await http('PUT','/me/license',{licenseNumber:'P1-FIXTURE-'+label,scheme:'VN_2025',licenseClass:'B',expiresOn:'2030-12-31',automaticOnly:false,version:0},token);
   check('Licence '+label,licence.status,200);
   const form=new FormData();form.append('version',String(licence.body.version));for(const side of ['front','back'])form.append(side,new Blob([image],{type:'image/png'}),side+'.png');
   check('Synthetic licence photos '+label,(await fetch(api+'/me/license/photos',{method:'PUT',headers:{authorization:'Bearer '+token},body:form})).status,200);
  }
  const trip=(vehicleId,from,to)=>({vehicleId,pickupBranchId:'dn',returnBranchId:'dn',pickupDate:day(from),returnDate:day(to)});
  async function book(token,input){const q=(await http('POST','/bookings/quote',input,token,200)).body;return (await http('POST','/bookings',{...input,expectedTotal:q.total},token,201)).body;}
  const held=await book(a,trip('v1',3,5));
  check('A request is PENDING',held.status,'PENDING');
  const aName=sql(`SELECT customer_name FROM bookings WHERE id='${held.id}'`);

  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&!/409|Conflict/.test(m.text()))consoleErrors.push(m.text());});
  await page.goto(origin+'/login');
  await page.getByLabel('Email',{exact:true}).fill('customer.b@example.test');
  await page.getByLabel('Mật khẩu',{exact:true}).fill(accountPassword);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(u=>u.pathname!=='/login');
  async function quoteInUi(vehicleId,from,to){
   await page.goto(origin+'/user/bookings/new?'+new URLSearchParams({vehicleId,start:day(from),end:day(to),pickupBranchId:'dn',returnBranchId:'dn'}));
   const form=page.getByRole('form',{name:'Chuyến đi thuê xe',exact:true});
   await form.getByLabel('Ngày nhận (giờ Việt Nam)',{exact:true}).waitFor();
   const quoted=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/bookings/quote'));
   await form.getByRole('button',{name:'Kiểm tra lịch & báo giá',exact:true}).click();
   const r=await quoted;return {status:r.status(),text:await r.text()};
  }
  const blocked=await quoteInUi('v1',3,5);
  check('B quote over A hold HTTP 409',blocked.status,409);
  check('B quote message is the hold notice',JSON.parse(blocked.text).message,HOLD);
  check('B sees the hold notice',await page.getByText(HOLD,{exact:true}).isVisible(),true);
  check('No details of A in the response',[held.id,aName,'demo-user',held.expiresAt].filter(x=>x&&blocked.text.includes(x)),[]);
  const pageText=await page.locator('body').innerText();
  check('Page shows no order id or name of A',[held.id,aName].filter(x=>x&&pageText.includes(x)),[]);
  await page.screenshot({path:path.join(out,'p1-hold-notice-1440.png'),fullPage:true});
  const search=(await http('GET','/vehicles/search?'+new URLSearchParams({pickupDate:day(3),returnDate:day(5),pickupBranchId:'dn',returnBranchId:'dn'}),null,b,200)).body;
  check('Search still hides the held car',search.items.every(i=>i.vehicle.id!=='v1'),true);
  check('B rejected request wrote nothing',sql("SELECT COUNT(*) FROM bookings WHERE user_id='p1-customer-b'"),'0');

  // A's hold lapses: B can now quote and book the same car and days through the UI.
  sql(`UPDATE bookings SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE id='${held.id}'`);
  const free=await quoteInUi('v1',3,5);
  check('After A hold lapses B quote is 200',free.status,200);
  await page.getByLabel('Tôi xác nhận thời gian, chi nhánh và tổng báo giá.',{exact:true}).check();
  const policy=page.getByLabel(/chính sách trả xe/i);if(await policy.count())await policy.first().check();
  const created=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/bookings'));
  await page.getByRole('button',{name:'Gửi yêu cầu thuê',exact:true}).click();
  const createdResponse=await created;check('B booking created',createdResponse.status(),201);
  const bBooking=await createdResponse.json();await page.waitForURL('**/user/bookings/'+bBooking.id);
  check('B booking stored for B',sql(`SELECT user_id FROM bookings WHERE id='${bBooking.id}'`),'p1-customer-b');
  check('A request reads as expired',(await http('GET','/bookings/'+held.id,null,a,200)).body.booking.status,'EXPIRED');

  // A confirmed booking of another customer keeps the generic message.
  const firm=await book(a,trip('v3',8,10));
  const licenceA=(await http('GET','/me/license',null,a,200)).body;
  check('Pickup Staff approves A photos',(await http('POST','/bookings/'+firm.id+'/license-photo-review',{version:licenceA.version,approve:true,reason:'P1 synthetic photos checked'},staff)).status,200);
  check('Staff confirms A',(await http('POST','/bookings/'+firm.id+'/actions',{next:'CONFIRMED',version:firm.version},staff,200)).body.status,'CONFIRMED');
  const taken=await quoteInUi('v3',8,10);
  check('B quote over confirmed booking HTTP 409',taken.status,409);
  check('Confirmed booking keeps generic message',JSON.parse(taken.text).message,GENERIC);
  check('B sees the generic message',await page.getByText(GENERIC,{exact:true}).isVisible(),true);
  await page.screenshot({path:path.join(out,'p1-confirmed-generic-1440.png'),fullPage:true});
 }catch(e){checks.push({name:'Proof completed',pass:false,error:e.message});throw e;}
 finally{
  try{if(browser)await browser.close();}
  finally{
   checks.push({name:'No page errors',actual:errors,expected:[],pass:errors.length===0});
   checks.push({name:'No console errors',actual:consoleErrors,expected:[],pass:consoleErrors.length===0});
   fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
  }
 }
 assert.ok(checks.every(c=>c.pass),'failed checks; see browser-assertions.json');
 console.log('PASS P1 hold notice '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
