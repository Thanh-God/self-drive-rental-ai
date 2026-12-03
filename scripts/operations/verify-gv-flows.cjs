// TS10 desktop proof of the TS3 fine notice, TS4 compensation claim and overdue debt, and TS5 one active booking UIs.
// Run only through: run-browser.py --browser-script scripts/operations/verify-gv-flows.cjs (plain mode: no deposit, return policy off).
// Real JAR + Vite + isolated MySQL fixture schema; no response mocking. SQL is used only to seed one dated RETURNED
// booking (handover/return records) and to move one claim due date into the past (no clock override). All data SYNTHETIC.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {chromium}=require(process.env.C11_PLAYWRIGHT);
const out=process.env.C11_EVIDENCE,base='http://127.0.0.1:5300';
const fixture=JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE,'fixture.json')));
const config=fs.readFileSync(path.join(out,'application.private.properties'),'utf8');
assert(config.includes('app.return-policy-enabled=false'));assert(!config.includes('app.deposit-enabled=true'));
const password=config.match(/^spring.datasource.password=(.*)$/m)[1],accountPassword=config.match(/^app.seed-password=(.*)$/m)[1];
const schema=config.match(/jdbc:mysql:\/\/127.0.0.1:33676\/([^?]+)/)[1];
assert.match(schema,/^kdrive_c14_browser_[a-f0-9]+$/);assert.equal(fixture.port,33676);
const checks=[],errors=[],consoleErrors=[];
function check(name,actual,expected){assert.deepEqual(actual,expected,name);checks.push({name,actual,expected});fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));}
function sql(q){try{return cp.execFileSync('docker',['exec','-e','MYSQL_PWD='+password,fixture.name,'mysql','--default-character-set=utf8mb4','-uroot','-N','--raw',schema,'-e',q],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();}catch{throw Error('Isolated SQL failed; private details withheld');}}
const lit=x=>x===null?'NULL':typeof x==='number'?String(x):`CONVERT(0x${Buffer.from(String(x)).toString('hex')} USING utf8mb4)`;
function insert(table,values){sql(`INSERT INTO ${table} (${Object.keys(values).join(',')}) VALUES (${Object.values(values).map(lit).join(',')})`);}
const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const day=offset=>new Date(Date.parse(today+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
const stamp=(offset,hours=0)=>new Date(Date.parse(day(offset)+'T00:00:00+07:00')+hours*3600000).toISOString();
const dbStamp=value=>value.replace('T',' ').replace('Z','');
async function responseFor(p,match,method,action){const wait=p.waitForResponse(r=>(typeof match==='string'?new URL(r.url()).pathname===match:match(new URL(r.url()).pathname))&&r.request().method()===method);await action();return wait;}
const incidentAction=suffix=>pathname=>/^\/api\/v1\/incidents\/[^/]+\//.test(pathname)&&pathname.endsWith(suffix);

async function main(){
 check('DB date Vietnam',sql('SELECT DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)'),today);check('Fresh bookings',sql('SELECT COUNT(*) FROM bookings'),'0');
 const browser=await chromium.launch({headless:true}),pages=[];
 async function login(email){
  const c=await browser.newContext({viewport:{width:1440,height:900}}),p=await c.newPage();pages.push(p);p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  await p.goto(base+'/login');await p.getByLabel('Email',{exact:true}).fill(email);await p.getByLabel('Mật khẩu',{exact:true}).fill(accountPassword);
  const r=await responseFor(p,'/api/v1/auth/login','POST',()=>p.getByRole('button',{name:'Đăng nhập',exact:true}).click());check('Login '+email,r.status(),200);await p.waitForURL(u=>!u.pathname.endsWith('/login'));return p;
 }
 async function shot(p,name){await p.screenshot({path:path.join(out,name+'.png'),fullPage:true});check(name+' no horizontal overflow',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 async function detail(p,role,id){const r=await responseFor(p,'/api/v1/bookings/'+id,'GET',()=>p.goto(base+`/${role}/bookings/${id}`));check(role+' detail '+id.slice(0,8),r.status(),200);if(role!=='user') { await p.getByRole('tab', { name: 'Sự cố', exact: true }).click(); } await p.getByRole('heading',{name:'Hồ sơ sự cố',exact:true}).waitFor();return (await r.json()).booking;}
 const incidents=p=>p.locator('section.panel').filter({has:p.getByRole('heading',{name:'Hồ sơ sự cố',exact:true})});
 const caseCard=(p,ref)=>incidents(p).locator('article').filter({hasText:'Tài liệu: '+ref});
 async function profile(p){const r=await responseFor(p,'/api/v1/incidents/my-claims','GET',()=>p.goto(base+'/user/profile'));check('Profile claims HTTP',r.status(),200);const claims=p.getByRole('region',{name:'Yêu cầu bồi thường của tôi',exact:true}),fines=p.getByRole('region',{name:'Thông báo vi phạm của tôi',exact:true});await claims.getByText(/Chưa có yêu cầu bồi thường|Yêu cầu bồi thường:/).first().waitFor();await fines.getByText(/Chưa có thông báo vi phạm|Thông báo TS10/).first().waitFor();return {claims,fines,body:await r.json()};}
 async function bookingForm(p,vehicle,start,end){await p.goto(base+'/user/bookings/new?'+new URLSearchParams({vehicleId:vehicle,start,end,pickupBranchId:'dn',returnBranchId:'dn'}));const form=p.getByRole('form',{name:'Chuyến đi thuê xe',exact:true});await form.waitFor();return responseFor(p,'/api/v1/bookings/quote','POST',()=>form.getByRole('button',{name:'Kiểm tra lịch & báo giá',exact:true}).click());}
 async function submitBooking(p){await p.getByLabel('Tôi xác nhận thời gian, chi nhánh và tổng báo giá.',{exact:true}).check();return responseFor(p,'/api/v1/bookings','POST',()=>p.getByRole('button',{name:'Gửi yêu cầu thuê',exact:true}).click());}
 try{
  const user=await login('user@example.test'),staff=await login('staff.dn@example.test'),admin=await login('admin@example.test'),wrong=await login('staff.hn@example.test');
  // GPLX declaration + both synthetic photo sides through the real profile UI (needed to send a booking).
  await user.goto(base+'/user/profile'); await user.getByRole('tab', { name: 'GPLX', exact: true }).click();await user.getByLabel('Số giấy phép',{exact:true}).fill('SYNTHETIC-TS10-GV');await user.getByLabel('Hệ giấy phép',{exact:true}).selectOption('VN_2025');await user.getByLabel('Hạng bằng',{exact:true}).selectOption('B');await user.getByLabel('Ngày hết hạn',{exact:true}).fill('2035-12-31');
  let r=await responseFor(user,'/api/v1/me/license','PUT',()=>user.getByRole('button',{name:'Lưu thông tin GPLX',exact:true}).click());check('License declaration UI',r.status(),200);
  const ip=await browser.newPage();await ip.setContent('<h1>GPLX GIẢ LẬP — KHÔNG PHẢI GIẤY TỜ THẬT</h1>');const image=await ip.screenshot();await ip.close();
  for(const label of ['Ảnh mặt trước','Ảnh mặt sau'])await user.getByLabel(label,{exact:true}).setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:image});
  r=await responseFor(user,'/api/v1/me/license/photos','PUT',()=>user.getByRole('button',{name:'Lưu hai mặt ảnh GPLX',exact:true}).click());check('License photos UI',r.status(),200);

  // Dated RETURNED trip of demo-user on v3 at dn: handed over 6 days ago, returned 3 days ago (SQL fixture, as in the native tests).
  const R=randomUUID(),price=Number(sql("SELECT daily_price FROM vehicles WHERE id='v3'")),start=stamp(-6),end=new Date(Date.parse(stamp(-2))-1).toISOString(),handed=stamp(-6,9),returnedAt=stamp(-3,10);
  insert('bookings',{id:R,user_id:'demo-user',vehicle_id:'v3',customer_name:'SYNTHETIC TS10',vehicle_name:'TS10 xe đã trả',pickup_branch_id:'dn',return_branch_id:'dn',pickup_name:'Đà Nẵng',return_name:'Đà Nẵng',actual_return_branch_id:'dn',start_at:dbStamp(start),end_at:dbStamp(end),expires_at:dbStamp(start),created_at:dbStamp(stamp(-8)),status:'RETURNED',daily_price:price,rental_days:3,rental_total:price*3,one_way_fee:0,total:price*3,policy_version:'calendar-2026-10-17',version:3});
  insert('vehicle_handover_records',{id:randomUUID(),booking_id:R,kind:'HANDOVER',actor_id:'demo-staff-dn',branch_id:'dn',occurred_at:dbStamp(handed),condition_note:'SYNTHETIC TS10 dated HANDOVER fixture',maintenance:0});
  insert('vehicle_handover_records',{id:randomUUID(),booking_id:R,kind:'RETURN',actor_id:'demo-staff-dn',branch_id:'dn',occurred_at:dbStamp(returnedAt),condition_note:'SYNTHETIC TS10 dated RETURN fixture',maintenance:0});
  for(const [previous,next,time] of [[null,'PENDING',stamp(-8)],['PENDING','CONFIRMED',stamp(-8,1)],['CONFIRMED','IN_PROGRESS',handed],['IN_PROGRESS','RETURNED',returnedAt]])insert('booking_status_history',{id:randomUUID(),booking_id:R,previous_status:previous,next_status:next,actor_id:'demo-staff-dn',occurred_at:dbStamp(time),reason:'SYNTHETIC TS10 dated setup'});
  fs.writeFileSync(path.join(out,'fixture-boundaries.json'),JSON.stringify({returnedBooking:R,today,setup:'SQL: one dated RETURNED booking with HANDOVER/RETURN records; one claim due date moved to yesterday to make it overdue. Everything else through the UI.'},null,2));

  // ---- TS3: Staff records a fine notice; the customer sees it; Staff records that the customer paid. ----
  await detail(staff,'staff',R);let panel=incidents(staff);
  await panel.getByLabel('Loại sự cố',{exact:true}).selectOption('VIOLATION');
  for(const [label,value] of [['Số biên bản/thông báo','TS10-VN-001'],['Cơ quan ra thông báo','Cơ quan thử TS10 (SYNTHETIC)'],['Hành vi vi phạm','Vượt tốc độ (SYNTHETIC)'],['Mức phạt (VND)','800000'],['Hạn nộp',day(10)],['Mô tả có căn cứ','SYNTHETIC TS10 thông báo phạt nguội'],['Mã/tài liệu tham chiếu (không tải tệp)','TS10-FINE']])await panel.getByLabel(label,{exact:true}).fill(value);
  r=await responseFor(staff,'/api/v1/incidents','POST',()=>panel.getByRole('button',{name:'Lập hồ sơ sự cố',exact:true}).click());check('Staff fine notice HTTP',r.status(),200);const fine=await r.json();check('Fine saved',[fine.kind,fine.fine.noticeNumber,Number(fine.fine.fineAmount),fine.fine.fineDueDate,fine.fine.paymentStatus],['VIOLATION','TS10-VN-001',800000,day(10),'UNPAID']);
  const fineCard=caseCard(staff,'TS10-FINE');await fineCard.getByLabel('Thông báo vi phạm',{exact:true}).waitFor();
  check('Staff payment choices exclude company payment',await fineCard.getByLabel('Ghi nhận nộp phạt',{exact:true}).locator('option').evaluateAll(o=>o.map(x=>x.value)),['CUSTOMER_PAID']);
  check('Fine case has no damage assessment form',await fineCard.getByLabel('Khoản yêu cầu (VND)',{exact:true}).count(),0);
  let mine=await profile(user);let notice=mine.fines.locator('article').filter({hasText:'TS10-VN-001'});
  check('Customer sees fine notice',await notice.count(),1);check('Customer fine amount and status',/800\.000/.test(await notice.innerText())&&(await notice.innerText()).includes('Chưa nộp'),true);
  check('Customer notice links booking',await notice.getByRole('link',{name:'Đơn '+R,exact:true}).getAttribute('href'),'/user/bookings/'+R);
  await shot(user,'ts3-customer-fine-unpaid');
  await detail(user,'user',R);await incidents(user).getByLabel('Loại sự cố',{exact:true}).selectOption('VIOLATION');check('Customer report form has no fine fields',await incidents(user).getByLabel('Số biên bản/thông báo',{exact:true}).count(),0);check('Customer cannot record fine payment',await incidents(user).getByLabel('Ghi nhận nộp phạt',{exact:true}).count(),0);
  await detail(staff,'staff',R);const fineForm=caseCard(staff,'TS10-FINE');await fineForm.getByLabel('Căn cứ nộp phạt',{exact:true}).fill('Biên lai SYNTHETIC TS10');
  r=await responseFor(staff,incidentAction('/fine-payment'),'POST',()=>fineForm.getByRole('button',{name:'Lưu trạng thái nộp phạt',exact:true}).click());check('Staff fine payment HTTP',r.status(),200);
  mine=await profile(user);notice=mine.fines.locator('article').filter({hasText:'TS10-VN-001'});await notice.getByText('Khách đã nộp',{exact:false}).waitFor();check('Customer sees paid fine with evidence',(await notice.innerText()).includes('Căn cứ nộp: Biên lai SYNTHETIC TS10'),true);
  check('Fine payment persisted',sql(`SELECT fine_payment_status FROM incident_cases WHERE id='${fine.id}'`),'CUSTOMER_PAID');
  r=await responseFor(wrong,'/api/v1/bookings/'+R,'GET',()=>wrong.goto(base+'/staff/bookings/'+R));check('Other branch staff cannot open the trip',r.status(),404);

  // ---- TS4: damage claim with due date; overdue debt blocks a new booking; Staff records payment and the block clears. ----
  await detail(staff,'staff',R);panel=incidents(staff);
  await panel.getByLabel('Loại sự cố',{exact:true}).selectOption('DAMAGE');await panel.getByLabel('Mô tả có căn cứ',{exact:true}).fill('SYNTHETIC TS10 trầy xước cản sau');await panel.getByLabel('Mã/tài liệu tham chiếu (không tải tệp)',{exact:true}).fill('TS10-DMG');
  r=await responseFor(staff,'/api/v1/incidents','POST',()=>panel.getByRole('button',{name:'Lập hồ sơ sự cố',exact:true}).click());check('Staff damage case HTTP',r.status(),200);const damage=await r.json();
  let card=caseCard(staff,'TS10-DMG');
  for(const [label,value] of [['Thiệt hại xác minh (VND)','2000000'],['Bảo hiểm/bên khác chi trả (VND)','500000'],['Khoản yêu cầu (VND)','1500000'],['Căn cứ trách nhiệm','Biên bản SYNTHETIC TS10'],['Ghi chú hồ sơ','Thẩm định SYNTHETIC TS10']])await card.getByLabel(label,{exact:true}).fill(value);
  r=await responseFor(staff,incidentAction('/actions'),'POST',()=>card.getByRole('button',{name:'Lưu đánh giá',exact:true}).click());check('Staff assessment HTTP',r.status(),200);const assessed=await r.json();check('Assessed amounts',[assessed.status,Number(assessed.assessedDamage),Number(assessed.thirdPartyCoverage),Number(assessed.requestedAmount)],['ASSESSED',2000000,500000,1500000]);
  await detail(staff,'staff',R);await staff.getByLabel('Chuyển trạng thái',{exact:true}).selectOption('COMPLETED');
  r=await responseFor(staff,'/api/v1/bookings/'+R+'/actions','POST',()=>staff.getByRole('button',{name:'Hoàn tất đơn thuê',exact:true}).click());check('Unsettled claim blocks completion',r.status(),409);check('Completion refusal reason',(await r.json()).message.includes('Còn khoản yêu cầu bồi thường'),true);
  await detail(admin,'admin',R);card=caseCard(admin,'TS10-DMG');
  await card.getByLabel('Hạn trả bồi thường',{exact:true}).fill(today);await card.getByLabel('Ghi chú hồ sơ',{exact:true}).fill('Yêu cầu bồi thường SYNTHETIC TS10');
  r=await responseFor(admin,incidentAction('/actions'),'POST',()=>card.getByRole('button',{name:'Gửi yêu cầu (quản trị viên)',exact:true}).click());check('Due date today refused',r.status(),400);
  check('Still assessed after refusal',sql(`SELECT status FROM incident_cases WHERE id='${damage.id}'`),'ASSESSED');
  await detail(admin,'admin',R);card=caseCard(admin,'TS10-DMG');await card.getByLabel('Hạn trả bồi thường',{exact:true}).fill(day(1));await card.getByLabel('Ghi chú hồ sơ',{exact:true}).fill('Yêu cầu bồi thường SYNTHETIC TS10');
  r=await responseFor(admin,incidentAction('/actions'),'POST',()=>card.getByRole('button',{name:'Gửi yêu cầu (quản trị viên)',exact:true}).click());check('Admin claim HTTP',r.status(),200);const claimed=await r.json();check('Claim with due date',[claimed.status,claimed.claim.dueDate],['CLAIMED',day(1)]);
  mine=await profile(user);let claimCard=mine.claims.locator('article').filter({hasText:'Đơn '+R});
  check('Customer sees claim not overdue',[await claimCard.count(),/1\.500\.000/.test(await claimCard.innerText()),(await claimCard.innerText()).includes('Chưa trả'),mine.body.debt.count],[1,true,true,0]);
  check('No debt notice before due date',await mine.claims.getByText('Tài khoản có công nợ',{exact:false}).count(),0);
  sql(`UPDATE incident_cases SET claim_due_date='${day(-1)}' WHERE id='${damage.id}'`);
  mine=await profile(user);check('Overdue debt from API',[mine.body.debt.count,Number(mine.body.debt.total)],[1,1500000]);
  const debtNotice=mine.claims.getByText('Tài khoản có công nợ',{exact:false});check('Customer debt notice',/1 khoản quá hạn, tổng 1\.500\.000/.test(await debtNotice.innerText()),true);await shot(user,'ts4-customer-debt');
  r=await bookingForm(user,'v1',day(2),day(4));check('Quote allowed with debt',r.status(),200);
  r=await submitBooking(user);check('Debt blocks new booking',r.status(),409);check('Debt refusal code',(await r.json()).code,'ACCOUNT_HAS_DEBT');
  await user.getByText('khoản bồi thường quá hạn',{exact:false}).waitFor();check('No booking created while in debt',sql("SELECT COUNT(*) FROM bookings WHERE user_id='demo-user'"),'1');await shot(user,'ts4-booking-blocked-by-debt');
  await detail(staff,'staff',R);card=caseCard(staff,'TS10-DMG');await card.getByLabel('Ghi nhận bồi thường',{exact:true}).waitFor();
  check('Staff claim choices exclude waiver',await card.getByLabel('Ghi nhận bồi thường',{exact:true}).locator('option').evaluateAll(o=>o.map(x=>x.value)),['CUSTOMER_PAID']);
  await card.getByLabel('Căn cứ thanh toán / lý do miễn',{exact:true}).fill('Phiếu thu SYNTHETIC TS10');
  r=await responseFor(staff,incidentAction('/claim-payment'),'POST',()=>card.getByRole('button',{name:'Lưu xử lý bồi thường',exact:true}).click());check('Staff claim payment HTTP',r.status(),200);
  mine=await profile(user);claimCard=mine.claims.locator('article').filter({hasText:'Đơn '+R});await claimCard.getByText('Khách đã trả',{exact:true}).waitFor();
  check('Debt cleared',[mine.body.debt.count,await mine.claims.getByText('Tài khoản có công nợ',{exact:false}).count()],[0,0]);
  await detail(staff,'staff',R);await staff.getByLabel('Chuyển trạng thái',{exact:true}).selectOption('COMPLETED');
  r=await responseFor(staff,'/api/v1/bookings/'+R+'/actions','POST',()=>staff.getByRole('button',{name:'Hoàn tất đơn thuê',exact:true}).click());check('Completion after claim paid',r.status(),200);check('Trip completed',sql(`SELECT status FROM bookings WHERE id='${R}'`),'COMPLETED');
  r=await bookingForm(user,'v1',day(2),day(4));check('Quote after debt cleared',r.status(),200);
  r=await submitBooking(user);check('Booking allowed after debt cleared',r.status(),201);const active=await r.json();

  // ---- TS5: one active booking per account over overlapping rental periods. ----
  r=await bookingForm(user,'v3',day(3),day(5));check('Overlapping quote refused',r.status(),409);const overlap=await r.json();
  check('Overlap code and message',[overlap.code,overlap.message.includes('đã có đơn còn hiệu lực trùng thời gian thuê (mã '+active.id)],['ACTIVE_BOOKING_OVERLAP',true]);
  await user.getByText('đã có đơn còn hiệu lực trùng thời gian thuê',{exact:false}).waitFor();check('No send button after refusal',await user.getByRole('button',{name:'Gửi yêu cầu thuê',exact:true}).count(),0);await shot(user,'ts5-overlap-refused');
  r=await bookingForm(user,'v3',day(6),day(7));check('Non-overlapping quote allowed',r.status(),200);
  check('Only one active booking',sql("SELECT COUNT(*) FROM bookings WHERE user_id='demo-user' AND status IN ('PENDING','CONFIRMED','IN_PROGRESS')"),'1');
  check('No payment rows',sql('SELECT (SELECT COUNT(*) FROM payment_transactions)+(SELECT COUNT(*) FROM payment_refunds)'),'0');
  check('No JS errors',errors,[]);check('Same VN date at end',sql('SELECT DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)'),today);
  fs.writeFileSync(path.join(out,'console-health.json'),JSON.stringify({errors,consoleErrors,expected:'business refusals 400/404/409 only'},null,2));
 }catch(e){for(let i=0;i<pages.length;i++)await pages[i].screenshot({path:path.join(out,'failure-'+i+'.png'),fullPage:false}).catch(()=>{});throw e;}
 finally{await browser.close();}
 console.log('PASS TS10 GV flows '+checks.length+' assertions');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
