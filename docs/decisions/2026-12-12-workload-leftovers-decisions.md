<!-- สำเนาสมุดงาน (ledger) ของ subagent-driven-development สำหรับแผน docs/superpowers/plans/2026-12-12-workload-leftovers.md — ต้นฉบับอยู่ใต้ .superpowers/ ซึ่ง .gitignore กันไว้และหายไปพร้อมเครื่อง -->
# SDD ledger — plan: docs/superpowers/plans/2026-12-12-workload-leftovers.md

Spec: none separate — the user said "โอเคทำต่อให้จบเลย" after path ข shipped. The plan's sources (HANDOFF "ทำต่อจากตรงนี้" + decisions ledgers) act as the spec; rulings are provisional against those.
Base: main 94198c4 · plan commit 1151ab5 · branch claude/claude-code-workload-status-z0w49p · baseline tests/run.sh 36/0
Rig: PG16 on 127.0.0.1:54329 db wltest (trust, user postgres) · venv /tmp/wl-venv

## Pre-flight scan
| Pair / task | Shared file or interface | Finding |
|---|---|---|
| T1 × T2 | mock_api.py (different functions: round view/close/history vs line/option update, seed, prefill, running reasons) | no conflict |
| T1 × T3 | workload/src/round.ts (T1 adds closeRoundNote/amendIdAfterReload; T3 may add draft-store helpers) | no conflict; T3 may put helpers in a new file |
| T1 × T4 | workload pages (T1 RoundsPage text; T4 global tokens/.input class, Chip, AppShell, LoginPage) | no conflict |
| T3 × T4 | HeadFillPage could use input classes | T4 edits tokens/class definitions, not HeadFillPage logic — no conflict |
| T1 self | tests named vs code: running flag, close text, LIMIT 50, amendAction, closeRoundNote, amendIdAfterReload, amendNotes | consistent |
| T2 self | tests vs code: line/option move, seed guard, prefill siblings, running reasons | consistent |
| T3 self | design choice deferred to Step 1 (page map vs module store) | consistent; implementer decides by reading whether tabs unmount the page |
| T4 self | no unit tests (CSS/labels) — verification = contrast numbers + build + screenshots | acceptable for styling |
Rulings: none needed.

Task 1: dispatched implementer (sonnet) BASE 1151ab5
Task 1: implementer DONE f59f9e1 (36/0, lint+build ok, live /rounds not checked: 401 no admin login)
Task 1: review (sonnet) ✅ spec · Approved · 0 C/I · ⚠️ live payload → controller checked on rig: GET /rounds running=True, GET /rounds/{id} running=True, plan-updates 200 [] (rig has round 1/2568 preparing + curricula 1/2568 and 1/2569)
- T1: minor (deferred → final triage): m1 close-400 test reads source text instead of calling the route · m2 manual §8 step 7 changelog sentence "กล่องปิดรอบไม่บอกว่า ถาวร แล้ว" + §11ก long bullet · m3 amendSent ref stays true if reload errors
Task 1: complete (commits 1151ab5..f59f9e1, review clean)
Task 2: dispatched implementer (sonnet) BASE f59f9e1
Task 2:
Task 2: implementer DONE_WITH_CONCERNS bbcb3db (36/0; live PG move line/option ok; seed 409 FakeCur only; preparing-round sync creates unconfirmed rows)
Task 2: review dispatched (opus — lock-order risk)
Task 2: review (opus) ✅ spec · Approved · 0 C/I · lock order checked (round row NO KEY UPDATE vs FOR SHARE queues first) · ⚠️ live move claimed by implementer
- T2: minor (deferred → final triage): m1 blocked round list shows two near-identical "not loaded" reasons (18626 concatenates _term_running_reasons + TERM_FROM_ROUND_BLOCKED) · m2 seed 409 hint "ตั้งต้นก่อนเปิดรอบ หรือแก้ทะเบียนวิชา" wrong (copy takes source term's departments) · m3 option log "ยกเลิกการยืนยัน 1 ครูที่ย้ายไป" wording · m4 "teachers stay" test asserts on rows without teachers · m5 _wl_move_effects UPDATEs not scoped by round_id · m6 seed refusal untested for source=timetable · note: new line/option added to an approved dept during filling doesn't reopen it (pre-existing)
Task 2: complete (commits f59f9e1..bbcb3db, review clean)
Task 3: dispatched implementer (opus) BASE bbcb3db
Task 3:
Task 3: implementer DONE 5614f72 (37/0; browser: collapse/filter/tab survive, bulk confirm skips collapsed draft psql 33|92|f, F5/logout clear) · added notice for failed double-period value on remount · session expiry clears drafts
Task 3: review dispatched (opus)
Task 3: review (opus) ✅ spec · Approved · 0 C/I · risks a–e verified (settle before show/count/save; clear on logout/expiry; no render loop; limitation not wider than before)
- T3: minor (deferred → final triage): m1 in-flight save not tracked across remount (draft shows "บันทึกครู" enabled + double-period note says not saved during flight) · m2 bulk reads then writes store outside update(fn) · m3 App source-guard tests slice by indexOf markers · m4 pending is_double without error now shows note (disclosed) · m5 admin opening old round's dept drops current round's drafts
Task 3: complete (commits bbcb3db..5614f72, review clean)
Task 4: dispatched implementer (sonnet) BASE 5614f72
Task 4:
Task 4: implementer DONE 8936dd3 (37/0, both builds) · report file missing → controller wrote it from hand-back · checkboxes not measured
Task 4: review dispatched (sonnet)
Task 4: review (sonnet) ✅ spec · Approved · 0 C/I · contrast recomputed 3.76/3.40/4.98 · no form control left on --line · ⚠️ screenshots → controller viewed t4-after-headfill-1024 (borders firmer, nothing heavy) · ⚠️ viewing semantics → store comment 283: viewingTerm = closed term being viewed
- T4: minor (deferred → final triage): m1 checkbox unchecked border browser-defined (not tokenised) · m2 focus-visible class placed mid-string (cosmetic)
Task 4: complete (commits 5614f72..8936dd3, review clean)
FINAL: whole-branch review dispatched (opus) range 94198c4..8936dd3
FINAL:
FINAL: review (opus) Ready to merge: Yes · 0 C/I · minors 1–5 + deferred triage all "can wait" · tests 37/0, lint, tsc clean (worktree)
- FINAL: minor (deferred): m2 amend button hidden with no reason when SCHOOL_CONFIG has no usable year/term (all rounds running=false) · m3 _term_running_identity ignores data-not-loaded (default 1/2568 counts as running) · m5 POST /api/terms round_id while blocked now returns the new "not loaded" text (note only)
Ruling: one fix wave for the cheap user-visible minors (FINAL m1 manual §7 move side-effects · FINAL m4 CurriculumPage "แก้ไม่ได้อีก" wording · T1 m2 manual changelog phrase · T2 m1 duplicate not-loaded reason · T2 m2 seed 409 hint · T2 m3 option log wording · T2 m4 teachers-stay test) even though the reviewer said they can wait — the user asked to finish the leftovers, and each is a one-line text/test change — cost if wrong: a few minutes of rework
Ruling: FINAL m2 (no reason when amend hidden) not fixed — a muted line on every closed round of other semesters would be noise, and the case needs a broken settings page — cost if wrong: an admin with bad year/term settings sees no amend button and no hint
Ruling: FINAL m3 (_term_running_identity while data not loaded) not fixed — changes path ข behaviour of the amend route and its 409 text would then wrongly say the program isn't on a running semester; needs a 1/2568 round to matter — cost if wrong: an admin could reopen a 1/2568 round during the few seconds after a server wake
FINAL: fix wave DONE d7d70b0 (37/0, lint+build) — scoped re-review dispatched (sonnet)
FINAL: re-review (sonnet) Clean · 7/7 addressed (item 2 split PARTIAL, cosmetic)
- FINAL fix: minor (deferred): manual §11ก line 37 still one long sentence · _wl_move_effects branches wording on what != "แถว"
