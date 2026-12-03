// Real desktop UI, API and independent MySQL readback; no SQL lifecycle bypasses.
// P3-M3.3 (20/11/2026): follows the current booking contract — calendar days (calendar-2026-10-17), the customer's
// contract acceptance before handover (L8), fuel/odometer readings at handover and return (L5), schema after V16.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const base='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1',checks=[];
const f=JSON.parse(fs.readFileSync(path.join(process.env.C11_BACKEND_EVIDENCE,'fixture.json'),'utf8'));
const config=fs.readFileSync(path.join(out,'application.private.properties'),'utf8');
const password=config.match(/^spring.datasource.password=(.*)$/m)[1],schema=config.match(/jdbc:mysql:\/\/[^/]+\/([^?]+)/)[1];
assert.equal(f.port,33676);assert.match(f.name,/^kltn-c14-core-/);assert.match(schema,/^kdrive_c14_browser_[a-f0-9]+$/);
assert.equal(cp.execFileSync('docker',['inspect','--format','{{.Id}}',f.name],{encoding:'utf8',windowsHide:true}).trim(),f.id);
function check(name,actual,expected){assert.deepEqual(actual,expected,name);checks.push({name,actual,expected});fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));}
function sql(q){try{return cp.execFileSync('docker',['exec','-e','MYSQL_PWD='+password,f.name,'mysql','-uroot','--default-character-set=utf8mb4','--batch','--raw','-N',schema,'-e',q],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();}catch{throw Error('Fixture SQL failed; private arguments omitted');}}
function snapshot(){return sql('SELECT id,status,version,total FROM bookings ORDER BY id;SELECT * FROM booking_status_history ORDER BY id;SELECT * FROM contracts ORDER BY id;SELECT * FROM invoices ORDER BY id;SELECT * FROM reviews ORDER BY id;SELECT * FROM incident_cases ORDER BY id;SELECT * FROM incident_events ORDER BY id;SELECT * FROM vehicle_handover_records ORDER BY id;');}
async function req(t,url,method='GET',body){const r=await fetch(api+url,{method,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const text=await r.text();return {status:r.status,body:text?JSON.parse(text):null};}
async function token(email){const r=await req(null,'/auth/login','POST',{email,password:'BranchBookingTestOnly123!'});assert.equal(r.status,200);return r.body.token;}
// Vietnam calendar date, n days from today.
const viDate=n=>new Date(Date.now()+7*3600000+n*86400000).toISOString().slice(0,10);
// The report date fields take dd/mm/yyyy text (DateField).
const dmy=iso=>iso.split('-').reverse().join('/');
const actionLabels={CONFIRMED:'Xác nhận đơn thuê',IN_PROGRESS:'Bàn giao xe',RETURNED:'Nhận trả xe',COMPLETED:'Hoàn tất đơn thuê'};
const readings={IN_PROGRESS:{fuel:'8',km:'12000'},RETURNED:{fuel:'6',km:'12150'}};
async function main(){
 const admin=await token('admin@example.test'),user=await token('user@example.test'),dn=await token('staff.dn@example.test'),hn=await token('staff.hn@example.test');
 check('Real MySQL version',sql('SELECT VERSION()').startsWith('8.4.'),true);
 const license=await req(user,'/me/license','PUT',{licenseNumber:'C14-FIXTURE-123',scheme:'VN_2025',licenseClass:'B',expiresOn:'2030-12-31',automaticOnly:false,version:0});check('License ready',license.status,200);
 const outsider=(await req(null,'/auth/register','POST',{email:'c14-other@example.test',password:'C14FixtureOnly!',fullName:'Fixture outsider'}));check('Second user registered',outsider.status,201);
 const other=outsider.body.token;const browser=await chromium.launch({headless:true}),errors=[],ids=[];
 // A booking needs both GPLX photo sides; confirmation needs the pickup branch's review. Synthetic PNG only.
 const blank=await browser.newPage({viewport:{width:320,height:200}});await blank.setContent('<body style="background:#e8f0ff;font:20px sans-serif">C14 synthetic licence</body>');const image=await blank.screenshot();await blank.close();
 const form=new FormData();form.append('version',String(license.body.version));for(const side of ['front','back'])form.append(side,new Blob([image],{type:'image/png'}),side+'.png');
 check('Synthetic licence photos uploaded',(await fetch(api+'/me/license/photos',{method:'PUT',headers:{authorization:'Bearer '+user},body:form})).status,200);
 async function approvePhotos(id){
  const current=(await req(user,'/me/license')).body;if(current.photos?.status==='APPROVED')return;
  const before=snapshot();check(id+' confirmation blocked before photo review',(await req(dn,'/bookings/'+id+'/actions','POST',{next:'CONFIRMED',version:0})).status,400);check(id+' blocked confirmation writes nothing',snapshot(),before);
  check(id+' wrong branch cannot review photos',(await req(hn,'/bookings/'+id+'/license-photo-review','POST',{version:current.version,approve:true,reason:'C14 wrong branch'})).status,404);
  check(id+' pickup Staff approves photos',(await req(dn,'/bookings/'+id+'/license-photo-review','POST',{version:current.version,approve:true,reason:'C14 synthetic photos checked'})).status,200);
 }
 async function page(t){const context=await browser.newContext({viewport:{width:1440,height:1000}});await context.addInitScript(jwt=>localStorage.setItem('kdrive.jwt',jwt),t);const p=await context.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));return p;}
 const customer=await page(user),staffDn=await page(dn),staffHn=await page(hn),manager=await page(admin);
 async function action(p,id,next){
  await p.goto(base+'/staff/bookings/'+id);await p.getByLabel('Chuyển trạng thái',{exact:true}).selectOption(next);
  if(['IN_PROGRESS','RETURNED'].includes(next)){
   await p.getByLabel('Tình trạng xe / ghi chú',{exact:true}).fill('C14 fixture vehicle checked');
   await p.getByLabel('Mức nhiên liệu / pin (thang 8 vạch)',{exact:true}).selectOption(readings[next].fuel);
   await p.getByLabel('Số km trên đồng hồ',{exact:true}).fill(readings[next].km);
  }
  if(next==='IN_PROGRESS')await p.getByRole('checkbox',{name:'Đã kiểm tra GPLX và xe phù hợp đến hết chuyến.',exact:true}).check();
  const response=p.waitForResponse(r=>r.url().endsWith('/bookings/'+id+'/actions'));
  await p.getByRole('button',{name:actionLabels[next],exact:true}).click();check(id+' browser '+next,(await response).status(),200);
  check(id+' SQL '+next,sql(`SELECT status FROM bookings WHERE id='${id}'`),next);
 }
 try{
  for(const flow of [{vehicle:'v1',drop:'dn',days:1,total:650000,fee:0},{vehicle:'v3',drop:'hn',days:2,total:2700000,fee:1500000}]){
   const dropStaff=flow.drop==='dn'?staffDn:staffHn,dropToken=flow.drop==='dn'?dn:hn;
   await customer.goto(base+'/user/bookings/new?vehicleId='+flow.vehicle);
   await customer.getByLabel('Ngày nhận (giờ Việt Nam)',{exact:true}).fill(viDate(0));
   await customer.getByLabel('Ngày trả (giờ Việt Nam)',{exact:true}).fill(viDate(flow.days));
   await customer.getByLabel('Chi nhánh nhận xe',{exact:true}).selectOption('dn');
   await customer.getByLabel('Chi nhánh trả xe',{exact:true}).selectOption(flow.drop);
   const quoteResponse=customer.waitForResponse(r=>r.url().endsWith('/bookings/quote'));
   await customer.getByRole('button',{name:'Kiểm tra lịch & báo giá',exact:true}).click();const qr=await quoteResponse;check(flow.vehicle+' browser quote HTTP',qr.status(),200);const q=await qr.json();
   check(flow.vehicle+' independent golden total',q.total,flow.total);check(flow.vehicle+' calendar-day count',q.rentalDays,flow.days);check(flow.vehicle+' route fee',q.oneWayFee,flow.fee);
   const createResponse=customer.waitForResponse(r=>r.url().endsWith('/bookings')&&r.request().method()==='POST');
   await customer.getByRole('checkbox',{name:'Tôi xác nhận thời gian, chi nhánh và tổng báo giá.',exact:true}).check();await customer.getByRole('button',{name:'Gửi yêu cầu thuê',exact:true}).click();const cr=await createResponse;check(flow.vehicle+' browser creates real booking',cr.status(),201);const b=await cr.json(),id=b.id;ids.push(id);
   fs.writeFileSync(path.join(out,'workflow-ids.json'),JSON.stringify(ids));
   check(id+' calendar policy',sql(`SELECT policy_version FROM bookings WHERE id='${id}'`),'calendar-2026-10-17');
   check(id+' persisted snapshot total',sql(`SELECT total FROM bookings WHERE id='${id}'`),String(flow.total));check(id+' no invoice before completion',sql(`SELECT COUNT(*) FROM invoices WHERE booking_id='${id}'`),'0');
   const before=snapshot();check('Guest cannot read booking',(await req(null,'/bookings/'+id)).status,401);check('Non-owner cannot read booking',(await req(other,'/bookings/'+id)).status,404);
   for(const [name,t] of [['USER',user],['ADMIN',admin],['wrong branch STAFF',hn]])check(name+' cannot confirm '+id,(await req(t,'/bookings/'+id+'/actions','POST',{next:'CONFIRMED',version:0})).status,403);
   check('Forbidden requests leave data unchanged',snapshot(),before);
   await approvePhotos(id);
   await action(staffDn,id,'CONFIRMED');const contract=sql(`SELECT snapshot FROM contracts WHERE booking_id='${id}'`);
   const version=Number(sql(`SELECT version FROM bookings WHERE id='${id}'`));
   const handover={next:'IN_PROGRESS',version,licenseChecked:true,condition:'C14 API handover',fuelLevel:8,odometerKm:12000};
   // L8: no handover before the customer accepts the contract, in the API and in the Staff form.
   const unaccepted=snapshot();check(id+' handover before acceptance refused',(await req(dn,'/bookings/'+id+'/actions','POST',handover)).status,409);check(id+' refused handover writes nothing',snapshot(),unaccepted);
   check(id+' contract not yet accepted',sql(`SELECT accepted_at IS NULL FROM contracts WHERE booking_id='${id}'`),'1');
   await staffDn.goto(base+'/staff/bookings/'+id);await staffDn.getByLabel('Chuyển trạng thái',{exact:true}).selectOption('IN_PROGRESS');await staffDn.getByTestId('handover-contract-block').waitFor();
   check(id+' Staff handover button disabled before acceptance',await staffDn.getByRole('button',{name:'Bàn giao xe',exact:true}).isDisabled(),true);
   check('Non-owner cannot accept contract',(await req(other,'/bookings/'+id+'/contract/accept','POST')).status,404);
   await customer.goto(base+'/user/bookings/'+id+'/contract');const acceptForm=customer.getByRole('form',{name:'Đồng ý hợp đồng'});
   await acceptForm.getByRole('checkbox').check();const accepted=customer.waitForResponse(r=>r.url().endsWith('/bookings/'+id+'/contract/accept'));
   await acceptForm.getByRole('button',{name:'Đồng ý',exact:true}).click();check(id+' browser contract acceptance',(await accepted).status(),200);
   check(id+' acceptance recorded',sql(`SELECT accepted_at IS NOT NULL FROM contracts WHERE booking_id='${id}'`),'1');
   const noChange=snapshot();check('Stale transition rejected',(await req(dn,'/bookings/'+id+'/actions','POST',{...handover,version:version-1})).status,409);check('Stale transition no write',snapshot(),noChange);
   await action(staffDn,id,'IN_PROGRESS');
   // L5: the return odometer can never be below the handover reading.
   const handed=snapshot(),returnVersion=Number(sql(`SELECT version FROM bookings WHERE id='${id}'`));
   check(id+' return below handover km refused',(await req(dropToken,'/bookings/'+id+'/actions','POST',{next:'RETURNED',version:returnVersion,condition:'C14 API return',fuelLevel:6,odometerKm:11999})).status,400);check(id+' refused return writes nothing',snapshot(),handed);
   await action(dropStaff,id,'RETURNED');await action(dropStaff,id,'COMPLETED');
   check(id+' handover readings',sql(`SELECT kind,fuel_level,odometer_km FROM vehicle_handover_records WHERE booking_id='${id}' ORDER BY occurred_at`),'HANDOVER\t8\t12000\nRETURN\t6\t12150');
   check(id+' actual return location',sql(`SELECT actual_return_branch_id FROM bookings WHERE id='${id}'`),flow.drop);check(id+' car location after return',sql(`SELECT current_branch_id FROM vehicles WHERE id='${flow.vehicle}'`),flow.drop);
   check(id+' five history rows',sql(`SELECT COUNT(*) FROM booking_status_history WHERE booking_id='${id}'`),'5');check(id+' two handover rows',sql(`SELECT COUNT(*) FROM vehicle_handover_records WHERE booking_id='${id}'`),'2');check(id+' invoice total',sql(`SELECT total FROM invoices WHERE booking_id='${id}'`),String(flow.total));check(id+' stable contract',sql(`SELECT snapshot FROM contracts WHERE booking_id='${id}'`),contract);
   // F-02 (P4-M4.5): the invoice page shows the stored total and the issue date in Vietnam time.
   await customer.goto(base+'/user/bookings/'+id+'/invoice');const invoiceTotal=customer.getByTestId('invoice-total');await invoiceTotal.waitFor();
   check(id+' invoice page total line',(await invoiceTotal.innerText()).replace(/\s+/g,' ').trim(),'Tổng cộng '+new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(Number(sql(`SELECT total FROM invoices WHERE booking_id='${id}'`))).replace(/\s+/g,' '));
   const issuedUtc=new Date(sql(`SELECT DATE_FORMAT(issued_at,'%Y-%m-%dT%H:%i:%sZ') FROM invoices WHERE booking_id='${id}'`));
   const issuedParts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(issuedUtc).map(p=>[p.type,p.value]));
   check(id+' invoice page issue date',(await customer.locator('main').innerText()).includes(`Ngày phát hành: ${issuedParts.hour}:${issuedParts.minute} ${issuedParts.day}/${issuedParts.month}/${issuedParts.year}`),true);
   await customer.goto(base+'/user/bookings/'+id);await customer.getByLabel('Nội dung',{exact:true}).fill('C14 chuyến thuê đã hoàn tất');const reviewed=customer.waitForResponse(r=>r.url().endsWith('/reviews')&&r.request().method()==='POST');await customer.getByRole('button',{name:'Gửi đánh giá',exact:true}).click();check(id+' browser review',(await reviewed).status(),200);
   const reviewBefore=snapshot();check('Duplicate review rejected',(await req(user,'/reviews','POST',{bookingId:id,rating:5,content:'again'})).status,409);check('Non-owner review rejected',(await req(other,'/reviews','POST',{bookingId:id,rating:5,content:'outside'})).status,404);check('Review negatives no writes',snapshot(),reviewBefore);
   const review=(await req(admin,'/admin/reviews')).body.find(r=>r.booking_id===id);check('Admin hides actual review',(await req(admin,'/admin/reviews/'+review.id,'PATCH',{hidden:true,version:review.version})).status,200);check('Public hides moderated review',(await req(null,'/vehicles/'+flow.vehicle+'/reviews')).body.length,0);check('Admin restores actual review',(await req(admin,'/admin/reviews/'+review.id,'PATCH',{hidden:false,version:review.version+1})).status,200);check('Public restores review',(await req(null,'/vehicles/'+flow.vehicle+'/reviews')).body.length,1);
   // Use actual recorded handover time, not planned start or an edited DB timestamp.
   const custody=sql(`SELECT DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') FROM vehicle_handover_records WHERE booking_id='${id}' AND kind='HANDOVER'`);
   const incident={bookingId:id,kind:'VIOLATION',occurredAt:custody,description:'C14 báo sau trả xe',evidenceReference:'C14-fixture-only',blockVehicle:false};
   const beforeIncident=snapshot();check('Outside custody incident rejected',(await req(user,'/incidents','POST',{...incident,occurredAt:new Date(Date.parse(custody)-60000).toISOString()})).status,400);check('Invalid incident no writes',snapshot(),beforeIncident);
   const ir=await req(user,'/incidents','POST',incident);check('Late actual-custody incident accepted',ir.status,200);let c=ir.body;
   const update=async(t,next,values={})=>{const r=await req(t,'/incidents/'+c.id+'/actions','POST',{next,version:c.version,note:'C14 căn cứ fixture',assessedDamage:1000,thirdPartyCoverage:200,requestedAmount:800,responsibilityBasis:'C14 hồ sơ đối chiếu',...values});check('Incident '+next,r.status,200);c=r.body;};
   // TS4: CLAIMED needs a due date after today (VN) and a claim must be paid or waived before CLOSED.
   const claimOnOpen=await req(admin,'/incidents/'+c.id+'/actions','POST',{next:'CLAIMED',version:c.version,note:'C14 chưa đánh giá',assessedDamage:1000,thirdPartyCoverage:200,requestedAmount:800,responsibilityBasis:'C14 hồ sơ đối chiếu',claimDueDate:viDate(7)});check('Claim on OPEN rejected',claimOnOpen.status,409);
   await update(dropToken,'ASSESSED');
   const claimToday=await req(admin,'/incidents/'+c.id+'/actions','POST',{next:'CLAIMED',version:c.version,note:'C14 hạn hôm nay',assessedDamage:1000,thirdPartyCoverage:200,requestedAmount:800,responsibilityBasis:'C14 hồ sơ đối chiếu',claimDueDate:viDate(0)});check('Claim due today rejected',claimToday.status,400);
   await update(admin,'CLAIMED',{claimDueDate:viDate(7)});
   // The claim e-mail is recorded after the CLAIMED commit (claim_email_sent_at), which bumps the case version.
   check('Claim e-mail recorded once',sql(`SELECT claim_email_sent_at IS NOT NULL FROM incident_cases WHERE id='${c.id}'`),'1');c={...c,version:Number(sql(`SELECT version FROM incident_cases WHERE id='${c.id}'`))};
   await update(user,'DISPUTED');await update(dropToken,'ASSESSED',{requestedAmount:700});
   const closeUnpaid=await req(admin,'/incidents/'+c.id+'/actions','POST',{next:'CLOSED',version:c.version,note:'C14 đóng khi chưa trả'});check('Close before payment rejected',closeUnpaid.status,409);
   const paid=await req(dropToken,'/incidents/'+c.id+'/claim-payment','POST',{next:'CUSTOMER_PAID',version:c.version,amount:700,evidence:'C14 biên nhận fixture'});check('Claim payment recorded',paid.status,200);c=paid.body;
   await update(admin,'CLOSED');
   check('Incident full audit seven events',sql(`SELECT COUNT(*) FROM incident_events WHERE case_id='${c.id}'`),'7');
   check('Incident audit order',sql(`SELECT GROUP_CONCAT(action ORDER BY occurred_at SEPARATOR ',') FROM incident_events WHERE case_id='${c.id}'`),'OPEN,ASSESSED,CLAIMED,DISPUTED,ASSESSED,CUSTOMER_PAID,CLOSED');check('Incident never changes invoice',sql(`SELECT total FROM invoices WHERE booking_id='${id}'`),String(flow.total));
   const invoice=sql(`SELECT snapshot FROM invoices WHERE booking_id='${id}'`);sql(`UPDATE vehicles SET name='C14 catalog renamed',daily_price=999999 WHERE id='${flow.vehicle}'`);
   check('Catalog edits preserve invoice',sql(`SELECT snapshot FROM invoices WHERE booking_id='${id}'`),invoice);check('Catalog edits preserve contract',sql(`SELECT snapshot FROM contracts WHERE booking_id='${id}'`),contract);
   await customer.reload();await customer.getByText('C14 chuyến thuê đã hoàn tất',{exact:true}).waitFor();await customer.screenshot({path:path.join(out,flow.vehicle+'-completed.png'),fullPage:true});
  }
  const from=viDate(0);await manager.goto(base+'/admin');await manager.getByTestId('report-metrics').waitFor();
  await manager.getByLabel('Từ ngày',{exact:true}).fill(dmy(from));await manager.getByLabel('Đến ngày',{exact:true}).fill(dmy(from));await manager.getByRole('button',{name:'Xem báo cáo',exact:true}).click();await manager.waitForFunction(()=>document.querySelector('[data-metric="Đơn tạo trong khoảng"]')?.innerText==='2');
  const rb=snapshot(),report=await req(admin,'/admin/reports/operations?from='+from+'&to='+from);check('Linked report HTTP',report.status,200);check('Linked report created',report.body.createdBookings.total,2);check('Linked report completed',report.body.completedBookings,2);check('Linked report invoices',report.body.issuedInvoices,2);check('Linked report exact VND',report.body.invoiceTotalVnd,'3350000');check('SQL linked totals',sql('SELECT COUNT(*),SUM(total) FROM invoices'),'2\t3350000');
  for(const label of ['Đơn tạo trong khoảng','Đơn hoàn tất trong khoảng','Hóa đơn phát hành'])check('UI '+label,await manager.locator('[data-metric="'+label+'"]').innerText(),'2');check('UI total exact VND',(await manager.locator('[data-metric="Tổng giá trị hóa đơn"]').innerText()).includes('3.350.000'),true);
  check('Report is read only',snapshot(),rb);check('Invoice not payment claim',(await manager.locator('main').innerText()).includes('không xác nhận tiền đã thanh toán'),true);
  await manager.screenshot({path:path.join(out,'linked-report.png'),fullPage:true});await manager.getByLabel('Từ ngày',{exact:true}).fill('01/09/2026');await manager.getByLabel('Đến ngày',{exact:true}).fill('01/09/2026');await manager.getByRole('button',{name:'Xem báo cáo',exact:true}).click();await manager.getByText('Chưa có dữ liệu trong khoảng đã chọn.',{exact:true}).waitFor();check('Empty range honest zero',await manager.locator('[data-metric="Đơn tạo trong khoảng"]').innerText(),'0');
  await manager.route('**/api/v1/admin/reports/operations?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'C14 controlled unavailable'})}));
  await manager.getByRole('button',{name:'Làm mới',exact:true}).click();await manager.getByRole('button',{name:'Thử tải lại',exact:true}).waitFor();check('Report error removes stale metrics',await manager.getByTestId('report-metrics').count(),0);
  await manager.unroute('**/api/v1/admin/reports/operations?*');await manager.getByRole('button',{name:'Thử tải lại',exact:true}).click();await manager.getByTestId('report-metrics').waitFor();check('Report retry recovers actual empty range',await manager.locator('[data-metric="Đơn tạo trong khoảng"]').innerText(),'0');
  check('Runtime errors',errors,[]);check('Business schema plus history',sql(`SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${schema}'`),'30');check('FK count',sql(`SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema='${schema}'`),'51');
  fs.writeFileSync(path.join(out,'sql-final.txt'),snapshot());fs.writeFileSync(path.join(out,'report-api.json'),JSON.stringify(report.body,null,2));console.log('PASS C14 browser '+checks.length+' assertions');
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
