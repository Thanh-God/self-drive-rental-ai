# Isolated core regression runners

These runners exercise real MySQL, application services and desktop UI. They
never target the application's local database at port 33385 or another database
at port 3306. Tests use one dedicated MySQL 8.4 container at port 33676 and fresh
schemas for individual suites. The browser uses backend 8300 and frontend 5300.
All three ports must be free. The verified fixture registered in
`.runtime/docker-fixtures/mysql-core.json` is reused by default, across days and
agents working sequentially. Missing registry or identity/image/mount/marker
drift is a refusal, never an implicit new container. Containers are stopped
afterwards and their volumes are retained; there is no automatic deletion.

For sandbox deposit logic, select `--suites DepositHttpTest MySqlMigrationTest`.
The migration suite covers fresh V12, preserved upgrades through V11→V12 and
the historical partial-migration refusal. The runner requires the XML to run every
`@Test` declared in the copied `MySqlMigrationTest.java` (at least ten; eleven since V13). With matching
native evidence, the desktop proof uses `--synthetic-deposit --browser-script
scripts/operations/verify-booking-deposit.cjs` on `run-browser.py`. This explicit
mode configures synthetic merchant values, delays scheduled provider calls, and
the browser intercepts checkout navigation. Its signed local IPN proves internal
protocol handling only; it is never evidence of a real VNPAY payment/refund.
Real merchant, HTTPS callback, QueryDR and Refund must be accepted separately.

For vehicle administration, select `--suites VehicleAdminHttpServerTest MySqlMigrationTest`
in `run-mysql.py`. The same migration suite checks fresh and upgrade schemas,
preserved data and the historical partial-migration refusal. With that native
evidence and the matching JAR, run `run-browser.py` with
`--browser-script scripts/operations/verify-vehicle-admin.cjs`. This proof uses
native desktop controls for create/edit/delete/cancel/history conflict and action
placement at 1280/1440 pixels. Alternative browser scripts must exist under the
repository's `scripts/` directory; their hashes join the provenance manifest.

Prerequisites: Docker, JDK 21, Maven Wrapper cache, Node/npm dependencies,
Python 3.12 and Playwright Chromium. Configure runtime executable paths in the
runner for the machine being used. Run from the repository root.

For the pilot-location importer, select `--suites LocationPilotImporterMySqlTest`
in `run-mysql.py`. This test starts the real Spring API on a marked MySQL schema
and invokes the repository's Python importer. It checks invalid-input preflight,
read-only dry-run, a deliberately injected HTTP 503 after three persisted
locations, recovery, idempotency, exact-coordinate conflict preservation, and
database/API readback. The proxy injects only the adverse response; successful
requests still reach the real application and MySQL. This is not a source review,
route/snapping proof, vehicle-amenity verification, or approval to apply the pilot
to the website database.

Create a new directory under `.runtime/`, with an exact copy of `backend/src`,
`backend/.mvn`, `backend/pom.xml` and both Maven wrappers in `evidence/backend-copy`.
Also copy `scripts/ai/locations-pilot.json` to `scripts/ai/locations-pilot.json`
beside the backend-copy directory (for example `evidence/scripts/ai/locations-pilot.json`),
preserving its hash. For `LocationPilotImporterMySqlTest`, also copy
`scripts/ai/import_locations_pilot.py` to `evidence/scripts/ai/import_locations_pilot.py`.
The runner refuses missing or hash-mismatched copies and records both source files
in its input provenance. The native test uses the runner's Python interpreter.
Run `verify` on that copy before running native suites. Put the genuine historical
V1/V2 migration snapshot in `evidence/historical-migration` for the failed partial
migration probe. Retrieve it from the appropriate repository revision; do not
modify current migrations or repair failed fixture histories.

```powershell
python scripts/coordination/c14-core/test_guards.py
python scripts/coordination/c14-core/run-mysql.py --backend-root .runtime/<run>/evidence/backend-copy --evidence .runtime/<run>/evidence/native-a
python scripts/coordination/c14-core/verify-refusals.py --backend-root .runtime/<run>/evidence/backend-copy --evidence .runtime/<run>/evidence/refusals
python scripts/coordination/c14-core/run-browser.py --backend-root .runtime/<run>/evidence/backend-copy --backend-evidence .runtime/<run>/evidence/native-a --evidence .runtime/<run>/evidence/browser-a
```

By default the copy must match this repository's `backend/src`. To prove a
different checkout (for example the publication clone of the faculty repository),
pass `--source-root <checkout>/backend`. The root must be a real checkout outside
`.runtime`; the copy must be byte-equal to its `src` in both directions, its inputs
are hashed before and after the run, and `source.json`/`result.json` record the
root, its Git HEAD and whether it was clean. The fixture, registry and evidence
rules are unchanged.

Each output directory must be new. Native assertions require nonempty suites
with zero failures, errors and skips. The native runner verifies an exact fixture
identity and marker before database writes. A retry can use `--reuse-evidence`
with an existing stopped fixture and `--suites` to select affected suites; it does
not erase earlier outputs. Keep the original successful suite outputs as well.

`--new-fixture-reason "<specific approved isolation reason>"` is reserved for a
genuine exception requiring a fresh server. It cannot be combined with
`--reuse-evidence`, and the flag does not itself authorize creation. Registering
an existing fixture requires matching its full ID/name/volume/port with its
original evidence and pinning its Docker image ID. Registry files contain no
credentials and stay ignored/local. The runner reads the existing marker before
creating a new suite schema; it never repairs a missing marker on a reused pool.

The browser creates same-branch and cross-branch rentals through the UI, including
quote acceptance, Staff transitions and customer reviews. It independently reads
SQL snapshots, invoice values, locations, history and incident audit. Report
values come from these actual rentals. To avoid artificial production clocks,
handover waits until the real pickup time; returns are early and retain the
quoted price. Timestamps and report range use the current Vietnam date.

Evidence/configuration stays local and ignored. Private fixture environment files
contain credentials: never commit or publish them. Passing a scoped runner is
not a claim that unrelated providers or optional functionality were tested.

The refusal probe supplies deliberately invalid credentials and expects a specific
guard exception before JDBC startup. Maven exits nonzero for these deliberate
negative cases; the probe verifies the exact exception and does not count an
unrelated connection failure as success. Run Maven-based probes sequentially.

For read-only document permissions and catalog navigation, reuse the completed
browser dataset with a new output directory:

```powershell
python scripts/coordination/c14-core/verify-documents.py --backend-root .runtime/<run>/evidence/backend-copy --backend-evidence .runtime/<run>/evidence/native-a --linked-evidence .runtime/<run>/evidence/browser-a --evidence .runtime/<run>/evidence/documents --browser-script scripts/coordination/c14-core/verify-catalog.cjs
```

This checks the same contract/invoice IDs for Guest, owner, another User, Admin
and Staff at each branch, then verifies brand/search filtering, vehicle details
and the correct booking-form target. It creates no additional bookings and
compares business records before and after the reads. Omit `--browser-script`
to check document permissions without starting Vite.

QR DEMO proof: select `--suites QrDemoHttpTest DepositHttpTest MySqlMigrationTest` for native tests. With matching evidence/JAR, use `--qr-manual --browser-script scripts/operations/verify-qr-deposit.cjs` for desktop. QR mode never configures a merchant or contacts a bank. MySqlMigrationTest has seven methods, including V6 ledger preservation and multiple partial refunds. QR schema versions end at V9; SQL and the metadata-only Java Flyway migration share the same history.

Return settlement: select `ReturnSettlementHttpTest ReturnReceiptHttpTest ReturnPolicyHttpTest QrDemoHttpTest MySqlMigrationTest VehicleAdminHttpServerTest`. Settlement uses a separate ledger; tests must prove duplicate/race/rollback and preserve deposit data.

Schedule protection/warnings: select `ScheduleProtectionHttpTest ScheduleWarningHttpTest ReturnReceiptHttpTest QrDemoHttpTest ConcurrencyAndRaceTest`. The two schedule suites use guarded native schemas when `KDRIVE_TEST_DB_URL` is supplied, otherwise isolated H2. Protection asserts native database identity and exercises return/create and return/handover races with database readback; warnings check role visibility and read-only behavior. Keep UI/browser acceptance separate from this native proof.

For desktop schedule warnings, use `run-browser.py` with the matching native evidence/JAR
and `--browser-script scripts/operations/verify-schedule-warnings.cjs` (no payment flags).
The proof creates four synthetic same-branch calendar bookings in the runner's fresh
marked schema, logs in through the UI at 1440×900, checks Staff/Admin filters and
related links, USER isolation, wrong-branch denial, actual UI return/readback and a
deliberate failed API request. Screenshots and console evidence stay in the new
output directory. This does not enable return policy on the website DB or exercise
the full settlement workflow; native and settlement proofs remain separate.

For same-branch early/on-time return acceptance, use the verified backend copy and
native evidence with `run-browser.py --qr-manual --return-policy --browser-script
scripts/operations/verify-return-policy.cjs` and a new runtime evidence directory.
This explicit mode is restricted to that proof and forces return policy on and
settlement DEMO on in the isolated schema; other proofs keep return policy off.
The early case creates the booking, QR DEMO receipt and handover through UI.
The on-time case uses a labelled past-dated SQL fixture (policy, contract and
handover), then real UI receipt/completion. It does not claim a past UI booking,
change the production clock, enable the website DB, or transfer real money.

Late-return desktop acceptance uses the same explicit `--qr-manual --return-policy`
mode with `--browser-script scripts/operations/verify-return-late.cjs`. It prepares
labelled past-dated same-branch A/B pairs using policy terms from a real quote,
then exercises UI return, partial DEMO receipt, Admin waiver, completion/invoice,
and B handover before/after return; a separate pair proves maintenance still
blocks handover. These dated fixtures have no deposit requirement; no deposit
receipt or bank transfer is claimed. Native settlement tests cover server-side
negative inputs, idempotency, rollback and races separately.

For a logical recovery rehearsal of a completed synthetic late-return dataset:

```powershell
python scripts/coordination/c14-core/test_return_restore.py
python scripts/coordination/c14-core/verify-return-restore.py --linked-evidence .runtime/<run>/browser-a --backend-root .runtime/<verified>/backend-copy --evidence .runtime/<new>/restore-a
```

The restore runner requires the registered stopped pool, exact image/mount/port
and source marker. It dumps only the marked browser schema, copies its synthetic
license photos, restores into a new marked schema, compares every table and photo,
and starts the matching backend with seed and new return-policy creation disabled.
It checks health and unchanged data after startup, then stops its own backend/pool.
Dump, private configuration and photos remain ignored runtime artifacts; never
publish them. All schemas and volumes are retained. This is a fixture recovery
proof, not permission to replace the website database, downgrade migrations or
turn off settlement handling for existing policy snapshots.

QR reconciliation read regression: after building an isolated backend copy with
`mvnw verify`, run the registered MySQL pool with a fresh evidence directory:

```powershell
E:/MT_Python/python312/python.exe -X utf8 scripts/coordination/c14-core/run-mysql.py --backend-root .runtime/<run>/build/backend-copy --evidence .runtime/<run>/native --suites QrDemoHttpTest DepositHttpTest CancelBoundaryTest ConcurrencyAndRaceTest MySqlMigrationTest
```

Prepare the verified historical V1/V2 resources in `<run>/historical-migration`
as required by the runner; do not substitute current migrations for historical
ones. The QR suite checks all three reconciliation GETs, ownership/branch
permissions, unchanged ledger/history/contracts after reads, non-QR omission,
refund and retry classification, failed-contract recovery, and existing QR
processing after the new-deposit flag is disabled. The flag-off test temporarily
changes the test context's configuration fields and restores them in `finally`;
it does not claim to test a process restart or production deployment.
Batch-query limits are covered separately by `QrReconciliationReadServiceTest`.
Native MockMvc/SQL evidence does not constitute browser UI acceptance. Preserve
frontend test/lint/API-demo build evidence only while its inputs are unchanged.

Live AI desktop proofs (Gemini chat; never in the default runs). RM-QWEN (05/12/2026): the local Qwen chat and its live suites were removed; the chat proofs run on Gemini, so they need `--gemini-key-env-file`:

- Chat, advised vehicle and price check: `run-browser.py --ai-chat --gemini-key-env-file <env file> --browser-script scripts/operations/verify-ai-chat.cjs`. The quote step first expects the refusal for a customer without a GPLX, then declares a fixture licence through the API and expects a read-only quote.
- Chat search session (K5d): `run-browser.py --ai-chat --gemini-key-env-file <env file> --browser-script scripts/operations/verify-ai-chat-session.cjs`. A policy question inside a search keeps the session, changing only the pickup day keeps the other criteria, a stop message clears the session for free, a how-to question is answered and selling a car is not a search. It runs on its own fresh schema, so it has its own daily allowance.
- Itinerary preview, save, saved list and detail, with the guest, other-customer, stale (409) and infeasible cases: run through the routing runner, which starts the registered OSRM fixture and passes `--itinerary` to `run-browser.py`: `python scripts/coordination/ai3/run-routing-proof.py ... --itinerary-live --itinerary-scope all --browser-script scripts/operations/verify-itinerary.cjs [--gemini-key-env-file <env file>]` (or `run-suite.py --profile routing --live ... [--gemini-key-env-file <env file>]`). Since G3 the order comes from the backend search, so no Qwen opt-in is needed; `run-browser.py --itinerary` refuses to start without OSRM on 127.0.0.1:5000. G5: the proof checks the "Giải thích" block; with `--gemini-key-env-file` (only its `GEMINI_API_KEY` line is read, and only this proof and the Gemini chat proof accept it) the backend gets a Gemini key and the block shows Gemini wording, otherwise the backend template. Visit hours and durations in this proof are synthetic test facts.

Email OTP (EV1): the browser backend defaults to `app.mail.mode=dev-log` and a random per-run `app.email-otp-secret`; the backend refuses to start without a mail mode. For the sign-up proof select `--suites EmailVerificationHttpTest MySqlMigrationTest` natively, then `run-browser.py --browser-script scripts/operations/verify-email-otp.cjs`. The proof reads the code from the owned backend log (dev-log only, address masked); it never sends email.

## Manual SMTP registration proof

With a verified backend copy/JAR and matching native evidence on the registered,
stopped fixture, use a **new** browser evidence directory:

```powershell
python -X utf8 scripts/coordination/c14-core/run-browser.py --backend-root .runtime/<run>/backend-copy --backend-evidence .runtime/<run>/native --evidence .runtime/<run>/smtp-browser --browser-script scripts/operations/verify-email-otp-smtp.cjs --mail smtp --mail-env-file <local-mail-settings-file> --otp-recipient <your-email> --headed --manual-otp-timeout-seconds 600
```

SMTP requires the explicit SMTP proof, settings file, recipient and `--headed`.
Only `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_NAME`
are loaded from that file (ambient MAIL settings are ignored). Username/password
are required; host/port/from-name default to smtp.gmail.com/587/KDrive. Settings
are escaped into the ignored `application.private.properties` only. Raw SMTP
backend output is suppressed to prevent credential/address disclosure; safe
assertions and runner status remain available. Do not publish the private file.

After the wrong-code check, the visible browser waits for you to enter the code
received in Gmail and click **Xác thực email**. Timeout is 1–1800 seconds (default
600); the OTP itself expires after 10 minutes, and the UI supports resend. The
proof never reads the code from logs or SQL and stores no screenshots, traces,
password, OTP or full recipient in public evidence. `000000` has a 1e-6 chance of
being the real code; in that case the negative assertion fails, not passes.

Current contract permits login before verification and blocks protected operations
with `EMAIL_NOT_VERIFIED`; the proof checks both, then independent UI login after
verification. Registration has no phone field, so the random test phone is saved
through the profile API. SQL readback checks pending/verified state and cleared
OTP hash. The existing source/fixture guards and owned-process cleanup remain in
force, with the volume retained. This manual live proof is invoked directly and
is not included in unattended suite profiles; no manifest allowlist entry is
needed (repository script paths are accepted by the runner).

## Suite runner (TS1)

`run-suite.py` runs one profile of `suite-manifest.json` in order and writes `SUMMARY.json` and `SUMMARY.md` in a new evidence directory under `.runtime`:

```
python -X utf8 scripts/coordination/c14-core/run-suite.py --profile f0-smoke --evidence .runtime/<run>/suite --historical-migration .runtime/<verified>/historical-migration
python -X utf8 scripts/coordination/c14-core/run-suite.py --profile f0-smoke --evidence .runtime/<run>/suite --dry-run
```

- Step kinds: `maven-test` (H2, `-Dtest=`), `maven-verify`, `frontend` (`test`, `lint`, `build`, `build-demo`), `native` (calls `run-mysql.py` with the listed suites; before the first native step the runner makes `backend-copy`, copies the tracked `scripts/ai` files and the historical migrations beside it, and packages the JAR with `-DskipTests`), `browser` (calls `run-browser.py` on the JAR and native evidence of the step named in `needs`; `flags` are the existing proof modes).
- Preflight refuses an existing or non-`.runtime` evidence directory, a missing JDK 21 (`KDRIVE_JDK21`), unknown kinds/flags/frontend commands, native suites not registered in `run-mysql.py`, browser scripts outside `scripts/`, and, when MySQL or browser steps are present, a missing registry, no Docker or busy ports 33676/8300/5300. `DB_URL`, `DB_USER`, `DB_PASSWORD`, `MAIL_MODE`, `EMAIL_OTP_SECRET` and `KDRIVE_TEST_DB_URL` are removed from child environments.
- A step passes only with exit 0 and its evidence: a non-empty surefire report with no failure/error and no skipped method outside `allowSkipped`, a native `result.json` of `PASS C14 native scoped`, or browser assertions plus a cleanup record. A failed, blocked (prerequisite failed) or never-run step makes the profile fail; the summary lists expected, executed and missing steps.
- Proof modes stay locked by script name in `run-browser.py`; a new script that needs QR, return, rental-balance or AI modes needs its own guard change.
- Profiles: `core` (backend verify with the env-gated skips listed by method, frontend test/lint/build api+demo, every MySQL suite natively except the routing ones, every deterministic browser proof; `LocationRouteHttpServerTest` runs on MySQL only through a routing step because `run-mysql.py` needs `--routing-mode` for it), `qr-return-balance` (deposit, QR DEMO, return and remaining-rent suites natively plus their proofs), `routing` (registered OSRM through `ai3/run-routing-proof.py`), plus the earlier `ts1-*` and `f0-smoke` profiles.
- Live steps declare `live: routing` and run only with `--live`. Without it they are `NOT RUN`; with it they are `BLOCKED` when `--graph-dir`/`--graph-manifest` under `.runtime` or the OSRM registry are missing. The routing runner starts only its registered OSRM fixture. The `live: qwen` steps, the `--ai-chat` browser flag in the manifest and the `live-ai` profile were removed with Qwen (RM-QWEN, 05/12/2026). `--itinerary` is not a browser flag here: that proof runs inside a `routing` step.
- Source fingerprint: sha256 over `backend/src`, `backend/pom.xml`, `frontend/src` and package files and `scripts/`, plus HEAD, taken before the run and checked before every step and at the end. A change marks the remaining steps `BLOCKED` and the profile `FAIL`; do not edit those paths while a profile runs.
- Statuses: `PASS`, `FAIL`, `BLOCKED`, `NOT RUN`. Only `PASS` counts; there is no accepted skip status. `maven-verify` reads surefire and failsafe reports.
- Guard tests: `python -X utf8 -m unittest test_suite test_guards` from this folder. They never touch `backend/target` (an earlier test cleared the real reports of a concurrent build).
- H2 skips approved in `core` are the env-gated MySQL-only, live and routing methods. Each one either runs natively in a step of the same profile or is listed in the verify step's `notRunInProfile` with its reason; `validate_manifest` refuses any other skip (TS1 F-G05, option B chosen 27/11/2026). `RouteVersionGuardTest` (concurrent route updates) runs in `native-core`. Not run in `core`: the `CancelBoundary*` live probes (safety guards of the test suite itself), `LocationRouteHttpServerTest` (routing profile, OSRM) and `RetrievalMetricsTest` (opt-in AI report).
