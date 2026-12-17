/**
 * ทดสอบ utils/teacherSlots — ครูสอนร่วมหลายคน + ตารางติดตาม
 *
 *   "เพิ่มครูสอนร่วมไปอีก โดยมีรูปบวกเพิ่มหลังชื่ออีก"
 *   "ตารางติดตาม … ในตารางของนักเรียนจะเห็นแค่ครูคนแรก" (ใช้กับรองผู้อำนวยการ)
 *
 * ผู้ติดตามไม่ว่างในคาบที่ติดตาม และคาบขึ้นบนตารางของตัวเอง แต่ไม่นับเป็นคาบสอน
 */
import {
  teachesSlot, followsSlot, busyInSlot, busyTeacherIds, slotsForTeacher,
  slotsOnSheet, slotTeacherNames, teachingTogether,
} from "../../frontend/src/utils/teacherSlots.ts";
import type { TimetableSlot } from "../../frontend/src/types/index.ts";

let n = 0;
const ok = (cond: boolean, what: string): void => {
  n++;
  if (!cond) { console.error("FAIL:", what); process.exit(1); }
};
const eq = (a: unknown, b: unknown, what: string): void =>
  ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

const slot = (o: Partial<TimetableSlot>): TimetableSlot =>
  ({ id: 0, day: 0, period: 1, group_id: 1, subject_id: 1, teacher_id: 1, ...o }) as TimetableSlot;

// ── ครูสอนร่วมหลายคน ──
const a = slot({ id: 1, teacher_id: 1, co_teacher_id: 2, more_co_teacher_ids: [3, 4],
  teacher_name: "ก", co_teacher_name: "ข", more_co_teacher_names: ["ค", "ง"] });
ok(teachesSlot(a, 3) && teachesSlot(a, 4), "ครูสอนร่วมคนที่สามขึ้นไปสอนคาบนี้");
ok(!teachesSlot(a, 5), "คนอื่นไม่ได้สอน");
eq(slotTeacherNames(a), ["ก", "ข", "ค", "ง"], "ชื่อครบทุกคนตามลำดับ");
eq(busyTeacherIds(a), [1, 2, 3, 4], "ทุกคนไม่ว่าง");
ok(teachingTogether(slot({ more_co_teacher_ids: [9] })), "มีแค่ครูสอนร่วมเพิ่มก็ถือว่าสอนร่วม");
eq(slotsForTeacher([a], 4).length, 1, "นับเป็นคาบสอนของครูสอนร่วมเพิ่ม");

// ── ตารางติดตาม ──
const b = slot({ id: 2, day: 1, period: 2, teacher_id: 1, follower_ids: [7], follower_names: ["รอง"] });
const c = slot({ id: 3, day: 2, period: 3, teacher_id: 7 });
ok(followsSlot(b, 7) && !teachesSlot(b, 7), "ผู้ติดตามไม่ใช่ผู้สอน");
ok(busyInSlot(b, 7), "ผู้ติดตามไม่ว่าง");
ok(!busyInSlot(b, 8), "คนอื่นว่าง");
eq(busyTeacherIds(b), [1, 7], "ผู้ติดตามอยู่ในรายชื่อตรวจคาบชน");
ok(!slotTeacherNames(b).includes("รอง"), "ชื่อผู้ติดตามไม่ขึ้นเป็นผู้สอน");
eq(slotsForTeacher([b, c], 7).map((s) => s.id), [3], "ไม่นับคาบติดตามเป็นคาบสอน");
eq(slotsOnSheet([b, c], 7).map((s) => s.id).sort(), [2, 3], "ตารางของผู้ติดตามมีทั้งคาบตัวเองและคาบที่ติดตาม");

// คาบกิจกรรมหลายห้องในช่องเดียว ขึ้นครั้งเดียว
const act = [4, 5, 6].map((id) => slot({ id, day: 3, period: 5, group_id: id,
  activity_key: "scout", follower_ids: [7] }));
eq(slotsOnSheet(act, 7).length, 1, "คาบกิจกรรมที่ติดตามขึ้นครั้งเดียวต่อช่อง");

// ไม่ใช้ฟีเจอร์ = เหมือนเดิม
const plain = slot({ id: 9, teacher_id: 1, co_teacher_id: 2 });
eq(busyTeacherIds(plain), [1, 2], "คาบปกติไม่เปลี่ยน");
eq(slotsOnSheet([plain], 1).map((s) => s.id), [9], "ตารางครูปกติไม่เปลี่ยน");

console.log(`ALL PASS (${n})`);
