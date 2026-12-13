"""Call actual runner entrypoints; refusals must precede native commands or writes."""
import copy, importlib.util, json, os, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[3]

def load(name):
    spec=importlib.util.spec_from_file_location('c14_'+name,Path(__file__).with_name(name+'.py'))
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

class RunnerGuards(unittest.TestCase):
    def test_migration_suite_count_follows_the_copied_source_and_keeps_the_minimum(self):
        runner=load('run-mysql')
        with tempfile.TemporaryDirectory() as tmp:
            build=Path(tmp);suite=build/'src/test/java/com/carrental/MySqlMigrationTest.java';suite.parent.mkdir(parents=True)
            def declare(n):suite.write_text('class MySqlMigrationTest{\n'+''.join(f' @Test void t{i}(){{}}\n' for i in range(n))+' // @Test in a comment is not a test\n}\n',encoding='utf-8')
            declare(11);self.assertEqual(11,runner.declared_tests(build,'MySqlMigrationTest'))
            runner.assert_migration_suite_complete(build,[11,0,0,0])
            with self.assertRaisesRegex(AssertionError,'ran 10 of 11'):runner.assert_migration_suite_complete(build,[10,0,0,0])
            declare(10);runner.assert_migration_suite_complete(build,[10,0,0,0])
            declare(9)
            with self.assertRaisesRegex(AssertionError,'declares only 9'):runner.assert_migration_suite_complete(build,[9,0,0,0])
            suite.unlink()
            with self.assertRaisesRegex(AssertionError,'Suite source missing'):runner.declared_tests(build,'MySqlMigrationTest')

    def test_browser_reads_source_root_inputs_from_the_native_checkout(self):
        module=load('run-browser')
        with tempfile.TemporaryDirectory() as tmp:
            checkout=Path(tmp)/'clone/backend';(checkout/'src/main').mkdir(parents=True)
            native=Path(tmp)/'native';native.mkdir()
            (native/'result.json').write_text(json.dumps({'source':{'sourceRoot':str(checkout)}}),encoding='utf-8')
            self.assertEqual(checkout/'src/main/resources/application.yml',module.native_input_path('source-root:src/main/resources/application.yml',native))
            self.assertEqual(ROOT/'scripts/ai/locations-pilot.json',module.native_input_path('scripts/ai/locations-pilot.json',native))
            (native/'result.json').write_text(json.dumps({'source':{'sourceRoot':str(Path(tmp)/'missing')}}),encoding='utf-8')
            with self.assertRaisesRegex(AssertionError,'backend checkout'):module.native_input_path('source-root:pom.xml',native)
            (native/'result.json').write_text(json.dumps({'source':{'sourceRoot':str(ROOT/'.runtime/x/backend')}}),encoding='utf-8')
            with self.assertRaisesRegex(AssertionError,'backend checkout'):module.native_input_path('source-root:pom.xml',native)

    def test_gemini_key_reaches_only_gemini_chat_or_itinerary_proofs(self):
        module=load('run-browser')
        self.assertTrue(module.gemini_key_allowed('gemini',False,'k.env'))
        self.assertFalse(module.gemini_key_allowed('gemini',False,None))
        # chat_provider is None for every proof other than the chat proof (RM-QWEN).
        self.assertTrue(module.gemini_key_allowed(None,True,'k.env'))
        self.assertTrue(module.gemini_key_allowed(None,True,None))
        self.assertTrue(module.gemini_key_allowed(None,False,None))
        self.assertFalse(module.gemini_key_allowed(None,False,'k.env'))
    def test_gemini_chat_provider_only_for_chat_proof(self):
        module=load('run-browser');chat=Path('verify-ai-chat.cjs')
        gemini=module.proof_settings(chat,ai_chat=True,chat_provider='gemini')
        self.assertIn('app.ai-chat-provider=gemini\n',gemini)
        # RM-QWEN (05/12/2026): Gemini is the only chat provider; the chat proof names it even when not given.
        self.assertIn('app.ai-chat-provider=gemini\n',module.proof_settings(chat,ai_chat=True))
        self.assertEqual(('gemini',),module.CHAT_PROVIDERS)
        with self.assertRaises(AssertionError):module.proof_settings(chat,ai_chat=True,chat_provider='qwen')
        self.assertNotIn('ai-chat-provider',module.proof_settings(Path('verify-browser.cjs')))
        self.assertNotIn('key',gemini.lower())
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-browser.cjs'),chat_provider='gemini')
        with self.assertRaises(AssertionError):module.proof_settings(chat,ai_chat=True,chat_provider='openai')

    def test_ai_chat_proof_is_explicit_and_exclusive(self):
        module=load('run-browser')
        chat=Path('verify-ai-chat.cjs')
        settings=module.proof_settings(chat,ai_chat=True)
        for line in ('app.ai-recommendation-enabled=true','app.ai-criteria-provider=none'):self.assertIn(line,settings)
        self.assertIn('app.ai-daily-limit=6\n',settings,'the scripted chat proofs spend exactly six questions')
        with self.assertRaises(AssertionError):module.proof_settings(chat)
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-browser.cjs'),ai_chat=True)
        for kwargs in ({'qr':True},{'synthetic':True},{'return_policy':True}):
            with self.assertRaises(AssertionError):module.proof_settings(chat,ai_chat=True,**kwargs)
        self.assertNotIn('qwen',module.proof_settings(Path('verify-browser.cjs')))
        # K5d: the search-session proof keeps the same settings and exclusions.
        session=Path('verify-ai-chat-session.cjs')
        self.assertEqual(settings,module.proof_settings(session,ai_chat=True))
        with self.assertRaises(AssertionError):module.proof_settings(session)
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-ai-chat-other.cjs'),ai_chat=True)
        with self.assertRaises(AssertionError):module.proof_settings(session,ai_chat=True,qr=True)

    def test_p0_chat_uses_default_allowance_and_explicit_exclusive_mode(self):
        module=load('run-browser');proof=Path('verify-p0-chat.cjs')
        self.assertIn(proof.name,module.AI_CHAT_PROOFS)
        # P8: the quality-wish proof is a chat proof on the default allowance.
        self.assertIn('verify-p8-quality-chat.cjs',module.AI_CHAT_PROOFS)
        self.assertNotIn('verify-p8-quality-chat.cjs',module.SIX_TURN_CHAT_PROOFS)
        self.assertEqual(module.SIX_TURN_CHAT_PROOFS,{'verify-ai-chat.cjs','verify-ai-chat-session.cjs'})
        for provider in ('gemini',):
            settings=module.proof_settings(proof,ai_chat=True,chat_provider=provider)
            self.assertNotIn('app.ai-daily-limit',settings)
            self.assertIn('app.ai-chat-provider='+provider+'\n',settings)
            self.assertIn('app.ai-recommendation-enabled=true\n',settings)
            for old in ('verify-ai-chat.cjs','verify-ai-chat-session.cjs'):
                self.assertIn('app.ai-daily-limit=6\n',module.proof_settings(Path(old),ai_chat=True,chat_provider=provider))
        with self.assertRaises(AssertionError):module.proof_settings(proof)
        for kwargs in ({'qr':True},{'synthetic':True},{'return_policy':True},{'itinerary':True},{'rental_balance':True}):
            with self.assertRaises(AssertionError):module.proof_settings(proof,ai_chat=True,**kwargs)

    def test_fallback_chat_proof_alone_turns_the_fallback_on_with_one_gemini_call(self):
        # A21-FALLBACK: only the fallback proof enables the rule-based fallback and caps Gemini at one call.
        module=load('run-browser');proof=Path('verify-chat-fallback.cjs')
        self.assertIn(proof.name,module.AI_CHAT_PROOFS)
        self.assertNotIn(proof.name,module.SIX_TURN_CHAT_PROOFS)
        settings=module.proof_settings(proof,ai_chat=True,chat_provider='gemini')
        for line in ('app.ai-chat-fallback-enabled=true\n','app.gemini-daily-limit=1\n','app.ai-chat-provider=gemini\n'):self.assertIn(line,settings)
        self.assertNotIn('app.ai-daily-limit',settings)
        for other in ('verify-p0-chat.cjs','verify-p8-quality-chat.cjs','verify-p6-refusals-chat.cjs','verify-ai-chat.cjs'):
            other_settings=module.proof_settings(Path(other),ai_chat=True,chat_provider='gemini')
            self.assertNotIn('fallback',other_settings)
            self.assertNotIn('gemini-daily-limit',other_settings)
        with self.assertRaises(AssertionError):module.proof_settings(proof)
        with self.assertRaises(AssertionError):module.proof_settings(proof,ai_chat=True,qr=True)

    def test_rental_balance_proof_is_explicit_and_exclusive(self):
        # P4-M4.4 (L9): rental balance is switched on only for the rent refund/no-show proof, without a deposit.
        module=load('run-browser')
        proof=Path('verify-rent-refund-noshow.cjs')
        settings=module.proof_settings(proof,rental_balance=True)
        for line in ('app.rental-balance-enabled=true','app.rental-balance-demo=true','app.return-policy-enabled=false'):self.assertIn(line,settings)
        for absent in ('deposit','qwen','ai-routing'):self.assertNotIn(absent,settings)
        with self.assertRaises(AssertionError):module.proof_settings(proof)
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-browser.cjs'),rental_balance=True)
        for kwargs in ({'qr':True},{'synthetic':True},{'return_policy':True},{'ai_chat':True},{'itinerary':True}):
            with self.assertRaises(AssertionError):module.proof_settings(proof,rental_balance=True,**kwargs)
        self.assertNotIn('rental-balance',module.proof_settings(Path('verify-browser.cjs')))

    def test_itinerary_proof_is_explicit_and_exclusive(self):
        # Itinerary uses regional OSRM with the AI criteria parser disabled.
        module=load('run-browser')
        proof=Path('verify-itinerary.cjs')
        settings=module.proof_settings(proof,itinerary=True)
        for line in ('app.ai-routing-enabled=true','app.ai-criteria-provider=none'):self.assertIn(line,settings)
        self.assertNotIn('qwen',settings)
        self.assertNotIn('ai-recommendation-enabled',settings)
        with self.assertRaises(AssertionError):module.proof_settings(proof)
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-browser.cjs'),itinerary=True)
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-ai-chat.cjs'),ai_chat=True,itinerary=True)
        for kwargs in ({'qr':True},{'synthetic':True},{'return_policy':True}):
            with self.assertRaises(AssertionError):module.proof_settings(proof,itinerary=True,**kwargs)
        self.assertNotIn('ai-routing-enabled',module.proof_settings(Path('verify-browser.cjs')))
        self.assertNotIn('ai-routing-enabled',module.proof_settings(Path('verify-ai-chat.cjs'),ai_chat=True))

    def test_p5_lapse_proof_runs_in_qr_mode_and_p6_is_a_chat_proof(self):
        module=load('run-browser');proof=Path('verify-p5-lapse-limit.cjs')
        self.assertEqual(module.QR_PROOFS,{'verify-qr-deposit.cjs','verify-p5-lapse-limit.cjs'})
        self.assertIn('enabled=false',module.proof_settings(proof,qr=True))
        with self.assertRaises(AssertionError):module.proof_settings(proof,qr=True,ai_chat=True)
        with self.assertRaisesRegex(AssertionError,'bounded DEMO'):module.proof_settings(Path('verify-other.cjs'),qr=True)
        self.assertIn('verify-p6-refusals-chat.cjs',module.AI_CHAT_PROOFS)
        self.assertNotIn('verify-p6-refusals-chat.cjs',module.SIX_TURN_CHAT_PROOFS)
        with self.assertRaises(AssertionError):module.proof_settings(Path('verify-p6-refusals-chat.cjs'))

    def test_return_policy_mode_is_explicit_and_bounded(self):
        module=load('run-browser'); proof=ROOT/'scripts/operations/verify-return-policy.cjs'
        self.assertEqual(module.proof_settings(proof,qr=True,return_policy=True),'app.return-policy-enabled=true\napp.return-settlement-demo=true\n')
        self.assertEqual(module.proof_settings(Path('verify-browser.cjs')),'app.return-policy-enabled=false\napp.return-settlement-demo=true\n')
        self.assertIn('enabled=false',module.proof_settings(Path('verify-qr-deposit.cjs'),qr=True))
        self.assertIn('enabled=true',module.proof_settings(Path('verify-return-late.cjs'),qr=True,return_policy=True))
        for kwargs in [{},{'qr':True},{'return_policy':True}]:
            with self.assertRaises(AssertionError):module.proof_settings(Path('verify-return-late.cjs'),**kwargs)
        with self.assertRaises(AssertionError):module.proof_settings(Path('unbounded.cjs'),qr=True,return_policy=True)
        for kwargs in [{},{'return_policy':True},{'qr':True},{'qr':True,'synthetic':True,'return_policy':True}]:
            with self.assertRaises(AssertionError):module.proof_settings(proof,**kwargs)
        with self.assertRaisesRegex(AssertionError,'bounded QR DEMO'):
            module.proof_settings(Path('verify-qr-deposit.cjs'),qr=True,return_policy=True)

    def test_return_mode_refused_before_output_or_native(self):
        module=load('run-browser')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            out=Path(directory)/'new'
            with self.assertRaisesRegex(AssertionError,'bounded QR DEMO'):
                self.invoke(module,['--backend-evidence',directory,'--backend-root',directory,'--evidence',str(out),'--return-policy'])
            self.assertFalse(out.exists())

    def test_browser_proof_accepts_repository_script_and_refuses_external_or_missing(self):
        module=load('run-browser')
        proof=ROOT/'scripts/operations/verify-vehicle-admin.cjs'
        self.assertEqual(module.resolve_proof(str(proof)),proof.resolve())
        self.assertEqual(module.resolve_proof(None),Path(__file__).with_name('verify-browser.cjs').resolve())
        for path in [ROOT/'scripts/missing-proof.cjs',ROOT/'frontend/package.json']:
            with self.assertRaisesRegex(AssertionError,'Repository browser proof required'):
                module.resolve_proof(str(path))

    def invoke(self,module,arguments):
        with patch.object(sys,'argv',['runner']+arguments),patch.object(module.subprocess,'run',side_effect=AssertionError('Native command reached')):
            module.main()

    def test_native_refuses_existing_evidence_without_changes(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);sentinel=folder/'keep.txt';sentinel.write_text('caller sentinel')
            with self.assertRaisesRegex(AssertionError,'New runtime evidence'):
                self.invoke(module,['--backend-root',str(folder),'--evidence',str(folder)])
            self.assertEqual(sentinel.read_text(),'caller sentinel');self.assertEqual(list(folder.iterdir()),[sentinel])

    def test_native_refuses_different_backend_before_native_or_output(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);output=folder/'output'
            with self.assertRaises(FileNotFoundError):
                self.invoke(module,['--backend-root',str(folder),'--evidence',str(output),'--suites','VehicleSearchTest','--new-fixture-reason','guard source mismatch test'])
            self.assertFalse(output.exists())

    def test_source_root_must_be_backend_checkout_outside_runtime_before_native_or_output(self):
        module=load('run-mysql')
        self.assertEqual(module.resolve_source_root(None),(ROOT/'backend').resolve())
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);output=folder/'output'
            (folder/'src/main').mkdir(parents=True);(folder/'pom.xml').write_text('<project/>')
            with self.assertRaisesRegex(AssertionError,'not a runtime copy'):
                self.invoke(module,['--backend-root',str(folder),'--evidence',str(output),'--source-root',str(folder)])
            self.assertFalse(output.exists())
        with tempfile.TemporaryDirectory() as outside, tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            output=Path(directory)/'output'
            with self.assertRaisesRegex(AssertionError,'Backend source root required'):
                self.invoke(module,['--backend-root',directory,'--evidence',str(output),'--source-root',outside])
            self.assertFalse(output.exists())

    def test_source_copy_must_match_source_root_in_both_directions(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory() as outside, tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            source=Path(outside);build=Path(directory)
            for root in (source,build):
                (root/'src/main/java').mkdir(parents=True);(root/'src/main/java/A.java').write_text('class A {}')
            (source/'pom.xml').write_text('<project/>')
            module.verify_source_copy(module.resolve_source_root(str(source)),build)
            (build/'src/main/java/A.java').write_text('class A { int drift; }')
            with self.assertRaises(AssertionError):module.verify_source_copy(source,build)
            (build/'src/main/java/A.java').write_text('class A {}');(build/'src/main/java/Extra.java').write_text('class Extra {}')
            with self.assertRaisesRegex(AssertionError,'absent from the source root'):module.verify_source_copy(source,build)
            (build/'src/main/java/Extra.java').unlink();(source/'src/main/java/B.java').write_text('class B {}')
            with self.assertRaises(FileNotFoundError):module.verify_source_copy(source,build)

    def test_external_source_inputs_are_keyed_and_detect_drift(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory() as outside:
            source=Path(outside);(source/'src/main').mkdir(parents=True);(source/'src/main/A.java').write_text('class A {}')
            (source/'pom.xml').write_text('<project/>')
            before=module.inputs(None,(),source)
            self.assertIn('source-root:src/main/A.java',before);self.assertIn('source-root:pom.xml',before)
            self.assertFalse(any(k.startswith('backend/') for k in before))
            module.assert_inputs_unchanged(before,None,(),source)
            (source/'src/main/A.java').write_text('class A { int drift; }')
            with self.assertRaisesRegex(AssertionError,'drift'):module.assert_inputs_unchanged(before,None,(),source)
        self.assertIn('backend/pom.xml',module.inputs())

    def test_browser_refuses_protected_port_before_native_or_output(self):
        module=load('run-browser')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);native=folder/'native';native.mkdir();output=folder/'output'
            fixture=native/'fixture.json';fixture.write_text(json.dumps({'name':'kltn-c14-core-guard','port':33385}))
            original=fixture.read_bytes()
            with self.assertRaises(AssertionError):
                self.invoke(module,['--backend-evidence',str(native),'--backend-root',str(folder),'--evidence',str(output)])
            self.assertEqual(fixture.read_bytes(),original);self.assertFalse(output.exists())

    def test_missing_registry_refuses_at_entrypoint_before_native_or_output(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);output=folder/'new'
            with self.assertRaisesRegex(AssertionError,'No registered fixture'):
                self.invoke(module,['--backend-root',str(folder),'--evidence',str(output),'--fixture-registry',str(folder/'absent.json'),'--suites','VehicleSearchTest'])
            self.assertFalse(output.exists())

    def test_new_fixture_requires_explicit_reason_and_cannot_mix_reuse(self):
        module=load('run-mysql')
        self.assertEqual(module.fixture_source(new_reason='approved server isolation test'),(None,None))
        with self.assertRaisesRegex(AssertionError,'specific approved reason'):
            module.fixture_source(new_reason='')
        with self.assertRaisesRegex(AssertionError,'not both'):
            module.fixture_source(reuse='anything',new_reason='approved server isolation test')

    def test_registry_selects_same_fixture_and_rejects_identity_or_path_drift(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);previous=folder/'previous';previous.mkdir()
            fixture={'id':'a'*64,'name':'kltn-c14-core-test','port':33676,'volume':'vol-test'}
            (previous/'fixture.json').write_text(json.dumps(fixture))
            entry={**fixture,'imageId':'sha256:'+'b'*64,'evidence':previous.relative_to(ROOT).as_posix()}
            registry=folder/'registry.json';registry.write_text(json.dumps(entry))
            self.assertEqual(module.fixture_source(registry=registry),(previous,entry))
            entry['id']='c'*64;registry.write_text(json.dumps(entry))
            with self.assertRaisesRegex(AssertionError,'identity mismatch'):
                module.fixture_source(registry=registry)
            entry['evidence']='../outside';registry.write_text(json.dumps(entry))
            with self.assertRaisesRegex(AssertionError,'Runtime fixture evidence'):
                module.fixture_source(registry=registry)

    def test_live_fixture_metadata_guard_refuses_wrong_target_image_mount_state_or_port(self):
        module=load('run-mysql')
        fixture={'id':'a'*64,'name':'kltn-c14-core-test','port':33676,'volume':'vol-test'}
        actual={'Id':'a'*64,'Name':'/kltn-c14-core-test','Image':'sha256:fixed',
                'State':{'Status':'exited'},'Config':{'Image':'mysql:8.4'},
                'HostConfig':{'PortBindings':{'3306/tcp':[{'HostIp':'127.0.0.1','HostPort':'33676'}]}},
                'Mounts':[{'Type':'volume','Name':'vol-test','Destination':'/var/lib/mysql'}]}
        module.validate_reuse(fixture,actual,{'imageId':'sha256:fixed'})
        for key,value in [('Id','other'),('Image','sha256:other'),('Name','/kltn-phase5-rerun'),('State',{'Status':'running'}),('Config',{'Image':'mysql:8.4.11'}),('Mounts',[]),('HostConfig',{'PortBindings':{}})]:
            changed=copy.deepcopy(actual);changed[key]=value
            with self.assertRaises(AssertionError):module.validate_reuse(fixture,changed,{'imageId':'sha256:fixed'})

    def test_removed_live_qwen_suites_are_gone(self):
        # RM-QWEN (05/12/2026): the live local-Qwen suites were deleted with Qwen.
        module=load('run-mysql')
        self.assertIn('AssistantReviewQuoteFlowHttpTest',module.SUITES)
        self.assertIn('AssistantReviewQuoteFlowHttpTest',module.select_suites(None,{}))
        for gone in ('AssistantReviewQuoteLiveIT','AiChatLiveIT'):self.assertNotIn(gone,module.SUITES)
        self.assertFalse(hasattr(module,'LIVE_QWEN_SUITES'))

    def test_scripted_chat_suites_run_by_default(self):
        module=load('run-mysql')
        default=module.select_suites(None,{})
        for suite in ('AiChatHttpTest','AiChatSearchHttpTest','AiChatMinimalSearchHttpTest'):
            self.assertIn(suite,module.SUITES)
            self.assertIn(suite,default)
        self.assertNotIn('AiChatLiveIT',module.SUITES)

    def test_browser_backend_starts_with_dev_log_mail_and_a_fresh_otp_secret(self):
        # Default remains dev-log; SMTP now requires an explicit bounded manual proof and settings.
        module=load('run-browser')
        import argparse
        parser=argparse.ArgumentParser();module.add_mail_arguments(parser)
        default=module.mail_settings(parser.parse_args([]),Path('verify-browser.cjs'))
        source=(Path(__file__).with_name('run-browser.py')).read_text(encoding='utf-8')
        self.assertEqual('app.mail.mode=dev-log\n',default)
        self.assertIn('{mail_config}app.email-otp-secret=',source)
        self.assertIn('app.email-otp-secret={secrets.token_hex(32)}',source)
        self.assertNotIn('app.mail.mode=smtp',default)

    def test_no_show_and_rental_balance_suites_run_by_default(self):
        # L2/L4: booking-flow suites without live providers are part of the default native set (EV1: email OTP too).
        module=load('run-mysql')
        default=module.select_suites(None,{})
        for suite in ('NoShowWithoutDepositHttpTest','RentalBalanceHttpTest','RentalBalanceDepositHttpTest','HandoverReadingsHttpTest','BusinessCancellationHttpTest','ContractContentHttpTest','ContractAcceptanceHttpTest','ContractAcceptanceRaceTest','ContractRentalBalanceFlowHttpTest','RentalBalanceRefundHttpTest','EmailVerificationHttpTest','EndpointAuthorizationMatrixTest','RoleJourneyHttpTest'):
            self.assertIn(suite,module.SUITES)
            self.assertIn(suite,default)
        self.assertEqual(['RentalBalanceHttpTest'],module.select_suites(['RentalBalanceHttpTest'],{}))

    def test_flyway_history_suite_is_explicit_only(self):
        # KHOA-E13A: accepted by --suites, never part of the default native set.
        module=load('run-mysql')
        self.assertIn('CancelBoundaryFlywayHistoryTest',module.SUITES)
        self.assertNotIn('CancelBoundaryFlywayHistoryTest',module.select_suites(None,{}))
        self.assertIn('MySqlMigrationTest',module.select_suites(None,{}))
        self.assertEqual(['CancelBoundaryFlywayHistoryTest'],module.select_suites(['CancelBoundaryFlywayHistoryTest'],{}))

    def test_itinerary_live_suite_needs_mode_without_env_opt_in(self):
        module=load('run-mysql')
        self.assertIn('ItineraryLivePreviewIT',module.SUITES)
        self.assertNotIn('ItineraryLivePreviewIT',module.select_suites(None,{}))
        module.require_itinerary_live(['RecommendationHttpTest'],None,{})
        for mode in (None,'sideways'):
            with self.assertRaisesRegex(AssertionError,'explicit --routing-mode'):
                module.require_itinerary_live(['ItineraryLivePreviewIT'],mode,{})
        expected={'online':['onlineBackendSearch_MatchesOracleOnRealGraphWithinBudget'],
                  'offline':['offlineOsrmStopped_PreviewIsUnavailableNotInfeasible']}
        self.assertEqual(expected,module.ITINERARY_LIVE_METHODS)
        for mode in expected:
            for scope in ('all','no-qwen'):
                module.require_itinerary_live(['ItineraryLivePreviewIT'],mode,{},scope)
                self.assertEqual(expected[mode],module.itinerary_methods(mode,scope))

    def test_itinerary_scope_rejects_removed_qwen(self):
        module=load('run-mysql')
        for mode in ('online','offline'):
            for scope in ('qwen','some'):
                with self.assertRaisesRegex(AssertionError,'Unknown itinerary scope'):
                    module.itinerary_methods(mode,scope)

    def test_itinerary_live_refusal_precedes_evidence_and_fixture(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);out=folder/'evidence'
            argv=['run-mysql.py','--backend-root',str(folder/'backend-copy'),'--evidence',str(out),'--suites','ItineraryLivePreviewIT']
            with patch.dict(os.environ,{},clear=False), patch.object(module,'fixture_source',side_effect=AssertionError('reached fixture lookup')) as source:
                os.environ.pop('KDRIVE_AI_LIVE_ITINERARY',None)
                with patch.object(sys,'argv',argv):
                    with self.assertRaisesRegex(AssertionError,'explicit --routing-mode'):module.main()
                source.assert_not_called()
                with patch.object(sys,'argv',argv+['--routing-mode','online','--itinerary-scope','qwen']):
                    with self.assertRaises(SystemExit) as error:module.main()
                    self.assertEqual(2,error.exception.code)
                source.assert_not_called()
                for scope in ('all','no-qwen'):
                    with patch.object(sys,'argv',argv+['--routing-mode','online','--itinerary-scope',scope]):
                        with self.assertRaisesRegex(AssertionError,'reached fixture lookup'):module.main()
                self.assertEqual(2,source.call_count)
            self.assertFalse(out.exists())

    def test_itinerary_browser_requires_osrm_without_env_opt_in(self):
        module=load('run-browser')
        argv=['run-browser.py','--backend-root','unused','--backend-evidence','unused','--evidence','unused','--browser-script',str(ROOT/'scripts/operations/verify-itinerary.cjs'),'--itinerary']
        with patch.object(sys,'argv',argv),patch.dict(os.environ,{},clear=False),patch.object(module.socket,'socket') as socket:
            os.environ.pop('KDRIVE_AI_LIVE_ITINERARY',None)
            socket.return_value.__enter__.return_value.connect_ex.return_value=1
            with self.assertRaisesRegex(AssertionError,'regional OSRM on 5000'):module.main()
            socket.return_value.__enter__.return_value.connect_ex.assert_called_once_with(('127.0.0.1',5000))

    def test_pilot_importer_suite_pins_files_at_java_execution_path(self):
        module=load('run-mysql')
        self.assertIn(module.PILOT_IMPORTER_SUITE,module.SUITES)
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);backend=folder/'build-parent'/'backend-copy';backend.mkdir(parents=True)
            copied=backend.parent/'scripts'/'ai'
            copied.mkdir(parents=True)
            output_copies=folder/'different-evidence-parent'/'scripts'/'ai'
            output_copies.mkdir(parents=True)
            for name in module.PILOT_INPUT_NAMES:
                content=(ROOT/'scripts'/'ai'/name).read_bytes()
                (copied/name).write_bytes(content)
                (output_copies/name).write_bytes(content+b' decoy')
            pinned=module.validate_pilot_inputs(backend,[module.PILOT_IMPORTER_SUITE])
            expected_paths={
                path.relative_to(ROOT).as_posix()
                for name in module.PILOT_INPUT_NAMES
                for path in (ROOT/'scripts'/'ai'/name,copied/name)
            }
            self.assertEqual(set(pinned),expected_paths)
            (copied/'locations-pilot.json').write_bytes((copied/'locations-pilot.json').read_bytes()+b' ')
            with self.assertRaisesRegex(AssertionError,'hash mismatch at execution path'):
                module.validate_pilot_inputs(backend,[module.PILOT_IMPORTER_SUITE])
            self.assertEqual(module.validate_pilot_inputs(backend,['VehicleSearchTest']),{})

    def test_native_entrypoint_uses_build_parent_and_refuses_missing_or_drifted_inputs(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            root=Path(directory)

            def snapshot():
                return {
                    path.relative_to(root).as_posix():path.read_bytes()
                    for path in root.rglob('*') if path.is_file()
                }

            for state in ('valid','missing','drifted'):
                with self.subTest(state=state):
                    case=root/state;case.mkdir()
                    backend=case/'build-parent'/'backend-copy';backend.mkdir(parents=True)
                    output_parent=case/'different-evidence-parent'
                    output=output_parent/'native'
                    decoy=output_parent/'scripts'/'ai';decoy.mkdir(parents=True)
                    for name in module.PILOT_INPUT_NAMES:
                        (decoy/name).write_bytes((ROOT/'scripts'/'ai'/name).read_bytes())

                    actual=backend.parent/'scripts'/'ai'
                    if state != 'missing':
                        actual.mkdir(parents=True)
                        for name in module.PILOT_INPUT_NAMES:
                            content=(ROOT/'scripts'/'ai'/name).read_bytes()
                            if state == 'drifted' and name == 'import_locations_pilot.py':
                                content += b'\n# build-side drift\n'
                            (actual/name).write_bytes(content)

                    before=snapshot()
                    arguments=[
                        '--backend-root',str(backend),
                        '--evidence',str(output),
                        '--suites',module.PILOT_IMPORTER_SUITE,
                    ]
                    with patch.object(sys,'argv',['runner']+arguments), \
                            patch.object(module.subprocess,'run') as native, \
                            patch.object(module,'fixture_source',side_effect=RuntimeError('fixture boundary reached')) as fixture:
                        if state == 'valid':
                            with self.assertRaisesRegex(RuntimeError,'fixture boundary reached'):
                                module.main()
                            fixture.assert_called_once()
                        else:
                            expected='Missing staged pilot input' if state == 'missing' else 'hash mismatch at execution path'
                            with self.assertRaisesRegex(AssertionError,expected):
                                module.main()
                            fixture.assert_not_called()
                        native.assert_not_called()

                    self.assertFalse(output.exists())
                    self.assertEqual(snapshot(),before)

    def test_native_input_manifest_detects_staged_file_drift_after_run(self):
        module=load('run-mysql')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            folder=Path(directory);backend=folder/'backend-copy';backend.mkdir()
            copied=backend.parent/'scripts'/'ai';copied.mkdir(parents=True)
            for name in module.PILOT_INPUT_NAMES:
                (copied/name).write_bytes((ROOT/'scripts'/'ai'/name).read_bytes())
            module.validate_pilot_inputs(backend,[module.PILOT_IMPORTER_SUITE])
            before=module.inputs(backend,[module.PILOT_IMPORTER_SUITE])
            (copied/'import_locations_pilot.py').write_bytes(
                (copied/'import_locations_pilot.py').read_bytes()+b'\n# post-run drift\n'
            )
            with self.assertRaisesRegex(AssertionError,'Source or staged pilot input drift'):
                module.assert_inputs_unchanged(before,backend,[module.PILOT_IMPORTER_SUITE])

    def test_browser_refuses_existing_output_without_native_commands(self):
        module=load('run-browser')
        with tempfile.TemporaryDirectory(dir=ROOT/'.runtime') as directory:
            with self.assertRaises(AssertionError):
                self.invoke(module,['--backend-evidence',directory,'--backend-root',directory,'--evidence',directory])

if __name__=='__main__':unittest.main()
