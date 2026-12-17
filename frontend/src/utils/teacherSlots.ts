/**
 * teachesSlot — does this teacher teach in this slot?
 *
 * Usually that is just `slot.teacher_id`. A shared elective window is the
 * exception: it has no single teacher, because every option in it runs at the
 * same time. The teacher of any one option really is teaching then, so the
 * window belongs on their timetable even though the class cell names nobody.
 */
import type { TimetableSlot } from "../types";

export function teachesSlot(slot: TimetableSlot, teacherId: number): boolean {
  if (slot.teacher_id === teacherId) return true;
  // สอนร่วม — the second teacher is in the room, so the lesson belongs on
  // their timetable too, and they are busy for it like anyone else.
  if (slot.co_teacher_id === teacherId) return true;
  // ครูสอนร่วมคนที่สองเป็นต้นไป — อยู่ในห้องเหมือนคนแรก
  if ((slot.more_co_teacher_ids ?? []).includes(teacherId)) return true;
  // ครูผู้ดูแลคาบกิจกรรม — ลูกเสือ, เนตรนารี, ชุมนุม. Standing with a class on
  // parade is duty, and duty belongs on the duty teacher's own sheet.
  if ((slot.activity_teacher_ids ?? []).includes(teacherId)) return true;
  // An elective window runs every option at once — the students sign up on
  // the day — so it is on the sheet of every teacher offering something in it.
  if (!slot.is_elective) return false;
  return (slot.elective_options ?? []).some((o) => o.teacher_id === teacherId);
}

/**
 * ตารางติดตาม — คนนี้ใช้ตารางของครูในคาบนี้เป็นแบบ (เช่น รองผู้อำนวยการ)
 *
 * ไม่ใช่ผู้สอน: ไม่นับคาบ ไม่ขึ้นชื่อในตารางนักเรียน แต่ไม่ว่าง และคาบอยู่บนตารางของตัวเอง
 */
export function followsSlot(slot: TimetableSlot, teacherId: number): boolean {
  return (slot.follower_ids ?? []).includes(teacherId);
}

/** ครูคนนี้ไม่ว่างในคาบนี้ไหม — สอนเอง หรือติดตามครูที่สอน */
export function busyInSlot(slot: TimetableSlot, teacherId: number): boolean {
  return teachesSlot(slot, teacherId) || followsSlot(slot, teacherId);
}

/** ทุกคนที่ไม่ว่างในคาบนี้ (ผู้สอน ครูสอนร่วมทุกคน ผู้ติดตาม) — ใช้ตรวจคาบชน */
export function busyTeacherIds(slot: TimetableSlot): number[] {
  const out = [slot.teacher_id, slot.co_teacher_id, ...(slot.more_co_teacher_ids ?? []), ...(slot.follower_ids ?? [])]
    .filter((t): t is number => t != null);
  return [...new Set(out)];
}

/**
 * สอนร่วม — two named teachers in one lesson.
 *
 * Not the same as a คาบกิจกรรม with a duty roster: that is many classrooms
 * sharing one hour, and it already looks different on the grid. This is one
 * class, one subject, two people in the room, which is the thing the school
 * checks a printed grid for.
 */
export function teachingTogether(slot: TimetableSlot): boolean {
  return !slot.is_activity_block && (slot.co_teacher_id != null || (slot.more_co_teacher_ids ?? []).length > 0);
}

/**
 * What makes several classes' cells one lesson for the teacher standing in it.
 *
 * A คาบกิจกรรม is one hour of their Monday however many classrooms take part:
 * the ครูผู้ดูแล list belongs to the activity, and the school splits the หมู่
 * between themselves. A คาบเสรี is the same story told the other way round —
 * the window covers ten classes, the students scatter across twenty subjects,
 * and each subject's teacher takes one group drawn from all ten rooms.
 *
 * Either way, counting the cells instead of the lesson stacks ten copies into
 * one square of her timetable and bills her for ten hours she did not work.
 */
function sharedLessonKey(s: TimetableSlot): string | null {
  if (s.activity_key) return `ACT:${s.activity_key}`;
  // Both halves of a double are real hours, so the period is part of the key.
  if (s.elective_pool_id) return `POOL:${s.elective_pool_id}:${s.day}:${s.period}`;
  // A คาบเสรี built class by class has no pool id — it is one window written
  // out one cell per class, and this school builds nearly all of them that
  // way. Missed here, a teacher facing ten classes in one window is billed
  // for ten hours of the same Wednesday.
  if (s.is_elective) return `ELEC:${s.day}:${s.period}`;
  return null;
}

/** One teacher's own week, each thing she teaches appearing once. */
export function slotsForTeacher(
  slots: TimetableSlot[], teacherId: number,
): TimetableSlot[] {
  const seen = new Set<string>();
  const out: TimetableSlot[] = [];
  for (const s of slots) {
    if (!teachesSlot(s, teacherId)) continue;
    const k = sharedLessonKey(s);
    if (k) {
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(s);
  }
  return out;
}

/**
 * ตารางของครูคนหนึ่งตามที่คนนั้นต้องอยู่จริง: คาบที่สอน + คาบที่ติดตาม (ตารางติดตาม)
 * ใช้กับหน้าตารางครูและใบพิมพ์ตารางครู · ยอดคาบสอนยังใช้ slotsForTeacher (ไม่นับคาบติดตาม)
 */
export function slotsOnSheet(slots: TimetableSlot[], teacherId: number): TimetableSlot[] {
  const own = slotsForTeacher(slots, teacherId);
  const ids = new Set(own.map((s) => s.id));
  const target = slots.filter((s) => !ids.has(s.id) && followsSlot(s, teacherId));
  // คาบติดตามที่เป็นคาบกิจกรรม/คาบเสรีหลายห้อง ขึ้นครั้งเดียวต่อช่อง
  const seen = new Set<string>();
  const out = [...own];
  for (const s of target) {
    const k = `${s.day}:${s.period}:${s.activity_key ?? s.elective_pool_id ?? (s.is_elective ? "E" : s.id)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/**
 * Everyone standing in the room, in the order they should be read.
 *
 * One lesson, one teacher is still the normal case; สอนร่วม adds a partner and
 * a คาบกิจกรรม can add a whole duty roster. Callers that only read
 * `teacher_name` show the first of four names and quietly lose the rest.
 */
export function slotTeacherNames(slot: TimetableSlot): string[] {
  return [slot.teacher_name, slot.co_teacher_name, ...(slot.more_co_teacher_names ?? []), ...(slot.activity_teacher_names ?? [])]
    .filter((n): n is string => !!n);
}

/** The option this teacher runs inside a shared elective window, if any. */
export function myElectiveOption(slot: TimetableSlot, teacherId: number) {
  return (slot.elective_options ?? []).find((o) => o.teacher_id === teacherId) ?? null;
}

/**
 * What to call a lesson on screen.
 *
 * A shared elective has no subject of its own — its students scatter across
 * every option at once — so both `subject_code` and `subject_name` are null.
 * Written as `code ?? name` that renders the word "null" inside a sentence,
 * which is how it reached the screen. Everything that names a lesson goes
 * through here instead.
 */
export function slotLabel(slot: TimetableSlot): string {
  return slot.subject_code
    ?? slot.subject_name
    ?? (slot.is_elective ? "วิชาเสรี" : "—");
}
