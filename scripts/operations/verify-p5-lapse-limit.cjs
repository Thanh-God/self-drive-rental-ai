// P5-BROWSER (12/12/2026): real browser/API/MySQL proof of P5-LAPSE-LIMIT through run-browser.py --qr-manual on the
// guarded C14 browser schema. Two approved, unreported deposit holds of one customer lapse within 24 hours: that
// customer cannot quote or request any car until the older lapse leaves the window (time rounded up to the minute);
// a hold Staff never approved does not count, and another customer is not affected. Lapse times are set by SQL on the
// isolated schema only (no waiting two hours); every request goes through the real backend, no API mocks.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {chromium}=require(process.env.C11_PLAYWRIGHT);
const out=process.env.C11_EVIDENCE,origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1';
const fixture=JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE,'fixture.json')));
const config=fs.readFileSync(path.join(out,'application.private.properties'),'utf8');
assert(config.includes('app.deposit-method=DEMO_QR_MANUAL'));
const dbPassword=config.match(/^spring.datasource.password=(.*)$/m)[1];
const accountPassword=config.match(/^app.seed-password=(.*)$/m)[1];
const schema=config.match(/jdbc:mysql:\/\/127.0.0.1:33676\/([^?]+)/)[1];
assert.match(schema,/^kdrive_c14_browser_[a-f0-9]+$/);assert.equal(fixture.port,33676);
const checks=[],errors=[],consoleErrors=[];
function check(name,actual,expected=true){let pass=false;try{assert.deepEqual(actual,expected,name);pass=true;}finally{checks.push({name,actual,expected,pass});}}
function sql(q){try{return cp.execFileSync('docker',['exec','-e','MYSQL_PWD='+dbPassword,fixture.name,'mysql','--default-character-set=utf8mb4','-uroot','-N','--raw',schema,'-e',q],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();}catch{throw Error('Isolated SQL failed; private details withheld');}}
async function http(method,url,body,token,expected){
 const r=await fetch(api+url,{signal:AbortSignal.timeout(30000),method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const text=await r.text();if(expected!==undefined)assert.equal(r.status,expected,method+' '+url+' '+text.slice(0,200));
 return {status:r.status,body:text?JSON.parse(text):null,text};
}
const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const day=n=>new Date(Date.parse(today+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
// MySQL DATETIME in UTC, with whole seconds so the rounding up to the next minute is visible.
const mysqlUtc=ms=>new Date(ms).toISOString().slice(0,19).replace('T',' ');
// Approved wording, BookingService.ensureNotPausedForLapses; the time is the end of the pause rounded up, Vietnam time.
const vnMinute=ms=>{const t=Math.ceil(ms/60000)*60000,d=new Date(t+7*3600000),p=n=>String(n).padStart(2,'0');
 return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}/${d.getUTCFullYear()}`;};
const paused=at=>`Bạn đã để quá hạn đóng cọc 2 lần trong 24 giờ qua nên tạm thời chưa thể gửi yêu cầu thuê mới. Bạn có thể đặt lại sau ${at}.`;
async function main(){
 let browser;
 try{
  check('fresh fixture has no bookings',sql('SELECT COUNT(*) FROM bookings'),'0');
  // A second customer, synthetic and only in this schema (same pattern as the P1 proof).
  sql("INSERT INTO users(id,email,password_hash,full_name,role,status,token_version,version,email_verification_required) SELECT 'p5-customer-b','customer.b@example.test',password_hash,'Khách B mẫu','USER','ACTIVE',0,0,false FROM users WHERE id='demo-user'");
  sql("UPDATE vehicles SET current_branch_id='dn',status='ACTIVE' WHERE id IN ('v1','v3')");
  const a=(await http('POST','/auth/login',{email:'user@example.test',password:accountPassword},null,200)).body.token;
  const b=(await http('POST','/auth/login',{email:'customer.b@example.test',password:accountPassword},null,200)).body.token;
  const staff=(await http('POST','/auth/login',{email:'staff.dn@example.test',password:accountPassword},null,200)).body.token;
  browser=await chromium.launch({headless:true});
  const blank=await browser.newPage({viewport:{width:320,height:200}});await blank.setContent('<body style="background:#e8f0ff;font:20px sans-serif">P5 synthetic licence</body>');const image=await blank.screenshot();await blank.close();
  // A quote needs a declared licence with both photo sides (synthetic PNG only), for both customers.
  for(const [label,token] of [['A',a],['B',b]]){
   const licence=await http('PUT','/me/license',{licenseNumber:'P5-FIXTURE-'+label,scheme:'VN_2025',licenseClass:'B',expiresOn:'2030-12-31',automaticOnly:false,version:0},token);
   check('Licence '+label,licence.status,200);
   const form=new FormData();form.append('version',String(licence.body.version));for(const side of ['front','back'])form.append(side,new Blob([image],{type:'image/png'}),side+'.png');
   check('Synthetic licence photos '+label,(await fetch(api+'/me/license/photos',{method:'PUT',headers:{authorization:'Bearer '+token},body:form})).status,200);
  }

  const trip=(vehicleId,from,to)=>({vehicleId,pickupBranchId:'dn',returnBranchId:'dn',pickupDate:day(from),returnDate:day(to)});
  async function book(token,input){const q=(await http('POST','/bookings/quote',input,token,200)).body;return (await http('POST','/bookings',{...input,expectedTotal:q.total},token,201)).body;}
  let reviewed=false;
  async function approve(booking){
   // The licence photos are reviewed once by the pickup Staff; the review belongs to the licence version.
   if(!reviewed){
    const lic=(await http('GET','/me/license',null,a,200)).body;
    check('Pickup Staff reviews photos',(await http('POST','/bookings/'+booking.id+'/license-photo-review',{version:lic.version,approve:true,reason:'P5 synthetic photos checked'},staff)).status,200);
    reviewed=true;
   }
   const version=(await http('GET','/bookings/'+booking.id,null,staff,200)).body.booking.version;
   const approved=(await http('POST','/bookings/'+booking.id+'/deposit/approve',{expectedVersion:version},staff,200)).body;
   check('Deposit approved, still PENDING '+booking.id.slice(0,8),[approved.status,approved.deposit.approvedAt!=null],['PENDING',true]);
  }
  const lapse=(id,ms)=>sql(`UPDATE bookings SET expires_at='${mysqlUtc(ms)}' WHERE id='${id}'`);
  const now=Date.now(),sec=s=>Math.floor(now/60000)*60000+s*1000;

  // 1) An approved hold lapses unreported (older lapse: about 30 minutes ago, at second 20 of its minute).
  const first=await book(a,trip('v1',3,5));check('Hold 1 deposit required',first.deposit.required,true);
  await approve(first);const firstLapse=sec(20)-30*60000;lapse(first.id,firstLapse);
  check('Hold 1 reads as expired',(await http('GET','/bookings/'+first.id,null,a,200)).body.booking.status,'EXPIRED');
  // 2) A hold Staff never approved lapses too: it must not count.
  const unapproved=await book(a,trip('v3',8,10));lapse(unapproved.id,sec(0)-20*60000);
  check('Hold 2 never approved',sql(`SELECT deposit_approved_at IS NULL FROM bookings WHERE id='${unapproved.id}'`),'1');

  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&!/409|Conflict/.test(m.text()))consoleErrors.push(m.text());});
  await page.goto(origin+'/login');
  await page.getByLabel('Email',{exact:true}).fill('user@example.test');
  await page.getByLabel('Mật khẩu',{exact:true}).fill(accountPassword);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.waitForURL(u=>u.pathname!=='/login');
  async function quoteInUi(vehicleId,from,to){
   await page.goto(origin+'/user/bookings/new?'+new URLSearchParams({vehicleId,start:day(from),end:day(to),pickupBranchId:'dn',returnBranchId:'dn'}));
   const f=page.getByRole('form',{name:'Chuyến đi thuê xe',exact:true});
   await f.getByLabel('Ngày nhận (giờ Việt Nam)',{exact:true}).waitFor();
   const quoted=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/bookings/quote'));
   await f.getByRole('button',{name:'Kiểm tra lịch & báo giá',exact:true}).click();
   const r=await quoted;return {status:r.status(),text:await r.text()};
  }
  const oneApproved=await quoteInUi('v3',16,18);
  check('One approved lapse plus one unapproved: quote 200',oneApproved.status,200);
  const validTotal=JSON.parse(oneApproved.text).total;check('Valid total read from the quote',Number.isInteger(validTotal)&&validTotal>0,true);

  // 3) A second approved hold lapses (about 10 minutes ago): two in 24 hours, so every car is paused.
  const second=await book(a,trip('v1',20,22));
  await approve(second);lapse(second.id,sec(45)-10*60000);
  // Independent of the helper above: the stored lapse time read back from MySQL ends in second 20, so the reopening
  // time is that minute plus one, 24 hours later.
  const stored=sql(`SELECT DATE_FORMAT(expires_at + INTERVAL 24 HOUR + INTERVAL 7 HOUR,'%Y-%m-%d %H:%i:%s') FROM bookings WHERE id='${first.id}'`);
  check('Stored older lapse ends in second 20',stored.slice(17,19),'20');
  const [ymd,hms]=stored.split(' '),[yy,mo,dd]=ymd.split('-'),[hh,mi]=hms.split(':').map(Number);
  const up=new Date(Date.UTC(+yy,+mo-1,+dd,hh,mi+1)),pad=n=>String(n).padStart(2,'0');
  const expected=paused(`${pad(up.getUTCHours())}:${pad(up.getUTCMinutes())} ${pad(up.getUTCDate())}/${pad(up.getUTCMonth()+1)}/${up.getUTCFullYear()}`);
  check('Readback time equals the helper time',expected,paused(vnMinute(firstLapse+24*3600000)));
  for(const [vehicleId,from,to] of [['v3',16,18],['v1',25,27]]){
   const blocked=await quoteInUi(vehicleId,from,to);
   check(`Paused quote ${vehicleId} HTTP 409`,blocked.status,409);
   check(`Paused quote ${vehicleId} message`,JSON.parse(blocked.text).message,expected);
   check(`Paused ${vehicleId} message visible`,await page.getByText(expected,{exact:true}).isVisible(),true);
  }
  await page.screenshot({path:path.join(out,'p5-paused-1440.png'),fullPage:true});
  const writes=()=>sql("SELECT CONCAT((SELECT COUNT(*) FROM bookings WHERE user_id='demo-user'),':',(SELECT COUNT(*) FROM booking_status_history))");
  const writesBefore=writes();
  const create=await http('POST','/bookings',{...trip('v3',16,18),expectedTotal:validTotal},a);
  check('Paused request with a valid total HTTP 409',[create.status,create.body?.message],[409,expected]);
  check('Paused request wrote no booking and no history',writes(),writesBefore);
  const other=await http('POST','/bookings/quote',trip('v3',16,18),b);
  check('Another customer is not paused',[other.status,other.body?.message??null],[200,null]);

  // 4) The older lapse leaves the 24-hour window: the customer can quote and request again through the UI.
  lapse(first.id,now-25*3600000);
  const reopened=await quoteInUi('v3',16,18);
  check('After the window quote 200',reopened.status,200);
  await page.getByLabel('Tôi xác nhận thời gian, chi nhánh và tổng báo giá.',{exact:true}).check();
  const policy=page.getByLabel(/chính sách trả xe/i);if(await policy.count())await policy.first().check();
  const created=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/bookings'));
  await page.getByRole('button',{name:'Gửi yêu cầu thuê',exact:true}).click();
  const createdResponse=await created;check('Request after the window 201',createdResponse.status(),201);
  const fresh=await createdResponse.json();await page.waitForURL('**/user/bookings/'+fresh.id);
  check('New request stored for the customer',sql(`SELECT CONCAT(user_id,':',status) FROM bookings WHERE id='${fresh.id}'`),'demo-user:PENDING');
  await page.screenshot({path:path.join(out,'p5-reopened-1440.png'),fullPage:true});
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
 console.log('PASS P5 lapse limit '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
