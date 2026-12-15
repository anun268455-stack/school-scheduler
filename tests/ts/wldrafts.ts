/**
 * ทดสอบ workload/src/drafts.ts — ที่เก็บร่างของหน้าหัวหน้ากลุ่ม (ค่าที่ค้างของแถว: ร่างครู · คาบคู่ที่บันทึกไม่สำเร็จ)
 *
 * จุดที่ต้องไม่พลาด: ร่างอยู่รอดเมื่อแถว/หน้าถูกถอด (ที่เก็บอยู่นอก React) แต่ไม่เคยถูกเชื่อเอง —
 * · ร่างที่หมดอายุตาม settlePending (แถวบนเซิร์ฟเวอร์เปลี่ยนจากตอนที่เลือก) ไม่ถูกคืน และไม่กลับมาแม้แถวกลับเป็นสถานะเดิมภายหลัง
 * · ผูกกับรอบเดียว: เข้ารอบอื่น = ร่างของรอบเดิมหายทั้งหมด · การเขียนที่มาจากหน้าของรอบเดิม (บันทึกตอบกลับทีหลัง) ไม่แตะรอบใหม่
 * · "ยืนยันแถวที่เลือก"/กล่องยืนยันการส่ง นับร่างครูของทุกแถวในรายการ รวมแถวที่ไม่อยู่บนจอ
 * · ไม่เขียนลง localStorage/sessionStorage · ออกจากระบบ/หมดเวลาเข้าใช้งาน = ล้าง
 */
import { readFileSync } from "node:fs";
import {
  createDraftStore, draftRowIds, EMPTY_DRAFTS, enterRound, headDrafts, releaseDrafts, roundDrafts, settleDrafts, updateDraft,
  type DraftBook,
} from "../../workload/src/drafts.ts";
import { changeRow, holdPending, teacherDraft, type PendingEdit, type RoundRow } from "../../workload/src/round.ts";

const fails: string[] = [];
const test = (name: string, fn: () => void): void => {
  try { fn(); } catch (e) { fails.push(`${name} — ${(e as Error).message}`); }
};
const eq = (a: unknown, b: unknown): void => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`ได้ ${JSON.stringify(a)} ควรเป็น ${JSON.stringify(b)}`);
  }
};
const ok = (cond: unknown, what: string): void => {
  if (!cond) throw new Error(what);
};

type Held = Pick<RoundRow, "id" | "teacher_id" | "confirmed" | "is_double">;
// แถวจากเทอมก่อน: ครู 7 ยังไม่ยืนยัน
const row = (p: Partial<Held> = {}): Held => ({ id: 1, teacher_id: 7, confirmed: false, is_double: false, ...p });
// หัวหน้าเลือกครู 9 เป็นร่าง (ยังไม่บันทึก)
const teacherPick = (r: Held, teacher: number | null): PendingEdit => changeRow(null, r, { teacher_id: teacher }).pending!;
const set = (book: DraftBook, round: number, id: number, p: PendingEdit | null): DraftBook => updateDraft(book, round, id, () => p);
const entries = (m: ReadonlyMap<number, PendingEdit>): [number, PendingEdit][] => [...m.entries()].sort((a, b) => a[0] - b[0]);

// ── ใส่ / อ่าน / ล้าง ตามแถว ───────────────────────────────────────────
test("เริ่มว่าง ยังไม่เข้ารอบไหน", () => {
  eq(EMPTY_DRAFTS.roundId, null);
  eq(EMPTY_DRAFTS.rows.size, 0);
  eq(roundDrafts(EMPTY_DRAFTS, 1).size, 0);
});

test("ใส่/อ่าน/ล้างร่างทีละแถว · แถวอื่นไม่เปลี่ยน · ตัวเดิมไม่ถูกแก้ (ไม่เปลี่ยนรูปในที่)", () => {
  const b0 = enterRound(EMPTY_DRAFTS, 1);
  const p1 = teacherPick(row(), 9);
  const p2 = teacherPick(row({ id: 2 }), 11);
  const b1 = set(b0, 1, 1, p1);
  const b2 = set(b1, 1, 2, p2);
  eq(entries(roundDrafts(b2, 1)), [[1, p1], [2, p2]]);
  ok(roundDrafts(b2, 1).get(1) === p1, "ต้องได้ตัวที่เก็บเดิม (memo ของแถวใช้ตัวตน)");
  const b3 = set(b2, 1, 1, null);
  eq(entries(roundDrafts(b3, 1)), [[2, p2]]);
  eq(roundDrafts(b2, 1).size, 2); // ตัวก่อนหน้ายังอยู่ครบ
  eq(roundDrafts(b0, 1).size, 0);
});

test("updateDraft: fn ได้ตัวที่เก็บอยู่ (ไม่มี = null) · คืนตัวเดิม = สมุดตัวเดิม · ร่างที่ไม่มีช่องเหลือ = ล้าง", () => {
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, teacherPick(row(), 9));
  let seen: PendingEdit | null | undefined;
  updateDraft(b, 1, 5, (p) => { seen = p; return p; });
  eq(seen, null);
  ok(updateDraft(b, 1, 1, (p) => p) === b, "ไม่เปลี่ยน = ตัวเดิม (ไม่ให้หน้าวาดใหม่เปล่า ๆ)");
  ok(updateDraft(b, 1, 5, () => null) === b, "ล้างแถวที่ไม่มีร่าง = ตัวเดิม");
  const empty = updateDraft(b, 1, 1, (p) => p && { ...p, values: {} });
  eq(roundDrafts(empty, 1).has(1), false);
});

// ── รอบ ──────────────────────────────────────────────────────────────
test("เข้ารอบเดิม = ตัวเดิม ร่างอยู่ครบ · เข้ารอบอื่น = ร่างของรอบเดิมหายทั้งหมด", () => {
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, teacherPick(row(), 9));
  ok(enterRound(b, 1) === b, "รอบเดิมต้องได้ตัวเดิม");
  const other = enterRound(b, 2);
  eq(other.roundId, 2);
  eq(other.rows.size, 0);
  eq(roundDrafts(enterRound(other, 1), 1).size, 0); // กลับมารอบ 1 ร่างไม่กลับมา
});

test("อ่านด้วยรอบที่ไม่ใช่รอบที่เก็บ = ไม่มีร่าง (หน้าของรอบใหม่วาดครั้งแรกก่อนเข้ารอบ)", () => {
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, teacherPick(row(), 9));
  eq(roundDrafts(b, 2).size, 0);
  eq([...draftRowIds(b, 2, [row()])], []);
});

test("เขียนด้วยรอบที่ไม่ใช่รอบที่เก็บ = ไม่ทำอะไร (บันทึกของหน้ารอบเดิมตอบกลับทีหลัง ไม่ล้าง/ไม่ทับร่างของรอบใหม่)", () => {
  const b = set(enterRound(EMPTY_DRAFTS, 2), 2, 1, teacherPick(row(), 9));
  ok(updateDraft(b, 1, 1, () => null) === b, "ล้างจากรอบเดิมต้องไม่แตะ");
  ok(updateDraft(b, 1, 3, () => teacherPick(row({ id: 3 }), 4)) === b, "ใส่จากรอบเดิมต้องไม่แตะ");
  ok(updateDraft(EMPTY_DRAFTS, 1, 1, () => teacherPick(row(), 9)) === EMPTY_DRAFTS, "ยังไม่เข้ารอบ = เขียนไม่ได้");
  ok(releaseDrafts(b, 1, [1], ["teacher_id"]).book === b, "ปล่อยจากรอบเดิมต้องไม่แตะ");
  ok(settleDrafts(b, 1, [row({ teacher_id: 3, confirmed: true })]) === b, "ตัดจากรอบเดิมต้องไม่แตะ");
});

// ── หมดอายุตาม settlePending ──────────────────────────────────────────
test("settleDrafts: แถวบนเซิร์ฟเวอร์เปลี่ยน (ยืนยันจากที่อื่น) → ร่างครูหมดอายุ ถูกลบจากที่เก็บ", () => {
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, teacherPick(row(), 9));
  const after = settleDrafts(b, 1, [row({ confirmed: true })]);
  eq(roundDrafts(after, 1).has(1), false);
});

test("settleDrafts: บางช่องหมดอายุ → เหลือช่องที่ใช้ได้ (ครูถูกยืนยันจากที่อื่น คาบคู่ที่บันทึกไม่สำเร็จยังอยู่)", () => {
  const r = row();
  const p = holdPending(teacherPick(r, 9), r, { is_double: true });
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, p);
  const after = roundDrafts(settleDrafts(b, 1, [row({ confirmed: true })]), 1).get(1);
  eq(after?.values, { is_double: true });
});

test("settleDrafts: ไม่มีอะไรหมดอายุ = ตัวเดิม · แถวที่ไม่อยู่ในรายการ (กลุ่มอื่นของ admin) ไม่แตะ", () => {
  const p1 = teacherPick(row(), 9);
  const p2 = teacherPick(row({ id: 2 }), 11);
  const b = set(set(enterRound(EMPTY_DRAFTS, 1), 1, 1, p1), 1, 2, p2);
  ok(settleDrafts(b, 1, [row(), row({ id: 2 })]) === b, "ทุกร่างยังใช้ได้ต้องได้ตัวเดิม");
  ok(settleDrafts(b, 1, []) === b, "รายการว่างต้องได้ตัวเดิม");
  const after = settleDrafts(b, 1, [row({ id: 2, teacher_id: 3, confirmed: true })]);
  eq(entries(roundDrafts(after, 1)), [[1, p1]]); // แถว 1 ไม่อยู่ในรายการ — ร่างยังอยู่
});

test("ร่างที่หมดอายุแล้วไม่กลับมา แม้แถวกลับเป็นสถานะเดิมภายหลัง (ยืนยันแล้วถูกแก้กลับ)", () => {
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, teacherPick(row(), 9));
  const confirmed = settleDrafts(b, 1, [row({ confirmed: true })]);
  const back = settleDrafts(confirmed, 1, [row()]);
  eq(roundDrafts(back, 1).has(1), false);
  eq([...draftRowIds(back, 1, [row()])], []);
});

test("ร่างที่คืนมาหลังแถวถูกถอดแล้วใส่กลับ: อ่านผ่านกฎเดิม — แถวเปลี่ยนระหว่างถอด = ไม่แสดงร่าง ไม่นับเป็นร่าง", () => {
  // พับการ์ดไว้ แล้ว "ยืนยันแถวที่เลือก"/อีกแท็บยืนยันแถวนั้น: ตัวที่เก็บยังอยู่จนหน้าตัด แต่ทุกที่ที่อ่านต้องตัดสินกับแถวล่าสุด
  const stored = teacherPick(row(), 9);
  const b = set(enterRound(EMPTY_DRAFTS, 1), 1, 1, stored);
  const now = row({ confirmed: true });
  eq(teacherDraft(now, roundDrafts(b, 1).get(1) ?? null), null);
  eq([...draftRowIds(b, 1, [now])], []);
  // แถวเดิม = ร่างยังใช้ได้
  eq(teacherDraft(row(), roundDrafts(b, 1).get(1) ?? null), { teacher_id: 9 });
});

// ── ใส่ครูให้แถวที่เลือก ────────────────────────────────────────────────
test("releaseDrafts: ปล่อยร่างครูของแถวที่ใส่ครูสำเร็จ · คาบคู่ที่ค้างยังอยู่ · released = แถวที่มีร่างครูจริง", () => {
  const r = row();
  const both = holdPending(teacherPick(r, 9), r, { is_double: true });
  const onlyDouble = holdPending(null, row({ id: 2 }), { is_double: true });
  const onlyTeacher = teacherPick(row({ id: 3 }), 4);
  let b = enterRound(EMPTY_DRAFTS, 1);
  b = set(b, 1, 1, both);
  b = set(b, 1, 2, onlyDouble);
  b = set(b, 1, 3, onlyTeacher);
  const out = releaseDrafts(b, 1, [1, 2, 3, 4], ["teacher_id"]);
  eq(out.released, [1, 3]);
  eq(roundDrafts(out.book, 1).get(1)?.values, { is_double: true });
  ok(roundDrafts(out.book, 1).get(2) === onlyDouble, "แถวที่ไม่มีร่างครูต้องไม่ถูกแตะ");
  eq(roundDrafts(out.book, 1).has(3), false);
  // ไม่มีแถวไหนมีร่างครู = ตัวเดิม
  ok(releaseDrafts(out.book, 1, [2, 4], ["teacher_id"]).book === out.book, "ไม่มีอะไรปล่อยต้องได้ตัวเดิม");
});

// ── ชุดแถวที่มีร่างครู (ยืนยันแถวที่เลือกข้าม · กล่องยืนยันการส่งนับ) ─────────
test("draftRowIds: เฉพาะแถวในรายการที่มีร่างครูซึ่งยังใช้ได้ — ไม่ขึ้นกับว่าแถวอยู่บนจอหรือไม่", () => {
  const rows = [row(), row({ id: 2 }), row({ id: 3 }), row({ id: 4 })];
  let b = enterRound(EMPTY_DRAFTS, 1);
  b = set(b, 1, 1, teacherPick(rows[0], 9)); // ร่างครู
  b = set(b, 1, 2, holdPending(null, rows[1], { is_double: true })); // คาบคู่ค้างอย่างเดียว — ไม่ใช่ร่างครู
  b = set(b, 1, 3, teacherPick(rows[2], null)); // ร่าง "เอาครูออก" ก็เป็นร่างครู
  b = set(b, 1, 9, teacherPick(row({ id: 9 }), 5)); // แถวที่ไม่อยู่ในรายการของหน้านี้
  eq([...draftRowIds(b, 1, rows)].sort(), [1, 3]);
  eq([...draftRowIds(b, 1, [row(), row({ id: 3, teacher_id: 2, confirmed: true })])], [1]); // แถว 3 หมดอายุ
  eq(draftRowIds(EMPTY_DRAFTS, 1, rows).size, 0);
});

// ── ที่เก็บของเว็บ (นอก React) ─────────────────────────────────────────
test("createDraftStore: get/update/subscribe · ตัวเดิม = ไม่แจ้ง · เลิกฟังแล้วไม่ได้ยิน · clear = ว่างและแจ้ง", () => {
  const s = createDraftStore();
  ok(s.get() === EMPTY_DRAFTS, "เริ่มว่าง");
  let calls = 0;
  const off = s.subscribe(() => { calls += 1; });
  s.update((b) => enterRound(b, 1));
  eq(calls, 1);
  s.update((b) => enterRound(b, 1)); // ตัวเดิม
  eq(calls, 1);
  s.update((b) => set(b, 1, 1, teacherPick(row(), 9)));
  eq(calls, 2);
  eq(roundDrafts(s.get(), 1).size, 1);
  s.clear();
  eq(calls, 3);
  ok(s.get() === EMPTY_DRAFTS, "ล้างแล้วต้องว่าง (ยังไม่เข้ารอบไหน)");
  s.clear(); // ว่างอยู่แล้ว ไม่แจ้งซ้ำ
  eq(calls, 3);
  off();
  s.update((b) => enterRound(b, 2));
  eq(calls, 3);
});

test("headDrafts: ที่เก็บเดียวของเว็บ เริ่มว่าง", () => {
  ok(headDrafts.get() === EMPTY_DRAFTS, "ต้องเริ่มว่าง");
  ok(typeof headDrafts.clear === "function", "ต้องล้างได้ (ออกจากระบบ)");
});

// ── ที่มาของร่าง: หน่วยความจำของหน้าเว็บเท่านั้น และล้างเมื่อออกจากระบบ ─────────
test("drafts.ts ไม่มี React และไม่เขียน localStorage/sessionStorage (F5 = หาย · เครื่องใช้ร่วมกัน)", () => {
  const src = readFileSync(new URL("../../workload/src/drafts.ts", import.meta.url), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*")).join("\n");
  ok(!/from "react"/.test(code), "ห้าม import react");
  ok(!/localStorage|sessionStorage|indexedDB/.test(code), "ห้ามเก็บร่างในที่เก็บของเบราว์เซอร์");
});

test("App ล้างร่างเมื่อออกจากระบบและเมื่อหมดเวลาเข้าใช้งาน", () => {
  const src = readFileSync(new URL("../../workload/src/App.tsx", import.meta.url), "utf8");
  const logout = src.slice(src.indexOf("const onLogout"), src.indexOf("if (checking)"));
  ok(logout.includes("headDrafts.clear()"), "onLogout ต้องล้างร่าง");
  const expired = src.slice(src.indexOf("setSessionExpiredHandler((message)"), src.indexOf("return () => setSessionExpiredHandler(null)"));
  ok(expired.includes("headDrafts.clear()"), "หมดเวลาเข้าใช้งานต้องล้างร่าง");
});

if (fails.length) {
  for (const f of fails) console.error("FAIL:", f);
  process.exit(1);
}
console.log("ALL PASS");
