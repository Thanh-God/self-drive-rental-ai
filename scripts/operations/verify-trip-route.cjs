// TS9 desktop proof of trip route suggestions (TS8) on the real regional OSRM graph, real JAR + Vite + MySQL.
// Run only through: run-routing-proof.py --browser-script scripts/operations/verify-trip-route.cjs
// (starts the registered OSRM fixture and sets AI_ROUTING_ENABLED=true for run-browser.py).
// Test facts in the isolated fixture schema only: a synthetic "Huế · thử" branch, branch coordinates entered through the
// Admin UI, and synthetic places placed on the routed line (labelled SYNTHETIC; not catalog data). No response mocking.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1',PASSWORD='BranchBookingTestOnly123!';
const DN=[16.0544,108.2022],HUE=[16.4637,107.5909],FAR_HOI_AN=[15.8778,108.3308],NEAR_DN=[16.0611,108.2232];
const SYNTHETIC='https://example.invalid/synthetic-ts9-trip-route-facts',ROUTE_TIMEOUT=60000;
const DAYS=['SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY'];

function metadata(closedDay){
 const weekly={};for(const d of DAYS)weekly[d]=d===closedDay?{state:'CLOSED',intervals:[]}:{state:'INTERVALS',intervals:[{start:'07:00',end:'17:30',nextDay:false}]};
 const evidence={url:SYNTHETIC,verifiedAt:'2026-11-01T00:00:00Z'};
 return {timezone:'Asia/Ho_Chi_Minh',weekly,exceptions:{},durationMinutes:60,hoursEvidence:evidence,durationEvidence:evidence};
}
const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
// RT-TRIPMAP: the status on arrival follows the 07:00–17:30 synthetic hours (closed on the trip weekday for 'early').
const expectedOpen=(arrival,tripDate,closed)=>closed&&arrival.date===tripDate?'CLOSED':mins(arrival.time)<420?'OPENS_LATER':mins(arrival.time)<1050?'OPEN':'CLOSED';
const haversineKm=(a,b)=>{const r=x=>x*Math.PI/180,dl=r(b[0]-a[0]),dn=r(b[1]-a[1]);const h=Math.sin(dl/2)**2+Math.cos(r(a[0]))*Math.cos(r(b[0]))*Math.sin(dn/2)**2;return 2*6371.0088*Math.asin(Math.sqrt(h));};

async function main(){
 const checks=[],errors=[],consoleErrors=[],responses=[];
 const check=(name,actual,expected=true)=>{checks.push({name,actual,expected});assert.deepEqual(actual,expected,name);};
 const browser=await chromium.launch({headless:true});
 const tag=crypto.randomBytes(3).toString('hex');
 try{
  const setup=await browser.newContext();
  const call=async(method,url,token,data)=>{const r=await setup.request.fetch(api+url,{method,headers:token?{Authorization:'Bearer '+token}:{},data,timeout:ROUTE_TIMEOUT});return {status:r.status(),body:await r.json().catch(()=>null)};};
  const login=async email=>{const r=await call('POST','/auth/login',null,{email,password:PASSWORD});check(email+' login',r.status,200);return r.body.token;};
  const admin=await login('admin@example.test'),user=await login('user@example.test'),staff=await login('staff.dn@example.test');

  // Synthetic destination branch on the regional graph, plus an enabled one-way route from dn.
  const hue=await call('POST','/admin/branches',admin,{name:'Huế · thử '+tag,address:'Điểm thử TS9 (không phải chi nhánh thật)'});check('Test branch created',hue.status,200);
  const route=await call('PUT','/admin/branch-routes',admin,{pickupBranchId:'dn',returnBranchId:hue.body.id,fee:1000000,enabled:true,expectedVersion:0});check('dn -> test branch route enabled',route.status,200);

  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(20000);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  page.on('response',r=>{if(r.url().includes('/ai/trip-routes/suggest'))responses.push(r.status());});
  async function signIn(email){await page.goto(origin+'/login');await page.evaluate(()=>{localStorage.removeItem('kdrive.jwt');localStorage.removeItem('kdrive.user');});await page.goto(origin+'/login');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Mật khẩu',{exact:true}).fill(PASSWORD);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(u=>u.pathname!=='/login');}

  // 1. Admin enters coordinates in the branch page; one-sided input is refused in the form and saves nothing.
  await signIn('admin@example.test');await page.goto(origin+'/admin/branches');
  const dnForm=page.getByRole('form',{name:'Tọa độ chi nhánh Đà Nẵng · mẫu'});await dnForm.waitFor();
  check('Branch without coordinates is flagged',await dnForm.getByText('Chưa có tọa độ',{exact:false}).count()>0,true);
  await dnForm.getByLabel('Vĩ độ').fill(String(DN[0]));await dnForm.getByRole('button',{name:'Lưu tọa độ'}).click();
  await dnForm.getByRole('alert').waitFor();check('One coordinate alone is refused',/cả vĩ độ và kinh độ/.test(await dnForm.getByRole('alert').innerText()),true);
  check('Refused input saved nothing',(await call('GET','/admin/branch-coordinates',admin)).body.find(b=>b.branchId==='dn').latitude,null);
  for(const [name,[lat,lon]] of [['Đà Nẵng · mẫu',DN],[hue.body.name,HUE]]){
   const form=page.getByRole('form',{name:'Tọa độ chi nhánh '+name});
   await form.getByLabel('Vĩ độ').fill(String(lat));await form.getByLabel('Kinh độ').fill(String(lon));
   const saved=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().includes('/coordinates'));await form.getByRole('button',{name:'Lưu tọa độ'}).click();
   check('Coordinates saved for '+name,(await saved).status(),200);
   await page.getByRole('form',{name:'Tọa độ chi nhánh '+name}).getByText(`Tọa độ: ${lat}, ${lon}`,{exact:true}).waitFor();
  }
  await page.screenshot({path:path.join(out,'trip-route-admin-coordinates-1440.png'),fullPage:true});

  // 2. The real graph route dn -> test branch, before any place exists: verified, long line, no candidates.
  const bookingDate=await page.evaluate(()=>new Date(Date.now()+7*3600000+10*86400000).toISOString().slice(0,10));
  const closedDay=DAYS[new Date(bookingDate+'T00:00:00Z').getUTCDay()];
  const bare=await call('POST','/ai/trip-routes/suggest',user,{pickupBranchId:'dn',returnBranchId:hue.body.id,date:bookingDate});
  check('Live main route HTTP 200',bare.status,200);check('Live main route VERIFIED',bare.body.status,'VERIFIED');
  const mainKm=bare.body.mainDistanceMeters/1000;
  check('Main route road distance is longer than the straight line and plausible',mainKm>haversineKm(DN,HUE)&&mainKm<200,true);
  check('Routed line has real geometry',bare.body.path.length>=10,true);
  check('Line starts near pickup and ends near return',haversineKm([bare.body.path[0].latitude,bare.body.path[0].longitude],DN)<1.5&&haversineKm([bare.body.path.at(-1).latitude,bare.body.path.at(-1).longitude],HUE)<1.5,true);
  check('Line stays inside the regional graph box',bare.body.path.every(p=>p.longitude>=107.4&&p.longitude<=108.8&&p.latitude>=15.4&&p.latitude<=16.7),true);
  check('No candidates before places exist (only test places count)',bare.body.candidates.filter(c=>c.name.includes(tag)).length,0);
  check('Google Maps link without waypoints',/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&travelmode=driving&origin=16\.0544000%2C108\.2022000&destination=16\.4637000%2C107\.5909000$/.test(bare.body.googleMapsUrl),true);

  // 3. Synthetic places: two on the routed line (one closed on the trip day), one far away, one inactive on the line.
  const cat=await call('POST','/admin/location-categories',admin,{name:'TS9 lộ trình '+tag});check('Category setup',cat.status,201);
  const at=f=>{const p=bare.body.path[Math.floor((bare.body.path.length-1)*f)];return [Number(p.latitude.toFixed(6)),Number(p.longitude.toFixed(6))];};
  const places={};
  for(const [key,[lat,lon],status,closed] of [['early',at(0.3),'ACTIVE',true],['late',at(0.7),'ACTIVE',false],['far',FAR_HOI_AN,'ACTIVE',false],['inactive',at(0.5),'INACTIVE',false],['nearDn',NEAR_DN,'ACTIVE',false]]){
   const name=`Điểm thử ${key} · TS9 ${tag}`;
   const r=await call('POST','/admin/locations',admin,{categoryId:cat.body.id,name,latitude:lat,longitude:lon,status,metadata:metadata(closed?closedDay:'NONE')});
   check('Create place '+key,r.status,201);places[key]={id:r.body.id,name};
  }

  // 4. Customer books dn -> test branch (one-way) and opens the suggestion from the booking page.
  const input={vehicleId:'v1',pickupBranchId:'dn',returnBranchId:hue.body.id,pickupDate:bookingDate,returnDate:await page.evaluate(d=>new Date(Date.parse(d)+2*86400000).toISOString().slice(0,10),bookingDate)};
  // Bookings need a declared GPLX with both photo sides (license-photos.md); synthetic PNG only.
  check('Synthetic licence declared',(await call('PUT','/me/license',user,{licenseNumber:'TS9-'+tag,scheme:'VN_2025',licenseClass:'B',expiresOn:'2030-12-31',automaticOnly:false,version:0})).status,200);
  const blank=await setup.newPage();await blank.setContent('<body style="background:#e8f0ff;font:20px sans-serif">TS9 synthetic licence</body>');const image=await blank.screenshot();await blank.close();
  const lic=await call('GET','/me/license',user);const photos=new FormData();photos.append('version',String(lic.body.version));for(const side of ['front','back'])photos.append(side,new Blob([image],{type:'image/png'}),side+'.png');
  check('Synthetic licence photos uploaded',(await fetch(api+'/me/license/photos',{method:'PUT',headers:{authorization:'Bearer '+user},body:photos})).status,200);
  const quote=await call('POST','/bookings/quote',user,input);if(quote.status!==200)console.error('quote refused: '+JSON.stringify(quote.body));check('Quote one-way trip',quote.status,200);
  const booking=await call('POST','/bookings',user,{...input,expectedTotal:quote.body.total});if(booking.status!==201)console.error('booking refused: '+JSON.stringify(booking.body));check('Booking created',booking.status,201);
  const versionBefore=(await call('GET','/bookings/'+booking.body.id,user)).body.booking.version;
  await signIn('user@example.test');await page.goto(origin+'/user/bookings/'+booking.body.id); await page.getByRole('tab', { name: 'Lộ trình chuyến đi', exact: true }).click();
  const panel=page.getByRole('region',{name:'Gợi ý lộ trình'});await panel.waitFor();
  const first=page.waitForResponse(r=>r.url().endsWith('/ai/trip-routes/suggest'),{timeout:ROUTE_TIMEOUT});
  await panel.getByLabel(/Giờ khởi hành ngày nhận xe/).fill('09:00');
  await panel.getByRole('button',{name:'Xem gợi ý lộ trình cho chuyến này'}).click();
  const plan=await (await first).json();
  check('Booking suggestion VERIFIED',plan.status,'VERIFIED');
  const testIds=plan.candidates.map(c=>c.locationId).filter(id=>Object.values(places).some(p=>p.id===id));
  // nearDn lies ~2.4 km from the pickup branch, i.e. inside the 5 km corridor at the start of the route.
  check('Only active places within the corridor are suggested, in route order',testIds,[places.nearDn.id,places.early.id,places.late.id]);
  for(const key of ['early','late']){const c=plan.candidates.find(x=>x.locationId===places[key].id);
   check(key+' detour verified by OSRM',c.detourStatus,'VERIFIED');check(key+' detour non-negative and small',c.detourMeters>=0&&c.detourMeters<20000,true);}
  check('Closed place is closed on the trip date',plan.candidates.find(c=>c.locationId===places.early.id).hoursOnDate.state,'CLOSED');
  // RT-TRIPMAP: the booked pickup date with the departure time the customer typed (a booking keeps no clock time).
  check('Departure is the booking pickup date',plan.departure.date,bookingDate);
  check('Departure is the time the customer gave',plan.departure.time,'09:00');
  check('No departure is assumed without a time',(await call('POST','/ai/trip-routes/suggest',user,{bookingId:booking.body.id})).body.departure,null);
  for(const key of ['early','late']){const c=plan.candidates.find(x=>x.locationId===places[key].id);
   check(key+' arrival after departure',c.arrival.date>plan.departure.date||mins(c.arrival.time)>=mins(plan.departure.time),true);
   check(key+' arrival status matches the hours',c.arrival.availability,expectedOpen(c.arrival,bookingDate,key==='early'));
   check(key+' weekly hours Monday→Sunday',Object.keys(c.weeklyHours),['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']);
   check(key+' hours source',c.hoursEvidence.url,SYNTHETIC);}
  const late=plan.candidates.find(x=>x.locationId===places.late.id);
  await panel.locator('label strong',{hasText:places.early.name}).waitFor();
  check('Closed note shown',await panel.getByText('Đóng cửa ngày này — cân nhắc trước khi chọn',{exact:false}).count()>0,true);
  check('Far place not shown',await panel.getByText(places.far.name,{exact:true}).count(),0);
  check('Inactive place not shown',await panel.getByText(places.inactive.name,{exact:true}).count(),0);
  check('Route sketch drawn',await panel.locator('svg[aria-label="Sơ đồ tuyến đường"] polyline').count(),1);
  check('Arrival shown for the late place',await panel.getByText('Nếu đi thẳng từ chi nhánh nhận: đến khoảng '+late.arrival.time,{exact:false}).count()>0,true);
  const lateLabel=panel.locator(`div[data-location-id="${places.late.id}"]`);
  await lateLabel.getByText('Giờ mở cửa cả tuần').click();
  check('Weekend hours listed',await lateLabel.getByText('Thứ 7 (cuối tuần): Mở 07:00–17:30',{exact:true}).count()+await lateLabel.getByText('Chủ nhật (cuối tuần): Mở 07:00–17:30',{exact:true}).count(),2);
  check('Hours source linked',await lateLabel.getByRole('link',{name:SYNTHETIC}).count(),1);
  check('Opening the week does not tick the stop',await panel.getByRole('checkbox',{name:new RegExp(places.late.name)}).isChecked(),false);
  check('No embedded Google map without a browser key',await panel.locator('iframe').count(),0);
  await page.screenshot({path:path.join(out,'trip-route-booking-candidates-1440.png'),fullPage:true});

  // 5. Choose both stops (late first): the route is recalculated in route order and the link carries both waypoints.
  for(const key of ['late','early'])await panel.getByRole('checkbox',{name:new RegExp(places[key].name)}).check();
  const second=page.waitForResponse(r=>r.url().endsWith('/ai/trip-routes/suggest'),{timeout:ROUTE_TIMEOUT});
  await panel.getByRole('button',{name:'Tính lại tuyến qua điểm đã chọn'}).click();
  const routed=await (await second).json();
  check('Stops re-routed VERIFIED',routed.status,'VERIFIED');check('Stops in route order',routed.stopIds,[places.early.id,places.late.id]);
  check('Route through stops is at least the main route',routed.distanceMeters>=routed.mainDistanceMeters*0.99,true);
  check('Timetable has both stops in route order',routed.schedule.map(s=>s.locationId),[places.early.id,places.late.id]);
  const abs=m=>(m.date>bookingDate?1440:0)+mins(m.time);
  check('First stop leaves 60 curated minutes after arriving',abs(routed.schedule[0].leave)-abs(routed.schedule[0].arrival),60);
  check('Second stop reached after leaving the first',abs(routed.schedule[1].arrival)>=abs(routed.schedule[0].leave),true);
  check('Return branch reached after the last stop',abs(routed.destinationArrival)>=abs(routed.schedule[1].leave),true);
  check('Timetable statuses match the hours',routed.schedule.map(s=>s.arrival.availability),[expectedOpen(routed.schedule[0].arrival,bookingDate,true),expectedOpen(routed.schedule[1].arrival,bookingDate,false)]);
  const link=await panel.getByRole('link',{name:'Mở trên Google Maps'}).getAttribute('href');
  const wp=new URL(link).searchParams.get('waypoints').split('|');
  const fmt=p=>p.map(v=>v.toFixed(7)).join(',');
  check('Waypoints in route order with stored coordinates',wp,[fmt(at(0.3)),fmt(at(0.7))]);
  check('Link opens in a new tab',await panel.getByRole('link',{name:'Mở trên Google Maps'}).getAttribute('target'),'_blank');
  await panel.getByText(/Qua 2 điểm đã chọn/).waitFor();
  check('Timetable shown',await panel.getByRole('list',{name:'Lịch dự kiến các điểm đã chọn'}).locator('li').count(),2);
  await page.screenshot({path:path.join(out,'trip-route-booking-stops-1440.png'),fullPage:true});

  // 6. Itinerary page, manual mode: the Hà Nội sample branch has no coordinates -> explained refusal; dn -> test branch works.
  await page.goto(origin+'/ai/itinerary'); await page.getByRole('tab', { name: 'Lộ trình chuyến đi', exact: true }).click();const manual=page.getByRole('region',{name:'Gợi ý lộ trình'});await manual.waitFor();
  const form=manual.getByRole('form',{name:'Chọn chuyến'});
  await form.getByLabel('Chi nhánh nhận').selectOption('dn');await form.getByLabel('Chi nhánh trả').selectOption('hn');await form.getByLabel('Ngày đi').fill(bookingDate);
  await form.getByRole('button',{name:'Xem gợi ý lộ trình'}).click();
  await manual.getByRole('alert').waitFor({timeout:ROUTE_TIMEOUT});check('Branch without coordinates is explained',/chưa có tọa độ/.test(await manual.getByRole('alert').innerText()),true);
  await form.getByLabel('Chi nhánh trả').selectOption(hue.body.id);
  await form.getByLabel(/Giờ khởi hành/).fill('08:00');
  const third=page.waitForResponse(r=>r.url().endsWith('/ai/trip-routes/suggest'),{timeout:ROUTE_TIMEOUT});
  await form.getByRole('button',{name:'Xem gợi ý lộ trình'}).click();
  const manualPlan=await (await third).json();
  check('Manual suggestion VERIFIED',manualPlan.status,'VERIFIED');
  check('Manual departure time sent',manualPlan.departure,{date:bookingDate,time:'08:00'});
  await manual.getByText('Khởi hành 08:00',{exact:false}).waitFor();
  await manual.getByRole('link',{name:'Mở trên Google Maps'}).waitFor();
  await page.screenshot({path:path.join(out,'trip-route-itinerary-manual-1440.png'),fullPage:true});

  // 7. Round trip on the real graph: the place near the branch has a verified out-and-back detour.
  const loop=await call('POST','/ai/trip-routes/suggest',user,{pickupBranchId:'dn',returnBranchId:'dn',date:bookingDate});
  check('Loop VERIFIED',loop.body.mode+'/'+loop.body.status,'LOOP/VERIFIED');
  const near=loop.body.candidates.find(c=>c.locationId===places.nearDn.id);
  check('Near place offered on the round trip with a verified out-and-back',near&&near.detourStatus==='VERIFIED'&&near.detourMeters>0,true);
  check('Far place not on the round trip',loop.body.candidates.some(c=>c.locationId===places.far.id),false);

  // 8. Refusals: staff, unverified customer, a stop outside the suggestions; refused requests change nothing.
  check('Staff refused',(await call('POST','/ai/trip-routes/suggest',staff,{bookingId:booking.body.id})).status,403);
  const email=`ts9.${tag}@example.test`,reg=await call('POST','/auth/register',null,{email,fullName:'Khách TS9',password:'Ts9-'+crypto.randomBytes(12).toString('hex')});
  check('Unverified customer refused',(await call('POST','/ai/trip-routes/suggest',reg.body.token,{bookingId:booking.body.id})).status,403);
  check('Stop outside suggestions refused',(await call('POST','/ai/trip-routes/suggest',user,{bookingId:booking.body.id,stopIds:[places.far.id]})).status,400);
  check('Booking unchanged by suggestions',(await call('GET','/bookings/'+booking.body.id,user)).body.booking.version,versionBefore);

  check('No runtime errors',errors,[]);
  // The only console error expected is the provoked 409 for the branch without coordinates.
  check('Console errors only from the provoked 409',consoleErrors.every(m=>/409/.test(m)),true);
  await setup.close();
 }finally{
  await browser.close();
  fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
  fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({errors,consoleErrors,suggestStatuses:responses},null,2));
 }
 console.log('PASS trip route '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
