// TS1-ROUTES (29/11/2026): one-way trips between different pickup and return branches, through the real desktop UI,
// API and an independent MySQL readback on the c14-core fixture. Runs through run-browser.py with no flags (no deposit,
// return policy off). Huế and Hội An do not exist in the seed: the proof creates them, their routes, a car and one Staff
// per branch through the Admin API, then drives dn→hn→dn, dn→Huế→dn and dn→Hội An→dn, each leg handed over by the
// pickup branch's Staff and received by the return branch's Staff (each reverse leg uses a car already at its pickup
// branch, because a calendar booking holds its car until the booked return date even after an early return). Negatives: an unconfigured route, a disabled route,
// a car that is not at the pickup branch, and Staff of the wrong branch, each without writes.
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
function snapshot(){return sql('SELECT id,status,version,total,actual_return_branch_id FROM bookings ORDER BY id;SELECT * FROM booking_status_history ORDER BY id;SELECT * FROM contracts ORDER BY id;SELECT * FROM invoices ORDER BY id;SELECT * FROM vehicle_handover_records ORDER BY id;SELECT id,current_branch_id,home_branch_id,version FROM vehicles ORDER BY id;SELECT * FROM branch_routes ORDER BY id;');}
async function req(t,url,method='GET',body){const r=await fetch(api+url,{method,headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const text=await r.text();let parsed=null;try{parsed=text?JSON.parse(text):null;}catch{parsed=text;}return {status:r.status,body:parsed};}
async function login(email,secret){const r=await req(null,'/auth/login','POST',{email,password:secret});assert.equal(r.status,200,'login '+email);return r.body.token;}
const seedSecret='BranchBookingTestOnly123!',staffSecret='RoutesFixtureOnly123!';
const viDate=n=>new Date(Date.now()+7*3600000+n*86400000).toISOString().slice(0,10);
const vnd=n=>Number(n).toLocaleString('vi-VN');
const actionLabels={CONFIRMED:'Xác nhận đơn thuê',IN_PROGRESS:'Bàn giao xe',RETURNED:'Nhận trả xe',COMPLETED:'Hoàn tất đơn thuê'};
let km=20000;
async function main(){
 const admin=await login('admin@example.test',seedSecret),user=await login('user@example.test',seedSecret);
 check('Real MySQL version',sql('SELECT VERSION()').startsWith('8.4.'),true);
 check('Seed branches only dn/hn',sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM branches'),'dn,hn');
 // --- Fixture setup through the Admin API (isolated schema only) ---
 const created={};
 for(const [key,name] of [['hue','Huế · thử tuyến'],['hoian','Hội An · thử tuyến']]){
  const r=await req(admin,'/admin/branches','POST',{name,address:name+' · địa chỉ fixture',version:0});check('Admin creates branch '+key,r.status,200);created[key]=r.body.id;
 }
 const B={dn:'dn',hn:'hn',hue:created.hue,hoian:created.hoian};
 const names={dn:'Đà Nẵng · mẫu',hn:'Hà Nội · mẫu',hue:'Huế · thử tuyến',hoian:'Hội An · thử tuyến'};
 check('Seed branch names',sql("SELECT GROUP_CONCAT(name ORDER BY id) FROM branches WHERE id IN ('dn','hn')"),names.dn+','+names.hn);
 const fees={'dn>hn':1500000,'hn>dn':1500000,'dn>hue':800000,'hue>dn':800000,'dn>hoian':350000,'hoian>dn':350000};
 for(const [route,fee] of Object.entries(fees)){
  const [p,d]=route.split('>');if(['dn>hn','hn>dn'].includes(route)){check('Seed route '+route,sql(`SELECT fee,enabled FROM branch_routes WHERE pickup_branch_id='${B[p]}' AND return_branch_id='${B[d]}'`),fee+'\t1');continue;}
  check('Admin creates route '+route,(await req(admin,'/admin/branch-routes','PUT',{pickupBranchId:B[p],returnBranchId:B[d],fee,enabled:true,expectedVersion:0})).status,200);
 }
 check('Huế/Hội An have no other routes',sql(`SELECT COUNT(*) FROM branch_routes WHERE pickup_branch_id IN ('${B.hue}','${B.hoian}') OR return_branch_id IN ('${B.hue}','${B.hoian}')`),'4');
 const staff={dn:await login('staff.dn@example.test',seedSecret),hn:await login('staff.hn@example.test',seedSecret)};
 for(const key of ['hue','hoian']){
  const email='staff.'+key+'.routes@example.test';
  const r=await req(admin,'/admin/accounts','POST',{email,fullName:'Staff '+names[key],password:staffSecret});check('Admin creates Staff '+key,r.status,200);
  check('Admin assigns Staff '+key,(await req(admin,'/admin/staff-branches','POST',{userId:r.body.id,branchId:B[key]})).status,200);
  staff[key]=await login(email,staffSecret);
 }
 check('Each Staff covers exactly one branch',sql("SELECT GROUP_CONCAT(u.email,'=',sb.branch_id ORDER BY u.email SEPARATOR ';') FROM staff_branches sb JOIN users u ON u.id=sb.user_id"),
  ['staff.dn@example.test=dn','staff.hn@example.test=hn','staff.hoian.routes@example.test='+B.hoian,'staff.hue.routes@example.test='+B.hue].sort().join(';'));
 // A calendar booking keeps its car until the booked return date even when it comes back early (SchedulePolicy.occupies),
 // so a same-day reverse leg needs a car that already stands at its pickup branch: v2 at hn, plus one new car each at
 // dn (Hội An legs), Huế and Hội An.
 const newCar=async(key,home,plate,name,price)=>{const r=await req(admin,'/admin/vehicles','POST',{name,plate,brandId:'toyota',categoryId:'sedan',homeBranchId:B[home],currentBranchId:B[home],seats:5,transmission:'AUTO',dailyPrice:price,status:'ACTIVE',description:'Xe fixture cho kiểm thử tuyến.',version:0});check('Admin creates car '+key+' at '+home,r.status,200);return r.body.id;};
 const v4=await newCar('v4','dn','ROUTE-004','Toyota Vios tuyến Hội An',500000),v5=await newCar('v5','hue','ROUTE-005','Toyota Vios Huế',550000),v6=await newCar('v6','hoian','ROUTE-006','Toyota Vios Hội An',520000);
 const home={v1:'dn',v2:'hn',v3:'dn',[v4]:'dn',[v5]:'hue',[v6]:'hoian'};
 const where=()=>sql(`SELECT GROUP_CONCAT(id,'=',current_branch_id ORDER BY id SEPARATOR ';') FROM vehicles WHERE id IN ('v1','v2','v3','${v4}','${v5}','${v6}')`);
 const expectWhere=m=>Object.entries(m).map(([v,b])=>v+'='+B[b]).sort().join(';');
 check('Cars start at their home branches',where(),expectWhere(home));
 // --- Customer licence (both photo sides; pickup Staff reviews them once) ---
 const license=await req(user,'/me/license','PUT',{licenseNumber:'ROUTES-FIXTURE-1',scheme:'VN_2025',licenseClass:'B',expiresOn:'2030-12-31',automaticOnly:false,version:0});check('License ready',license.status,200);
 const browser=await chromium.launch({headless:true}),errors=[],ids=[];
 const blank=await browser.newPage({viewport:{width:320,height:200}});await blank.setContent('<body style="background:#e8f0ff;font:20px sans-serif">Routes synthetic licence</body>');const image=await blank.screenshot();await blank.close();
 const form=new FormData();form.append('version',String(license.body.version));for(const side of ['front','back'])form.append(side,new Blob([image],{type:'image/png'}),side+'.png');
 check('Synthetic licence photos uploaded',(await fetch(api+'/me/license/photos',{method:'PUT',headers:{authorization:'Bearer '+user},body:form})).status,200);
 async function page(t){const context=await browser.newContext({viewport:{width:1440,height:1000}});await context.addInitScript(jwt=>localStorage.setItem('kdrive.jwt',jwt),t);const p=await context.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));return p;}
 const customer=await page(user),staffPage={};for(const key of Object.keys(staff))staffPage[key]=await page(staff[key]);
 async function returnOptions(vehicle,pickup){
  await customer.goto(base+'/user/bookings/new?vehicleId='+vehicle);
  await customer.getByLabel('Chi nhánh nhận xe',{exact:true}).selectOption(B[pickup]);
  const select=customer.getByLabel('Chi nhánh trả xe',{exact:true});
  // Routes load after the branches; wait until the select lists more than its placeholder or a short settle.
  for(let i=0;i<20&&(await select.locator('option').count())<2;i++)await customer.waitForTimeout(250);
  return (await select.locator('option').allInnerTexts()).map(t=>t.replace(/\s+/g,' ').trim()).filter(t=>t!=='Chọn chi nhánh trả xe').sort();
 }
 async function action(p,id,next){
  await p.goto(base+'/staff/bookings/'+id);await p.getByLabel('Chuyển trạng thái',{exact:true}).selectOption(next);
  if(['IN_PROGRESS','RETURNED'].includes(next)){
   if(next==='IN_PROGRESS')km+=10;else km+=180;
   await p.getByLabel('Tình trạng xe / ghi chú',{exact:true}).fill('Routes fixture vehicle checked');
   await p.getByLabel('Mức nhiên liệu / pin (thang 8 vạch)',{exact:true}).selectOption(next==='IN_PROGRESS'?'8':'5');
   await p.getByLabel('Số km trên đồng hồ',{exact:true}).fill(String(km));
  }
  if(next==='IN_PROGRESS')await p.getByRole('checkbox',{name:'Đã kiểm tra GPLX và xe phù hợp đến hết chuyến.',exact:true}).check();
  const response=p.waitForResponse(r=>r.url().endsWith('/bookings/'+id+'/actions'));
  await p.getByRole('button',{name:actionLabels[next],exact:true}).click();check(id+' browser '+next,(await response).status(),200);
  check(id+' SQL '+next,sql(`SELECT status FROM bookings WHERE id='${id}'`),next);
 }
 const quote=(vehicleId,pickup,drop)=>req(user,'/bookings/quote','POST',{vehicleId,pickupBranchId:B[pickup],returnBranchId:B[drop],pickupDate:viDate(0),returnDate:viDate(1)});
 let photosApproved=false;
 async function leg(vehicle,pickup,drop,dailyPrice,expectedOptions){
  const label=vehicle+' '+pickup+'→'+drop,fee=fees[pickup+'>'+drop],total=dailyPrice+fee;
  check(label+' car is at pickup branch',sql(`SELECT current_branch_id FROM vehicles WHERE id='${vehicle}'`),B[pickup]);
  check(label+' return choices are the enabled routes only',await returnOptions(vehicle,pickup),[...expectedOptions].sort());
  await customer.getByLabel('Ngày nhận (giờ Việt Nam)',{exact:true}).fill(viDate(0));
  await customer.getByLabel('Ngày trả (giờ Việt Nam)',{exact:true}).fill(viDate(1));
  await customer.getByLabel('Chi nhánh trả xe',{exact:true}).selectOption(B[drop]);
  const quoteResponse=customer.waitForResponse(r=>r.url().endsWith('/bookings/quote'));
  await customer.getByRole('button',{name:'Kiểm tra lịch & báo giá',exact:true}).click();const qr=await quoteResponse;check(label+' browser quote HTTP',qr.status(),200);const q=await qr.json();
  check(label+' quote route fee',q.oneWayFee,fee);check(label+' quote total',q.total,total);check(label+' quote days',q.rentalDays,1);
  const createResponse=customer.waitForResponse(r=>r.url().endsWith('/bookings')&&r.request().method()==='POST');
  await customer.getByRole('checkbox',{name:'Tôi xác nhận thời gian, chi nhánh và tổng báo giá.',exact:true}).check();await customer.getByRole('button',{name:'Gửi yêu cầu thuê',exact:true}).click();
  const cr=await createResponse;check(label+' browser creates booking',cr.status(),201);const id=(await cr.json()).id;ids.push({id,vehicle,pickup,drop});
  fs.writeFileSync(path.join(out,'workflow-ids.json'),JSON.stringify(ids,null,2));
  check(id+' stored branches and fee',sql(`SELECT pickup_branch_id,return_branch_id,one_way_fee,total FROM bookings WHERE id='${id}'`),[B[pickup],B[drop],fee,total].join('\t'));
  check(id+' stored branch names',sql(`SELECT pickup_name,return_name FROM bookings WHERE id='${id}'`),names[pickup]+'\t'+names[drop]);
  // The return branch's Staff cannot confirm or hand over: that is the pickup branch's job.
  const before=snapshot();
  check(id+' return-branch Staff cannot confirm',(await req(staff[drop],'/bookings/'+id+'/actions','POST',{next:'CONFIRMED',version:0})).status,403);
  check(id+' wrong-branch confirm writes nothing',snapshot(),before);
  if(!photosApproved){
   const current=(await req(user,'/me/license')).body;
   // The return branch's Staff can read the booking but only the pickup branch reviews photos (requireStaff → 403).
   check(id+' return-branch Staff cannot review photos',(await req(staff[drop],'/bookings/'+id+'/license-photo-review','POST',{version:current.version,approve:true,reason:'Routes wrong branch'})).status,403);
   check(id+' Staff of an unrelated branch cannot see the booking',(await req(staff.hue,'/bookings/'+id+'/license-photo-review','POST',{version:current.version,approve:true,reason:'Routes unrelated branch'})).status,404);
   check(id+' pickup Staff approves photos',(await req(staff[pickup],'/bookings/'+id+'/license-photo-review','POST',{version:current.version,approve:true,reason:'Routes synthetic photos checked'})).status,200);photosApproved=true;
  }
  await action(staffPage[pickup],id,'CONFIRMED');
  await customer.goto(base+'/user/bookings/'+id+'/contract');const acceptForm=customer.getByRole('form',{name:'Đồng ý hợp đồng'});
  await acceptForm.getByRole('checkbox').check();const accepted=customer.waitForResponse(r=>r.url().endsWith('/bookings/'+id+'/contract/accept'));
  await acceptForm.getByRole('button',{name:'Đồng ý',exact:true}).click();check(id+' contract accepted',(await accepted).status(),200);
  check(id+' contract snapshot carries the route fee',JSON.parse(sql(`SELECT snapshot FROM contracts WHERE booking_id='${id}'`)).oneWayFee,fee);
  await action(staffPage[pickup],id,'IN_PROGRESS');
  check(id+' car stays at pickup branch while rented',sql(`SELECT current_branch_id FROM vehicles WHERE id='${vehicle}'`),B[pickup]);
  // The pickup branch's Staff cannot receive the car at another branch.
  const version=Number(sql(`SELECT version FROM bookings WHERE id='${id}'`)),handed=snapshot();
  check(id+' pickup-branch Staff cannot receive the return',(await req(staff[pickup],'/bookings/'+id+'/actions','POST',{next:'RETURNED',version,condition:'Routes wrong branch',fuelLevel:5,odometerKm:km+180})).status,403);
  check(id+' wrong-branch return writes nothing',snapshot(),handed);
  await action(staffPage[drop],id,'RETURNED');
  check(id+' actual return branch',sql(`SELECT actual_return_branch_id FROM bookings WHERE id='${id}'`),B[drop]);
  check(id+' car now at return branch, home unchanged',sql(`SELECT current_branch_id,home_branch_id FROM vehicles WHERE id='${vehicle}'`),B[drop]+'\t'+B[home[vehicle]]);
  check(id+' pickup-branch Staff cannot complete',(await req(staff[pickup],'/bookings/'+id+'/actions','POST',{next:'COMPLETED',version:Number(sql(`SELECT version FROM bookings WHERE id='${id}'`))})).status,403);
  await action(staffPage[drop],id,'COMPLETED');
  check(id+' invoice total',sql(`SELECT total FROM invoices WHERE booking_id='${id}'`),String(total));
  check(id+' invoice route fee line',sql(`SELECT ii.quantity,ii.amount FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.booking_id='${id}' AND ii.name='Phí tuyến nhận/trả'`),'1\t'+fee);
  check(id+' history pickup/return actors',sql(`SELECT COUNT(*) FROM booking_status_history WHERE booking_id='${id}'`),'5');
  await customer.goto(base+'/user/bookings/'+id+'/invoice');await customer.getByTestId('invoice-total').waitFor();
  check(id+' invoice page shows route fee',(await customer.locator('main').innerText()).replace(/\s+/g,' ').includes(vnd(fee)),true);
  await customer.screenshot({path:path.join(out,`${pickup}-${drop}-invoice.png`),fullPage:true});
 }
 const option=(drop,from)=>names[drop]+' · phí tuyến '+vnd(fees[from+'>'+drop])+' ₫';
 const fromDn=['dn','hn','hue','hoian'].map(d=>d==='dn'?names.dn+' · phí tuyến 0 ₫':option(d,'dn'));
 try{
  await leg('v1','dn','hn',650000,fromDn);
  // v1 came back early at hn, but its calendar booking keeps it until the booked return date: no same-day trip.
  const held=snapshot(),hq=await quote('v1','hn','dn');check('Early-returned car held until booked return date',hq.status,409);check('Held car refusal writes nothing',snapshot(),held);
  await leg('v2','hn','dn',850000,[option('dn','hn'),names.hn+' · phí tuyến 0 ₫']);
  await leg('v3','dn','hue',600000,fromDn);
  // Huế only has the Huế→dn route: no Huế→Huế, Huế→Hội An or Huế→hn.
  check('Huế pickup offers only the configured Huế→dn route',await returnOptions(v5,'hue'),[option('dn','hue')]);
  await customer.screenshot({path:path.join(out,'hue-return-choices.png'),fullPage:true});
  const beforeNegatives=snapshot(),count=sql('SELECT COUNT(*) FROM bookings');
  for(const [p,d] of [['hue','hoian'],['hue','hn'],['hue','hue']]){
   const r=await quote(v5,p,d);check(`Unconfigured ${p}→${d} quote refused`,r.status,400);check(`Unconfigured ${p}→${d} message`,r.body.message,'Tuyến nhận/trả chưa được doanh nghiệp cho phép.');
  }
  const direct=await req(user,'/bookings','POST',{vehicleId:v5,pickupBranchId:B.hue,returnBranchId:B.hoian,pickupDate:viDate(0),returnDate:viDate(1),expectedTotal:550000});
  check('Unconfigured Huế→Hội An booking refused',direct.status,400);check('Unconfigured route creates no booking',sql('SELECT COUNT(*) FROM bookings'),count);
  // v3 now stands at Huế: a later trip from dn is refused because the car is not there.
  const later=await req(user,'/bookings/quote','POST',{vehicleId:'v3',pickupBranchId:'dn',returnBranchId:B.hue,pickupDate:viDate(3),returnDate:viDate(4)});
  check('Car not at pickup branch refused',later.status,409);check('Car not at pickup branch message',later.body.message,'Xe không ở chi nhánh nhận hoặc chuyến này làm sai nơi nhận của đơn kế tiếp.');
  check('Same car from its new branch quotes',(await req(user,'/bookings/quote','POST',{vehicleId:'v3',pickupBranchId:B.hue,returnBranchId:'dn',pickupDate:viDate(3),returnDate:viDate(4)})).status,200);
  check('Negatives write nothing',snapshot(),beforeNegatives);
  await leg(v5,'hue','dn',550000,[option('dn','hue')]);
  // A disabled route is refused and disappears from the return choices; re-enabling restores it (v4 still free at dn).
  const route=async()=>(await req(null,'/branch-routes')).body.find(r=>r.pickupBranchId==='dn'&&r.returnBranchId===B.hoian);
  const r1=await route();check('Admin disables dn→Hội An',(await req(admin,'/admin/branch-routes','PUT',{pickupBranchId:'dn',returnBranchId:B.hoian,fee:r1.fee,enabled:false,expectedVersion:r1.version})).status,200);
  const disabled=snapshot();const dq=await quote(v4,'dn','hoian');check('Disabled route quote refused',dq.status,409);check('Disabled route message',dq.body.message,'Tuyến nhận/trả đã ngừng phục vụ.');
  check('Disabled route hidden from return choices',await returnOptions(v4,'dn'),fromDn.filter(o=>!o.startsWith(names.hoian)).sort());check('Disabled route refusal writes nothing',snapshot(),disabled);
  const r2=await route();check('Stale route version refused',(await req(admin,'/admin/branch-routes','PUT',{pickupBranchId:'dn',returnBranchId:B.hoian,fee:r2.fee,enabled:true,expectedVersion:r1.version})).status,409);
  check('Admin re-enables dn→Hội An',(await req(admin,'/admin/branch-routes','PUT',{pickupBranchId:'dn',returnBranchId:B.hoian,fee:r2.fee,enabled:true,expectedVersion:r2.version})).status,200);
  check('Re-enabled route quotes again',(await quote(v4,'dn','hoian')).body.oneWayFee,350000);
  await leg(v4,'dn','hoian',500000,fromDn);
  await leg(v6,'hoian','dn',520000,[option('dn','hoian')]);
  check('Each car stands at its last return branch',where(),expectWhere({v1:'hn',v2:'dn',v3:'hue',[v4]:'hoian',[v5]:'dn',[v6]:'dn'}));
  check('Home branches unchanged',sql(`SELECT GROUP_CONCAT(id,'=',home_branch_id ORDER BY id SEPARATOR ';') FROM vehicles WHERE id IN ('v1','v2','v3','${v4}','${v5}','${v6}')`),expectWhere(home));
  check('Six completed one-way legs',sql("SELECT COUNT(*) FROM bookings WHERE status='COMPLETED' AND pickup_branch_id<>return_branch_id"),'6');
  check('Route fees invoiced in total',sql("SELECT SUM(ii.amount) FROM invoice_items ii WHERE ii.name='Phí tuyến nhận/trả'"),String(2*(1500000+800000+350000)));
  check('Runtime errors',errors,[]);
  check('Business schema plus history',sql(`SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${schema}'`),'30');
  fs.writeFileSync(path.join(out,'sql-final.txt'),snapshot());console.log('PASS TS1-ROUTES browser '+checks.length+' assertions');
 }catch(e){try{await customer.screenshot({path:path.join(out,'failure-customer.png'),fullPage:true});}catch{}throw e;}
 finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
