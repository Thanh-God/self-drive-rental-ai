// TS1-E (27/11/2026): role routes on the real API and an isolated MySQL schema (c14-core runner only), desktop 1440x1000.
// The listed routes of each role open; the listed cross-role routes go to /unauthorized; guests go to /login and come back to a deep link in
// their own area (/user/... for USER, /staff or /admin for Staff/Admin), otherwise to their home; another customer's or
// another branch's booking does not leak; logout + Back, a token revoked by logout, a broken stored token and switching accounts in one browser end the old session.
// Expected behaviour: routes/AppRoutes.jsx + ProtectedRoute, utils/roles.js (destinationForRole), AuthContext session check,
// backend 404 for readers without access (EndpointAuthorizationMatrixTest), logout revokes the token (tokenVersion).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const base='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1',checks=[],pageErrors=[],consoleErrors=[],refusals=[];
let bookingId=null;
const f=JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE,'fixture.json'),'utf8'));
const config=fs.readFileSync(path.join(out,'application.private.properties'),'utf8');
const password=config.match(/^spring.datasource.password=(.*)$/m)[1],schema=config.match(/jdbc:mysql:\/\/[^/]+\/([^?]+)/)[1];
assert.equal(f.port,33676);assert.match(f.name,/^kltn-c14-core-/);assert.match(schema,/^kdrive_c14_browser_[a-f0-9]+$/);
const SEED='BranchBookingTestOnly123!',UNAUTHORIZED='Không có quyền truy cập',NOT_FOUND='Không tìm thấy trang';
// TS1-G F-G03: only the refusals this proof provokes on purpose are tolerated, by page, status and API path; any other
// 4xx/5xx response or console error fails the proof. {id} is the fixture booking.
const PROVOKED={'other':[[404,'/api/v1/bookings/{id}'],[404,'/api/v1/bookings/{id}/review']],'staff-hn':[[404,'/api/v1/bookings/{id}']],'broken':[[401,'/api/v1/auth/me']]};
// The page calls the API through the Vite proxy (base) and the proof calls it directly (api): both count.
const isApi=url=>[base,api].some(o=>url.startsWith(o))&&new URL(url).pathname.startsWith('/api/v1/');
const apiPath=url=>{const u=new URL(url);return bookingId?u.pathname.split(bookingId).join('{id}'):u.pathname;};
const provoked=(label,status,p)=>(PROVOKED[label]||[]).some(([s,q])=>s===status&&q===p);
function check(name,actual,expected){assert.deepEqual(actual,expected,name);checks.push({name,actual,expected});fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));}
function sql(q){try{return cp.execFileSync('docker',['exec','-e','MYSQL_PWD='+password,f.name,'mysql','-uroot','--default-character-set=utf8mb4','--batch','--raw','-N',schema,'-e',q],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();}catch{throw Error('Fixture SQL failed; private arguments omitted');}}
async function req(t,url,method='GET',body){const r=await fetch(api+url,{method,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const text=await r.text();return {status:r.status,body:text?JSON.parse(text):null};}
async function token(email){const r=await req(null,'/auth/login','POST',{email,password:SEED});assert.equal(r.status,200);return r.body.token;}
const viDate=n=>new Date(Date.now()+7*3600000+n*86400000).toISOString().slice(0,10);

async function newPage(browser,label){
 const context=await browser.newContext({viewport:{width:1440,height:1000}});const page=await context.newPage();page.setDefaultTimeout(15000);
 page.on('pageerror',e=>pageErrors.push(label+': '+e.message));
 page.on('response',r=>{if(r.status()>=400&&isApi(r.url()))refusals.push({label,status:r.status(),method:r.request().method(),path:apiPath(r.url())});});
 // Chromium logs a refused request as "Failed to load resource: ... status of N" at the request URL; only provoked ones pass.
 page.on('console',m=>{
  if(m.type()!=='error')return;
  const status=/status of (\d{3})/.exec(m.text()),at=m.location().url;
  if(status&&at&&isApi(at)&&provoked(label,Number(status[1]),apiPath(at)))return;
  consoleErrors.push(label+': '+m.text()+(at?' @ '+apiPath(at):''));
 });
 return page;
}
/** Opens a path and waits until the route settled; returns the final path and the first h1. */
async function visit(page,route){
 await page.goto(base+route,{waitUntil:'networkidle'});
 await page.waitForFunction(()=>!document.querySelector('.animate-pulse'),null,{timeout:15000}).catch(()=>{});
 const h1=await page.locator('h1').first().textContent({timeout:5000}).catch(()=>null);
 return {path:new URL(page.url()).pathname,h1:h1&&h1.trim()};
}
async function login(page,email){
 if(new URL(page.url()).pathname!=='/login')await page.goto(base+'/login');
 await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Mật khẩu',{exact:true}).fill(SEED);
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(u=>u.pathname!=='/login');await page.waitForLoadState('networkidle');
}
// Staff/Admin topbar shows the button; the customer Navbar keeps it in the account menu (button[aria-expanded]).
async function logout(page){const button=page.locator('button:visible',{hasText:'Đăng xuất'}),menu=page.locator('header button[aria-expanded]:visible');await button.or(menu).first().waitFor();if(!await button.count())await page.locator('header button[aria-expanded]:visible').first().click();await button.first().click();await page.waitForFunction(()=>!localStorage.getItem('kdrive.jwt'));}
/** A role's own route: stays (or reaches the declared redirect) and is neither the 403 nor the 404 page. */
async function opens(page,role,route,expected=route){
 const r=await visit(page,route);
 check(role+' opens '+route,{path:r.path,guard:[UNAUTHORIZED,NOT_FOUND,'Đăng nhập'].includes(r.h1)},{path:expected,guard:false});
}
async function refused(page,role,route){check(role+' refused '+route,(await visit(page,route)).path,'/unauthorized');}
/** Deep link to a booking: the page's own API read status and whether the booking's data reached the screen. */
async function bookingPage(page,route,id){
 const read=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/v1/bookings/'+id&&r.request().method()==='GET');
 await page.goto(base+route);const status=(await read).status();await page.waitForLoadState('networkidle');
 return {status,shown:(await page.locator('main').innerText()).includes('Toyota Vios')};
}

async function main(){
 const user=await token('user@example.test'),dn=await token('staff.dn@example.test');
 check('Real MySQL version',sql('SELECT VERSION()').startsWith('8.4.'),true);
 // Fixture booking dn->dn owned by the seed customer (license, both synthetic photo sides, quoted total).
 const license=await req(user,'/me/license','PUT',{licenseNumber:'TS1E-ROUTES',scheme:'VN_2025',licenseClass:'B',expiresOn:'2031-12-31',automaticOnly:false,version:0});check('Fixture license',license.status,200);
 const browser=await chromium.launch({headless:true});
 try{
  const blank=await browser.newPage({viewport:{width:320,height:200}});await blank.setContent('<body style="background:#e8f0ff;font:20px sans-serif">TS1-E synthetic licence</body>');const image=await blank.screenshot();await blank.close();
  const form=new FormData();form.append('version',String(license.body.version));for(const side of ['front','back'])form.append(side,new Blob([image],{type:'image/png'}),side+'.png');
  check('Fixture licence photos',(await fetch(api+'/me/license/photos',{method:'PUT',headers:{authorization:'Bearer '+user},body:form})).status,200);
  const input={vehicleId:'v1',pickupBranchId:'dn',returnBranchId:'dn',pickupDate:viDate(10),returnDate:viDate(12)};
  const quote=await req(user,'/bookings/quote','POST',input);check('Fixture quote',quote.status,200);
  const created=await req(user,'/bookings','POST',{...input,expectedTotal:quote.body.total});check('Fixture booking',created.status,201);
  const id=created.body.id;bookingId=id;check('Fixture booking stored',sql(`SELECT concat(status,':',pickup_branch_id) FROM bookings WHERE id='${id}'`),'PENDING:dn');
  const before=sql('SELECT count(*) FROM bookings');

  // ---- Guest
  const guest=await newPage(browser,'guest');
  for(const route of ['/','/vehicles','/vehicles/v1','/vehicles/favorites','/vehicles/compare','/rental-guide','/ai/recommend','/login','/register'])
   check('Guest opens '+route,(await visit(guest,route)).path,route);
  for(const route of ['/user/bookings','/user/profile','/verify-email','/ai/itinerary','/staff/queue','/staff/fleet','/admin','/admin/payments','/user/bookings/'+id,'/staff/bookings/'+id,'/admin/bookings/'+id])
   check('Guest sent to login from '+route,(await visit(guest,route)).path,'/login');
  check('Unknown route',(await visit(guest,'/khong-ton-tai')).h1,NOT_FOUND);
  // Deep link kept through sign-in for the owner; a Staff account signing in from a customer link lands on its own home.
  await visit(guest,'/user/bookings/'+id);await login(guest,'user@example.test');
  check('Owner returns to the deep link',new URL(guest.url()).pathname,'/user/bookings/'+id);
  check('Owner sees own booking',(await bookingPage(guest,'/user/bookings/'+id,id)),{status:200,shown:true});
  await logout(guest);
  await visit(guest,'/user/profile');await login(guest,'staff.dn@example.test');
  check('Staff from a customer link lands on the Staff home',new URL(guest.url()).pathname,'/staff/queue');
  await logout(guest);
  await visit(guest,'/staff/bookings/'+id);await login(guest,'staff.dn@example.test');
  check('Pickup Staff returns to the Staff deep link',new URL(guest.url()).pathname,'/staff/bookings/'+id);
  check('Pickup Staff sees the booking',(await bookingPage(guest,'/staff/bookings/'+id,id)),{status:200,shown:true});
  await logout(guest);
  await visit(guest,'/admin/payments');await login(guest,'user@example.test');
  // destinationForRole: a customer only goes back to a /user/... destination; anything else lands on the customer home.
  check('Customer from an Admin link lands on the customer home',new URL(guest.url()).pathname,'/');
  await logout(guest);

  // ---- USER
  const u=await newPage(browser,'user');await login(u,'user@example.test');
  check('USER home after login',new URL(u.url()).pathname,'/');
  await opens(u,'USER','/user','/user/bookings');
  await opens(u,'USER','/verify-email','/user/bookings');
  for(const route of ['/user/bookings','/user/bookings/new','/user/itineraries','/user/profile','/user/payment-return','/ai/itinerary','/user/bookings/'+id]) await opens(u,'USER',route);
  for(const route of ['/staff/queue','/staff/bookings/'+id,'/admin','/admin/bookings/'+id]) await refused(u,'USER',route);
  check('USER unknown nested route',(await visit(u,'/user/khong-co')).h1,NOT_FOUND);

  // Another customer (self-registered, separate browser) must not see the booking.
  const other=await req(null,'/auth/register','POST',{email:'ts1e-'+crypto.randomBytes(4).toString('hex')+'@example.test',fullName:'TS1-E khách khác',password:'Ts1e-'+crypto.randomBytes(9).toString('hex')});
  check('Second customer registered',other.status,201);
  // EV1: an unverified account is refused before ownership is checked, so the stranger verifies first (dev-log code, not recorded).
  let otp=null;for(let i=0;i<50&&!otp;i++){const all=[...fs.readFileSync(path.join(out,'backend.log'),'utf8').matchAll(/OTP email chỉ thử nghiệm \(dev-log\), recipient=\S+ code=(\d{6})/g)];otp=all.length?all[all.length-1][1]:null;if(!otp)await new Promise(r=>setTimeout(r,200));}
  assert.ok(otp,'No OTP line in backend log');
  check('Second customer verifies email',(await req(other.body.token,'/auth/email/verify','POST',{code:otp})).status,200);
  const o=await newPage(browser,'other');await o.goto(base+'/');await o.evaluate(t=>localStorage.setItem('kdrive.jwt',t),other.body.token);
  check('Other customer cannot open the booking',(await bookingPage(o,'/user/bookings/'+id,id)),{status:404,shown:false});

  // ---- STAFF: pickup branch reads, return-less other branch does not.
  const s=await newPage(browser,'staff');await login(s,'staff.dn@example.test');
  check('STAFF home after login',new URL(s.url()).pathname,'/staff/queue');
  await opens(s,'STAFF','/staff','/staff/queue');
  await opens(s,'STAFF','/staff/bookings','/staff/queue');
  for(const route of ['/staff/queue','/staff/handover','/staff/return','/staff/fleet','/staff/bookings/'+id]) await opens(s,'STAFF',route);
  for(const route of ['/user/bookings','/user/profile','/verify-email','/ai/itinerary','/admin','/admin/accounts']) await refused(s,'STAFF',route);
  const h=await newPage(browser,'staff-hn');await login(h,'staff.hn@example.test');
  check('Other-branch Staff cannot open the booking',(await bookingPage(h,'/staff/bookings/'+id,id)),{status:404,shown:false});

  // ---- ADMIN
  const a=await newPage(browser,'admin');await login(a,'admin@example.test');
  check('ADMIN home after login',new URL(a.url()).pathname,'/admin');
  for(const route of ['/admin','/admin/accounts','/admin/vehicles','/admin/catalog','/admin/locations','/admin/branches','/admin/payments','/admin/reviews','/admin/bookings','/admin/bookings/'+id]) await opens(a,'ADMIN',route);
  for(const route of ['/staff/queue','/staff/handover','/user/bookings','/user/profile']) await refused(a,'ADMIN',route);
  check('ADMIN unknown nested route',(await visit(a,'/admin/khong-co')).h1,NOT_FOUND);

  // ---- Sessions: logout + Back, server-side revocation, account switch, broken stored token.
  const kept=await u.evaluate(()=>localStorage.getItem('kdrive.jwt'));
  check('Session token works before logout',(await req(kept,'/auth/me')).status,200);
  await visit(u,'/user/profile');await logout(u);
  check('Logout clears the stored token',await u.evaluate(()=>localStorage.getItem('kdrive.jwt')),null);
  await u.goBack();await u.waitForLoadState('networkidle');
  check('Back after logout does not reopen the profile',new URL(u.url()).pathname,'/login');
  check('Logout revokes the old token on the server',(await req(kept,'/auth/me')).status,401);
  await login(u,'staff.dn@example.test');
  check('Switched account lands on the Staff home',new URL(u.url()).pathname,'/staff/queue');
  check('Switched account has the Staff session',(await req(await u.evaluate(()=>localStorage.getItem('kdrive.jwt')),'/auth/me')).body.role,'STAFF');
  await refused(u,'Switched STAFF','/user/bookings');
  const broken=await newPage(browser,'broken');await broken.goto(base+'/');await broken.evaluate(()=>localStorage.setItem('kdrive.jwt','not.a.valid.token'));
  check('Broken stored token sends to login',(await visit(broken,'/user/bookings')).path,'/login');
  check('Broken stored token is removed',await broken.evaluate(()=>localStorage.getItem('kdrive.jwt')),null);

  check('Route checks wrote no booking',sql('SELECT count(*) FROM bookings'),before);
  check('Booking still PENDING',sql(`SELECT status FROM bookings WHERE id='${id}'`),'PENDING');
  await a.screenshot({path:path.join(out,'admin-not-found.png'),fullPage:true});
  check('No page errors',pageErrors,[]);
  check('No unexpected console errors',consoleErrors,[]);
  // The allowlist is exact: another status, path or page is not provoked; and each provoked refusal did happen.
  check('Allowlist rejects what the proof does not provoke',[provoked('user',404,'/api/v1/bookings/{id}'),provoked('other',500,'/api/v1/bookings/{id}'),provoked('other',404,'/api/v1/bookings'),provoked('broken',401,'/api/v1/bookings')],[false,false,false,false]);
  check('API refusals are only the provoked ones',refusals.filter(r=>!provoked(r.label,r.status,r.path)),[]);
  check('Each provoked refusal happened',Object.entries(PROVOKED).flatMap(([l,rs])=>rs.map(([st,p])=>refusals.some(r=>r.label===l&&r.status===st&&r.path===p))),Object.values(PROVOKED).flat().map(()=>true));
 }finally{await browser.close();fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({pageErrors,consoleErrors,refusals},null,2));}
 console.log('PASS role routes '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exit(1);});
