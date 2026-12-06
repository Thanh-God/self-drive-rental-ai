// P2-M2.5 (G8) desktop proof of the itinerary flow: preview -> save -> saved list/detail, with negative cases.
// Real JAR + Vite + MySQL (c14 runner) + regional OSRM (G3: no language model); no response mocking. Run only through
// run-routing-proof.py --itinerary-live --browser-script scripts/operations/verify-itinerary.cjs, which starts the
// registered OSRM fixture and passes --itinerary to run-browser.py. Locations are real pilot coordinates with
// SYNTHETIC opening hours and durations (test facts, not verified visit data).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require(process.env.C11_PLAYWRIGHT),out=process.env.C11_EVIDENCE;
const origin='http://127.0.0.1:5300',api='http://127.0.0.1:8300/api/v1',PASSWORD='BranchBookingTestOnly123!';
const PREVIEW_TIMEOUT=75000,SYNTHETIC='https://example.invalid/synthetic-g8-itinerary-facts';
const PILOT=[['Bảo tàng Điêu khắc Chăm Đà Nẵng',16.0602,108.22317,60],['Danh thắng Ngũ Hành Sơn',16.0043044,108.263527,90],
 ['Bãi biển Mỹ Khê Đà Nẵng',16.05973,108.24647,60],['Cầu Rồng Đà Nẵng',16.0611,108.2232,30]];

function metadata(duration){
 const day={state:'INTERVALS',intervals:[{start:'07:00',end:'18:00',nextDay:false}]};
 const weekly={};for(const d of ['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'])weekly[d]=day;
 const evidence={url:SYNTHETIC,verifiedAt:'2026-10-01T00:00:00Z'};
 return {timezone:'Asia/Ho_Chi_Minh',weekly,exceptions:{},durationMinutes:duration,hoursEvidence:evidence,durationEvidence:evidence};
}

async function main(){
 const checks=[],timings=[],errors=[],consoleErrors=[];
 const check=(name,actual,expected=true)=>{checks.push({name,actual,expected});assert.deepEqual(actual,expected,name);};
 const browser=await chromium.launch({headless:true});
 const tag=crypto.randomBytes(3).toString('hex');
 try{
  // Setup through the real admin API: an isolated category and four pilot points, plus a second customer.
  const setup=await browser.newContext();
  const call=async(method,url,token,data)=>{const r=await setup.request.fetch(api+url,{method,headers:token?{Authorization:'Bearer '+token}:{},data});return {status:r.status(),body:await r.json().catch(()=>null)};};
  const admin=await call('POST','/auth/login',null,{email:'admin@example.test',password:PASSWORD});check('Fixture admin login',admin.status,200);
  const adminToken=admin.body.token;
  const cat=await call('POST','/admin/location-categories',adminToken,{name:'G8 hành trình '+tag});check('Category setup',cat.status,201);
  const ids=[],names={};
  for(const [name,latitude,longitude,duration] of PILOT){
   const label=name+' · G8 '+tag;
   const r=await call('POST','/admin/locations',adminToken,{categoryId:cat.body.id,name:label,latitude,longitude,status:'ACTIVE',metadata:metadata(duration)});
   check('Create '+name,r.status,201);ids.push(r.body.id);names[r.body.id]=label;
  }
  const otherEmail='g8.other.'+tag+'@example.test',otherPassword='G8-'+crypto.randomBytes(12).toString('hex');
  const reg=await call('POST','/auth/register',null,{email:otherEmail,fullName:'Khách khác G8',password:otherPassword});check('Second customer registered',reg.status,201);
  const user=await call('POST','/auth/login',null,{email:'user@example.test',password:PASSWORD});check('Fixture customer login',user.status,200);
  const savedCount=async token=>(await call('GET','/itineraries',token)).body.length;

  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(20000);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
  async function login(email,password){await page.goto(origin+'/login');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Mật khẩu',{exact:true}).fill(password);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(u=>u.pathname!=='/login');}
  async function clear(){await page.goto(origin+'/login');await page.evaluate(()=>{localStorage.removeItem('kdrive.jwt');localStorage.removeItem('kdrive.user');});}
  const tripDate=await page.evaluate(()=>new Date(Date.now()+7*3600000+5*86400000).toISOString().slice(0,10));
  async function preview(label,start,end){
   // DEMO-M2: the planner (ITIN-REDESIGN) names the date "Ngày xuất phát" and shows the time inputs under "Tùy chỉnh".
   await page.getByLabel('Ngày xuất phát',{exact:true}).fill(tripDate);
   await page.getByRole('button',{name:'Tùy chỉnh',exact:true}).click();
   await page.getByLabel('Giờ bắt đầu',{exact:true}).fill(start);await page.getByLabel('Giờ kết thúc',{exact:true}).fill(end);
   // The start location sits in the collapsed "Tùy chọn thêm" section; open it once (the toggle keeps it open after).
   const more=page.locator('details').filter({has:page.getByText('Tùy chọn thêm',{exact:true})});
   if(!(await more.evaluate(d=>d.open)))await more.getByText('Tùy chọn thêm',{exact:true}).click();
   await page.getByLabel('Điểm tham quan đầu tiên',{exact:true}).selectOption(ids[0]);
   const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/ai/itineraries/preview'),{timeout:PREVIEW_TIMEOUT});
   const t=Date.now();await page.getByRole('button',{name:'Lập lịch',exact:true}).click();
   const r=await response;const body=await r.json();
   timings.push({label,status:r.status(),ms:Date.now()-t,result:body.status,planSource:body.planSource,order:body.orderedLocationIds});
   check(label+' HTTP 200',r.status(),200);
   await page.getByRole('button',{name:'Lập lịch',exact:true}).waitFor({timeout:PREVIEW_TIMEOUT});
   return body;
  }

  // Negative: a guest is sent to sign in; the planner is for customers only.
  await page.goto(origin+'/ai/itinerary');await page.waitForURL(u=>u.pathname==='/login');
  check('Guest is sent to login',new URL(page.url()).pathname,'/login');

  // 1. Preview: backend search on real OSRM.
  await login('user@example.test',PASSWORD);await page.goto(origin+'/ai/itinerary');
  await page.locator(`option[value="${ids[0]}"]`).waitFor({state:'attached'});
  const before=await savedCount(user.body.token);
  const ok=await preview('Preview 08:00-17:00','08:00','17:00');
  check('Preview VALIDATED',ok.status,'VALIDATED');
  check('Preview starts at the chosen start',ok.orderedLocationIds[0],ids[0]);
  check('Preview uses only the G8 points',ok.orderedLocationIds.every(id=>ids.includes(id)),true);
  check('Preview within the 65 s frontend timeout',timings[timings.length-1].ms<65000,true);
  // The timeline is shown first; the date line, plan source and explanation sit under the collapsed "Xem chi tiết".
  const timeline=page.getByRole('region',{name:'Lịch tham quan'});await timeline.waitFor();
  await page.getByText('Xem chi tiết',{exact:true}).click();
  await page.getByText('HÀNH TRÌNH KHẢ THI',{exact:false}).first().waitFor();
  const shown=await timeline.locator('h3').allInnerTexts();
  check('Preview shows every stop in order',ok.items.map(i=>i.locationName),shown.filter(t=>Object.values(names).includes(t)));
  check('Preview plan source is the backend search',ok.planSource,'BACKEND_SEARCH');
  check('Preview names who chose the order',await page.getByText('Thứ tự do hệ thống tính',{exact:false}).count()>0,true);
  check('Preview writes nothing',await savedCount(user.body.token),before);
  // G5: the explanation block says who wrote the wording; notes follow the schedule. GEMINI only with a key in the
  // backend environment, otherwise the backend template (fallbackReason recorded in timings for the report).
  const ex=ok.explanation;timings[timings.length-1].explanation=ex&&{source:ex.source,fallbackReason:ex.fallbackReason};
  check('Preview explanation present',Boolean(ex)&&['GEMINI','TEMPLATE'].includes(ex.source),true);
  check('Explanation notes follow the schedule',ex.stops.map(s=>s.locationId),ok.orderedLocationIds);
  const block=page.getByTestId('itinerary-explanation');await block.waitFor();
  check('Explanation block shows its source',await block.getAttribute('data-source'),ex.source);
  check('Explanation label names the writer',(await page.getByTestId('explanation-label').innerText()).includes(ex.source==='GEMINI'?'do Gemini viết':'giải thích mẫu'),true);
  check('Explanation block lists one note per stop',await block.locator('li').count(),ok.items.length);
  check('Explanation block has no links',await block.locator('a').count(),0);
  await block.screenshot({path:path.join(out,'itinerary-explanation-1440.png')});
  await page.screenshot({path:path.join(out,'itinerary-preview-1440.png'),fullPage:true});

  // 2. Save, then open the saved detail.
  const title='G8 hành trình '+tag;
  await page.getByPlaceholder('Đặt tên cho hành trình...',{exact:true}).fill(title);
  const saveResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/itineraries'),{timeout:PREVIEW_TIMEOUT});
  await page.getByRole('button',{name:'Lưu vào tài khoản',exact:true}).click();
  const sr=await saveResponse;const saved=await sr.json();const sent=sr.request().postDataJSON();
  check('Save HTTP 201',sr.status(),201);
  check('Save sends the previewed order and fingerprint',[sent.orderedLocationIds,sent.fingerprint],[ok.orderedLocationIds,ok.fingerprint]);
  check('Save sends and stores the typed title',[sent.title,saved.title],[title,title]);
  await page.getByText('Hành trình đã được lưu thành công!',{exact:true}).waitFor();
  check('Exactly one itinerary added',await savedCount(user.body.token),before+1);
  await page.getByRole('link',{name:'Xem hành trình đã lưu →',exact:true}).click();
  await page.waitForURL(u=>u.pathname==='/user/itineraries/'+saved.id);
  // Wait until the planner (whose timeline repeats the stop names) is gone, then for the loaded detail's first stop.
  await page.getByRole('region',{name:'Lịch tham quan'}).waitFor({state:'detached'});
  await page.getByRole('heading',{level:3,name:ok.items[0].locationName,exact:true}).waitFor();
  check('Detail shows the saved stops in order',(await page.locator('h3').allInnerTexts()).filter(t=>Object.values(names).includes(t)),ok.items.map(i=>i.locationName));
  await page.getByRole('heading',{level:1}).filter({hasText:title}).first().waitFor({timeout:10000}).catch(()=>{});
  check('Detail shows the title',await page.getByRole('heading',{level:1}).allInnerTexts(),[title]);
  await page.screenshot({path:path.join(out,'itinerary-detail-1440.png'),fullPage:true});

  // 3. Saved list.
  await page.goto(origin+'/user/itineraries');await page.getByRole('heading',{name:title,exact:true}).waitFor();
  const card=page.locator('article').filter({has:page.getByRole('heading',{name:title,exact:true})});
  check('List has the itinerary once',await card.count(),1);
  check('List shows the stop count',(await card.innerText()).includes(ok.items.length+' điểm tham quan'),true);
  await card.getByRole('link',{name:'Xem chi tiết hành trình →',exact:true}).click();
  await page.waitForURL(u=>u.pathname==='/user/itineraries/'+saved.id);
  check('List opens the same detail',new URL(page.url()).pathname,'/user/itineraries/'+saved.id);
  await page.screenshot({path:path.join(out,'itinerary-list-1440.png'),fullPage:true});

  // Negative: an admin edit after the preview makes the save a 409 that writes nothing.
  await page.goto(origin+'/ai/itinerary');await page.locator(`option[value="${ids[0]}"]`).waitFor({state:'attached'});
  const again=await preview('Preview before admin edit','08:00','17:00');check('Second preview VALIDATED',again.status,'VALIDATED');
  const edited=again.orderedLocationIds[1];const view=(await call('GET','/admin/locations/'+edited,adminToken)).body;
  const put=await call('PUT','/admin/locations/'+edited,adminToken,{categoryId:view.categoryId,name:view.name+' (đổi)',latitude:view.latitude,longitude:view.longitude,status:view.status,expectedRevision:view.revision,metadata:view.metadata});
  check('Admin edits a stop after the preview',put.status,200);
  const countBeforeStale=await savedCount(user.body.token);
  await page.getByPlaceholder('Đặt tên cho hành trình...',{exact:true}).fill(title+' (cũ)');
  const staleResponse=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/v1/itineraries'),{timeout:PREVIEW_TIMEOUT});
  await page.getByRole('button',{name:'Lưu vào tài khoản',exact:true}).click();
  check('Stale save HTTP 409',(await staleResponse).status(),409);
  await page.getByText('đã thay đổi so với thời điểm xem trước',{exact:false}).waitFor();
  check('Stale save shows the re-preview advice',await page.getByText("Vui lòng bấm 'Lập lịch'",{exact:false}).count()>0,true);
  check('Stale save claims no success',await page.getByText('Hành trình đã được lưu thành công!',{exact:true}).count(),0);
  check('Stale save writes nothing',await savedCount(user.body.token),countBeforeStale);
  await page.screenshot({path:path.join(out,'itinerary-stale-409-1440.png'),fullPage:true});

  // Negative: a window too short for two stops is not feasible and offers no save.
  const tight=await preview('Preview 08:00-08:30','08:00','08:30');
  check('Short window NO_FEASIBLE_PLAN',tight.status,'NO_FEASIBLE_PLAN');
  await page.getByText('KHÔNG CÓ THỨ TỰ KHẢ THI',{exact:true}).waitFor();
  check('No save offered without a feasible plan',await page.getByRole('button',{name:'Lưu vào tài khoản',exact:true}).count(),0);
  check('No explanation without a feasible plan',[tight.explanation,await page.getByTestId('itinerary-explanation').count()],[null,0]);
  check('Infeasible preview writes nothing',await savedCount(user.body.token),countBeforeStale);
  await page.screenshot({path:path.join(out,'itinerary-infeasible-1440.png'),fullPage:true});

  // Negative: another customer can neither open nor list the first customer's itinerary.
  // TS1-LIVE F-L01: since EV1 an unverified account gets 403 EMAIL_NOT_VERIFIED before the ownership check, so the
  // ownership case needs a verified stranger (same pattern as TS1-D in verify-qr-deposit.cjs). The dev-log sender writes
  // the code to backend.log of this run; the code itself is never recorded as evidence.
  check('Unverified stranger blocked before ownership',(await call('GET','/itineraries/'+saved.id,reg.body.token)).status,403);
  let otp=null;for(let i=0;i<50&&!otp;i++){const all=[...fs.readFileSync(path.join(out,'backend.log'),'utf8').matchAll(/OTP email chỉ thử nghiệm \(dev-log\), recipient=\S+ code=(\d{6})/g)];otp=all.length?all[all.length-1][1]:null;if(!otp)await new Promise(r=>setTimeout(r,200));}
  assert.ok(otp,'No OTP line in backend log');
  check('Second customer verifies email',(await call('POST','/auth/email/verify',reg.body.token,{code:otp})).status,200);
  await clear();await login(otherEmail,otherPassword);
  const detailResponse=page.waitForResponse(r=>r.url().endsWith('/api/v1/itineraries/'+saved.id));
  await page.goto(origin+'/user/itineraries/'+saved.id);
  check('Other customer gets 404',(await detailResponse).status(),404);
  // The detail page shows the backend's refusal in its error panel; nothing of the itinerary is rendered.
  await page.getByText('Đang tải chi tiết hành trình...',{exact:true}).waitFor({state:'detached'});
  const refusal=page.locator('.panel.bg-rose-50');await refusal.waitFor();
  check('Other customer sees a refusal panel',(await refusal.innerText()).trim().length>0,true);
  check('Other customer sees no title',await page.getByText(title,{exact:false}).count(),0);
  check('Other customer sees no stop',(await page.locator('h3').allInnerTexts()).filter(t=>Object.values(names).includes(t)),[]);
  await page.goto(origin+'/user/itineraries');await page.getByText('Chưa có hành trình nào được lưu',{exact:true}).waitFor();
  check('Other customer list is empty',await page.getByRole('heading',{name:title,exact:true}).count(),0);
  await page.screenshot({path:path.join(out,'itinerary-other-user-1440.png'),fullPage:true});

  check('No runtime errors',errors,[]);
  // Console errors are only the refused requests this proof provokes (409 and 404), nothing else.
  check('Console errors only from provoked 404/409',consoleErrors.every(m=>/409|404/.test(m)),true);
  await setup.close();
 }finally{
  await browser.close();
  fs.writeFileSync(path.join(out,'browser-assertions.json'),JSON.stringify(checks,null,2));
  fs.writeFileSync(path.join(out,'itinerary-timings.json'),JSON.stringify(timings,null,2));
  fs.writeFileSync(path.join(out,'console.json'),JSON.stringify({errors,consoleErrors},null,2));
 }
 console.log('PASS itinerary '+checks.length+' assertions');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
