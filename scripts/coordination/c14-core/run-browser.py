"""Exact stopped C14 fixture, real JAR/Vite, isolated linked-workflow schema."""
import argparse, hashlib, secrets, importlib.util, json, os, re, socket, subprocess, time, urllib.request, uuid
from pathlib import Path
REPO=Path(__file__).resolve().parents[3];FLAGS=subprocess.CREATE_NO_WINDOW

def resolve_proof(value):
 proof=Path(value).resolve() if value else Path(__file__).with_name('verify-browser.cjs').resolve()
 assert proof.is_relative_to(REPO/'scripts') and proof.is_file(),'Repository browser proof required'
 return proof

# K5d: the search-session proof runs with the same live chat settings, on its own fresh schema and allowance.
AI_CHAT_PROOFS={'verify-ai-chat.cjs','verify-ai-chat-session.cjs','verify-p0-chat.cjs','verify-batch1-chat.cjs','verify-p8-quality-chat.cjs','verify-p6-refusals-chat.cjs','verify-chat-fallback.cjs'}
# A21-FALLBACK: the fallback proof turns the rule-based fallback on and leaves the backend one Gemini call, so every
# later model call is refused by the app's own daily limit (DAILY_LIMIT) and answered by the backend's rules.
FALLBACK_CHAT_SETTINGS='app.ai-chat-fallback-enabled=true\napp.gemini-daily-limit=1\n'
SIX_TURN_CHAT_PROOFS={'verify-ai-chat.cjs','verify-ai-chat-session.cjs'}
# RT-CHAT-LIMIT10 (04/12/2026): the default allowance is now 10; the chat proofs script exactly six questions
# (the 6/6 counter, the last-question notice, the exhausted notice), so they pin the allowance they were written for.
# RM-QWEN (05/12/2026): the local Qwen was removed; the chat proofs run on Gemini and the criteria reader stays off.
AI_CHAT_SETTINGS='app.ai-recommendation-enabled=true\napp.ai-criteria-provider=none\n'
# The itinerary proof needs regional OSRM on 127.0.0.1:5000; the criteria reader stays off to avoid Gemini calls.
ITINERARY_SETTINGS='app.ai-criteria-provider=none\napp.ai-routing-enabled=true\n'
# P4-M4.4 (L9): the remaining-rent proof needs rental balance on; it runs without a deposit (as RentalBalanceRefundHttpTest).
RENTAL_BALANCE_SETTINGS='app.rental-balance-enabled=true\napp.rental-balance-demo=true\n'

# RT-G2: the chat proof runs on Gemini (app.ai-chat-provider=gemini, no fallback); the key reaches only the
# backend process environment, never the properties file or logs. RM-QWEN: gemini is the only chat provider.
CHAT_PROVIDERS=('gemini',)

# P5-BROWSER: the deposit lapse-limit proof needs approved QR deposit holds, so it runs in the same QR DEMO mode.
QR_PROOFS={'verify-qr-deposit.cjs','verify-p5-lapse-limit.cjs'}

def proof_settings(proof, qr=False, synthetic=False, return_policy=False, ai_chat=False, itinerary=False, rental_balance=False, chat_provider=None):
 return_proofs={'verify-return-policy.cjs','verify-return-late.cjs'}
 # The live chat model is only switched on for the bounded chat proof, and only on explicit request.
 assert ai_chat==(proof.name in AI_CHAT_PROOFS),'AI chat proof requires --ai-chat and vice versa'
 assert chat_provider is None or (ai_chat and chat_provider in CHAT_PROVIDERS),'Chat provider applies to the AI chat proof only'
 assert itinerary==(proof.name=='verify-itinerary.cjs'),'Itinerary proof requires --itinerary and vice versa'
 assert rental_balance==(proof.name=='verify-rent-refund-noshow.cjs'),'Rent refund/no-show proof requires --rental-balance and vice versa'
 if rental_balance:
  assert not(qr or synthetic or return_policy or ai_chat or itinerary),'Rental balance proof runs without deposit, return or AI modes'
  return 'app.return-policy-enabled=false\napp.return-settlement-demo=true\n'+RENTAL_BALANCE_SETTINGS
 if itinerary:
  assert not(qr or synthetic or return_policy),'Itinerary proof runs without payment or return modes'
  return 'app.return-policy-enabled=false\napp.return-settlement-demo=true\n'+ITINERARY_SETTINGS
 if ai_chat:
  assert not(qr or synthetic or return_policy),'AI chat proof runs without payment or return modes'
  limit='app.ai-daily-limit=6\n' if proof.name in SIX_TURN_CHAT_PROOFS else ''
  if proof.name=='verify-chat-fallback.cjs':limit+=FALLBACK_CHAT_SETTINGS
  return 'app.return-policy-enabled=false\napp.return-settlement-demo=true\n'+AI_CHAT_SETTINGS+limit+'app.ai-chat-provider='+(chat_provider or 'gemini')+'\n'
 assert not(qr and synthetic),'Choose one payment proof'
 if return_policy:
  assert qr and not synthetic and proof.name in return_proofs,'Return policy requires bounded QR DEMO return proof'
 elif qr:assert proof.name in QR_PROOFS,'QR mode requires bounded DEMO proof'
 if proof.name in return_proofs:assert return_policy,'Return proof requires explicit policy mode'
 if synthetic:assert proof.name=='verify-booking-deposit.cjs','Synthetic payment requires the bounded deposit proof'
 return 'app.return-policy-enabled='+str(return_policy).lower()+'\napp.return-settlement-demo=true\n'

def gemini_key_allowed(chat_provider, itinerary, key_file):
 # G5: a Gemini key reaches the backend for the Gemini chat proof, or for the itinerary proof so the explanation
 # block shows real Gemini wording; never for any other proof, and the Gemini chat proof always needs one.
 # chat_provider is None for every proof other than the chat proof.
 if chat_provider=='gemini':return bool(key_file)
 return itinerary or not key_file

def native_input_path(rel, native):
 # Native evidence of a run with --source-root keys the backend files as 'source-root:<path>' under the
 # checkout result.json names (a clean clone, say); every other key is a file of this repository.
 if rel.startswith('source-root:'):
  root=Path(json.loads((native/'result.json').read_text())['source']['sourceRoot'])
  assert not root.is_relative_to(REPO/'.runtime') and (root/'src/main').is_dir(),'Native source root must be a backend checkout'
  return root/rel.split(':',1)[1]
 return REPO/rel

def add_mail_arguments(parser):
 parser.add_argument('--mail',choices=('dev-log','smtp'),default='dev-log')
 parser.add_argument('--mail-env-file')
 parser.add_argument('--otp-recipient')
 parser.add_argument('--headed',action='store_true')
 parser.add_argument('--manual-otp-timeout-seconds',type=int,default=600)

def property_value(value):
 # Java Properties uses backslash escapes and ISO-8859-1; encode Unicode explicitly.
 encoded=value.encode('utf-16-be')
 units=[int.from_bytes(encoded[i:i+2],'big') for i in range(0,len(encoded),2)]
 return ''.join('\\\\' if n==92 else '\\ ' if n==32 else f'\\u{n:04x}' if n>126 or n<32 else chr(n) for n in units)

def mail_settings(args, proof):
 """Validate before fixture reads/spawns. Only the explicit MAIL allowlist is retained."""
 if not 1 <= args.manual_otp_timeout_seconds <= 1800:raise ValueError('Manual OTP timeout must be 1..1800 seconds')
 if args.otp_recipient and not re.fullmatch(r'[A-Za-z0-9.!#$%&*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+',args.otp_recipient):
  raise ValueError('OTP recipient must be one email address')
 if args.mail=='dev-log':
  if args.mail_env_file:raise ValueError('Mail env file requires SMTP mode')
  if proof.name=='verify-email-otp-smtp.cjs':raise ValueError('SMTP proof requires SMTP mode')
  return 'app.mail.mode=dev-log\n'
 if not args.mail_env_file or not args.otp_recipient:raise ValueError('SMTP requires --mail-env-file and --otp-recipient')
 if proof != (REPO/'scripts/operations/verify-email-otp-smtp.cjs').resolve():raise ValueError('SMTP requires the bounded SMTP proof')
 if not args.headed:raise ValueError('SMTP manual proof requires --headed')
 spec=importlib.util.spec_from_file_location('send_test_otp_mail',REPO/'scripts/operations/send-test-otp-mail.py')
 helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
 try:
  if not Path(args.mail_env_file).is_file():raise ValueError('SMTP settings file is missing')
  values=helper.settings(environ={},env_file=args.mail_env_file)
 except OSError:raise ValueError('Cannot read SMTP settings file') from None
 if not values['MAIL_PORT'].isascii() or not values['MAIL_PORT'].isdigit() or not 1<=int(values['MAIL_PORT'])<=65535:
  raise ValueError('Invalid SMTP port')
 keys={'MAIL_HOST':'host','MAIL_PORT':'port','MAIL_USERNAME':'username','MAIL_PASSWORD':'password','MAIL_FROM_NAME':'from-name'}
 return 'app.mail.mode=smtp\n'+''.join('app.mail.'+keys[k]+'='+property_value(values[k])+'\n' for k in keys)

def browser_environment(args):
 return {'KDRIVE_MAIL_MODE':args.mail,'KDRIVE_OTP_RECIPIENT':args.otp_recipient or '',
         'KDRIVE_HEADED':'1' if args.headed else '0','KDRIVE_MANUAL_OTP_TIMEOUT_SECONDS':str(args.manual_otp_timeout_seconds)}

def backend_output(mail, out):
 if mail=='smtp':
  # SMTP libraries can include addresses/credentials in failures. Keep only a fixed diagnostic.
  (out/'backend.log').write_text('SMTP backend output suppressed to protect mail settings and recipient.\n')
  return subprocess.DEVNULL
 return (out/'backend.log').open('wb')

def scrub_mail_settings(config):
 """After an SMTP run, drop the app.mail.* lines so the SMTP password does not stay in the run's evidence."""
 if config.is_file():
  lines=config.read_text(encoding='utf-8').splitlines(keepends=True)
  config.write_text(''.join(x for x in lines if not x.startswith('app.mail.') or x.startswith('app.mail.mode=')),encoding='utf-8')

def run_browser(proof, args, env, out):
 # Inherit SMTP stdout so the fixed manual prompt is visible immediately; the proof suppresses raw errors.
 try:r=subprocess.run(['node',str(proof)],cwd=REPO,env=env,capture_output=args.mail!='smtp',creationflags=FLAGS,timeout=args.manual_otp_timeout_seconds+180 if args.mail=='smtp' else 600)
 except subprocess.TimeoutExpired:raise RuntimeError('Browser deadline exceeded; private output omitted') from None
 (out/'browser.log').write_bytes(b'SMTP manual proof: see browser assertions; raw output not retained.\n' if args.mail=='smtp' else r.stdout+r.stderr)
 (out/'browser-exit.txt').write_text(str(r.returncode))
 if r.returncode:raise RuntimeError('Browser failure; see browser.log')

def main():
 p=argparse.ArgumentParser();p.add_argument('--backend-evidence',required=True);p.add_argument('--backend-root',required=True);p.add_argument('--evidence',required=True);p.add_argument('--browser-script');p.add_argument('--synthetic-deposit',action='store_true',help='Internal protocol only; never merchant acceptance');p.add_argument('--qr-manual',action='store_true');p.add_argument('--return-policy',action='store_true');p.add_argument('--ai-chat',action='store_true',help='Live Gemini chat proof only');p.add_argument('--itinerary',action='store_true',help='regional OSRM itinerary proof only');p.add_argument('--rental-balance',action='store_true',help='L9 remaining-rent refund and no-show proof only');p.add_argument('--ai-chat-provider',choices=CHAT_PROVIDERS,default=None);p.add_argument('--gemini-key-env-file',help='env file holding GEMINI_API_KEY; only that line is read');add_mail_arguments(p);a=p.parse_args()
 proof=resolve_proof(a.browser_script)
 try:mail_config=mail_settings(a,proof)
 except ValueError as error:p.error(str(error))
 if a.ai_chat and a.ai_chat_provider is None:a.ai_chat_provider='gemini'
 settings=proof_settings(proof,a.qr_manual,a.synthetic_deposit,a.return_policy,a.ai_chat,a.itinerary,a.rental_balance,a.ai_chat_provider)
 assert gemini_key_allowed(a.ai_chat_provider,a.itinerary,a.gemini_key_env_file),'--gemini-key-env-file goes with --ai-chat-provider gemini or --itinerary only'
 if a.itinerary:
  with socket.socket() as s:assert s.connect_ex(('127.0.0.1',5000))==0,'Itinerary proof needs the regional OSRM on 5000 (run through run-routing-proof.py)'
 native=Path(a.backend_evidence).resolve();build=Path(a.backend_root).resolve();out=Path(a.evidence).resolve()
 assert all(x.is_relative_to(REPO/'.runtime') for x in [native,build,out]) and not out.exists()
 f=json.loads((native/'fixture.json').read_text());assert f['name'].startswith('kltn-c14-core-') and f['port']==33676
 assert json.loads((native/'result.json').read_text())['status']=='PASS C14 native scoped'
 password=next(l.split('=',1)[1] for l in (native/'mysql.private.env').read_text().splitlines() if l.startswith('MYSQL_ROOT_PASSWORD='))
 jar=build/'target/kdrive-0.1.0-SNAPSHOT.jar';assert hashlib.sha256(jar.read_bytes()).hexdigest()==json.loads((native/'jar-provenance.json').read_text())['jarSHA256']
 for rel,sha in json.loads((native/'inputs-before.json').read_text()).items():assert hashlib.sha256(native_input_path(rel,native).read_bytes()).hexdigest()==sha,rel
 files=[x for root in ['backend/src','frontend/src','scripts/coordination/c14-core'] for x in (REPO/root).rglob('*') if x.is_file() and '__pycache__' not in x.parts]
 files += [REPO/'frontend'/n for n in ['package.json','package-lock.json','vite.config.js']]
 files.append(proof)
 if a.mail=='smtp':files.append(REPO/'scripts/operations/send-test-otp-mail.py')
 before={x.relative_to(REPO).as_posix():hashlib.sha256(x.read_bytes()).hexdigest() for x in files}
 for port in [33676,8300,5300]:
  with socket.socket() as s:s.bind(('127.0.0.1',port))
 env=os.environ.copy()
 for key in list(env):
  if key.startswith(('SPRING_','VITE_','KDRIVE_TEST_','KDRIVE_MIGRATION_','GEMINI_','AI_CHAT_','KDRIVE_CHAT_','KDRIVE_OTP_','KDRIVE_MANUAL_OTP_','KDRIVE_HEADED','KDRIVE_MAIL_','MAIL_','APP_MAIL_')):env.pop(key)
 if a.gemini_key_env_file and a.itinerary:
  spec=importlib.util.spec_from_file_location('run_chat_live',REPO/'scripts/ai/evaluation/run_chat_live.py');live=importlib.util.module_from_spec(spec);spec.loader.exec_module(live)
  env.update(GEMINI_API_KEY=live.gemini_key(a.gemini_key_env_file))
 if a.ai_chat_provider=='gemini':
  spec=importlib.util.spec_from_file_location('run_chat_live',REPO/'scripts/ai/evaluation/run_chat_live.py');live=importlib.util.module_from_spec(spec);spec.loader.exec_module(live)
  # 15 requests a minute on the free tier: the proof waits 9 s before each question it sends to the model.
  env.update(GEMINI_API_KEY=live.gemini_key(a.gemini_key_env_file),KDRIVE_CHAT_PACE_MS='9000')
 env.update(browser_environment(a))
 env.update(VITE_DATA_MODE='api',VITE_API_BASE_URL='/api/v1',VITE_PROXY_TARGET='http://127.0.0.1:8300',C11_EVIDENCE=str(out),C11_BACKEND_EVIDENCE=str(native),C11_PLAYWRIGHT=str(REPO/'.runtime/phase5-rerun-20261004-1823/playwright/node_modules/playwright'))
 def run(c,cwd=REPO):
  try:r=subprocess.run(c,cwd=cwd,env=env,capture_output=True,creationflags=FLAGS,timeout=600)
  except subprocess.TimeoutExpired:raise RuntimeError('Native command timed out; private arguments omitted') from None
  if r.returncode:raise RuntimeError('Native failure; private output omitted')
  return r.stdout
 inspection=json.loads(run(['docker','inspect',f['name']]))[0]
 spec=importlib.util.spec_from_file_location('mysql_fixture_guard',Path(__file__).with_name('run-mysql.py'))
 guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
 pinned=json.loads((REPO/'.runtime/docker-fixtures/mysql-core.json').read_text())
 assert all(pinned[k]==f[k] for k in ['id','name','volume','port']),'Browser fixture/registry identity mismatch'
 guard.validate_reuse(f,inspection,pinned)
 assert inspection['Id']==f['id'] and not inspection['State']['Running']
 assert [m['Name'] for m in inspection['Mounts'] if m['Destination']=='/var/lib/mysql']==[f['volume']]
 out.mkdir();(out/'inputs-before.json').write_text(json.dumps(before,indent=2));procs=[];handles=[];started=False;result=None
 def spawn(c,label,cwd=REPO):
  h=backend_output(a.mail,out) if label=='backend' else (out/(label+'.log')).open('wb')
  if h!=subprocess.DEVNULL:handles.append(h)
  process=subprocess.Popen(c,cwd=cwd,env=env,stdout=h,stderr=h,creationflags=FLAGS);procs.append(process);return process
 try:
  run(['docker','start',f['name']]);started=True;deadline=time.monotonic()+60
  while time.monotonic()<deadline:
   try:r=subprocess.run(['docker','exec','-e','MYSQL_PWD='+password,f['name'],'mysql','-uroot','-N','-e','SELECT 1'],capture_output=True,creationflags=FLAGS,timeout=10)
   except subprocess.TimeoutExpired:continue
   if r.returncode==0 and r.stdout.strip()==b'1':break
   time.sleep(1)
  else:raise RuntimeError('MySQL readiness deadline')
  marker=(native/'marker.private.token').read_text().strip()
  assert len(marker)==32 and all(c in '0123456789abcdef' for c in marker),'Invalid fixture marker'
  schema='kdrive_c14_browser_'+uuid.uuid4().hex[:12]
  run(['docker','exec','-e','MYSQL_PWD='+password,f['name'],'mysql','-uroot','-e',f"CREATE DATABASE {schema}; INSERT INTO kdrive_c14_meta.__kdrive_test_fixture_marker VALUES((SELECT COALESCE(MAX(id),0)+1 FROM (SELECT id FROM kdrive_c14_meta.__kdrive_test_fixture_marker) t),'{schema}','{marker}');"])
  (out/'browser-schema.txt').write_text(schema)
  config=out/'application.private.properties';config.write_text(f'server.port=8300\nspring.datasource.url=jdbc:mysql://127.0.0.1:33676/{schema}?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC\nspring.datasource.username=root\nspring.datasource.password={password}\napp.jwt-secret=c14-only-test-secret-at-least-32-bytes\napp.seed-enabled=true\napp.seed-password=BranchBookingTestOnly123!\napp.cors-origin=http://127.0.0.1:5300\n{mail_config}app.email-otp-secret={secrets.token_hex(32)}\napp.license-photo-directory={(out/"private-license-photos").as_posix()}\n')
  with config.open('a') as h:h.write(settings)
  if a.qr_manual:
   with config.open('a') as h:h.write('app.deposit-enabled=true\napp.deposit-method=DEMO_QR_MANUAL\napp.payment-reconcile-ms=86400000\n')
  if a.synthetic_deposit:
   with config.open('a') as h:h.write('app.deposit-enabled=true\napp.vnpay-tmn-code=TESTONLY\napp.vnpay-hash-secret=synthetic-secret-not-real-merchant\napp.payment-reconcile-ms=86400000\napp.vnpay-return-url=http://127.0.0.1:5300/user/payment-return\n')
  spawn(['E:/Tools/Java/jdk-21.0.12.1+1/bin/java.exe','-jar',str(jar),'--spring.config.additional-location=file:'+config.as_posix()],'backend')
  (out/'api-build.log').write_bytes(run(['node','node_modules/vite/bin/vite.js','build'],REPO/'frontend'))
  spawn(['node','node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5300','--strictPort'],'frontend',REPO/'frontend')
  deadline=time.monotonic()+90
  while time.monotonic()<deadline:
   assert all(x.poll() is None for x in procs),'Owned service exited'
   try:
    urllib.request.urlopen('http://127.0.0.1:5300',timeout=2).close()
    request=urllib.request.Request('http://127.0.0.1:8300/api/v1/auth/login',data=b'{"email":"admin@example.test","password":"BranchBookingTestOnly123!"}',headers={'Content-Type':'application/json'})
    urllib.request.urlopen(request,timeout=2).close();break
   except OSError:time.sleep(1)
  else:raise RuntimeError('Services readiness deadline')
  run_browser(proof,a,env,out)
  for rel,sha in before.items():assert hashlib.sha256((REPO/rel).read_bytes()).hexdigest()==sha,rel
  result={'status':'PASS browser scoped' if a.browser_script else 'PASS C14 linked browser scoped','proofScript':str(proof.relative_to(REPO)),'assertions':len(json.loads((out/'browser-assertions.json').read_text(encoding='utf-8'))),'sourceMatch':True}
  if a.mail=='smtp':result['checks']=json.loads((out/'browser-assertions.json').read_text(encoding='utf-8'))
 finally:
  for process in reversed(procs):
   if process.poll() is None:process.terminate();process.wait(timeout=20)
  for h in handles:h.close()
  if a.mail=='smtp':scrub_mail_settings(out/'application.private.properties')
  if started:
   assert run(['docker','inspect','--format','{{.Id}}',f['name']]).decode().strip()==f['id'];run(['docker','stop',f['name']]);assert run(['docker','inspect','--format','{{.State.Running}}',f['name']]).decode().strip()=='false'
  for port in [8300,5300]:
   with socket.socket() as s:assert s.connect_ex(('127.0.0.1',port))!=0,'Owned port remains listening'
  (out/'cleanup.json').write_text(json.dumps({'ownedProcessesStopped':all(x.poll() is not None for x in procs),'pids':[x.pid for x in procs],'fixtureStopped':True,'volume':'KEEP'},indent=2))
 if result:(out/'result.json').write_text(json.dumps(result,indent=2))
if __name__=='__main__':main()
