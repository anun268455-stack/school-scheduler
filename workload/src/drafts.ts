// ที่เก็บร่างของหน้าหัวหน้ากลุ่ม (HeadFillPage) — ค่าที่ค้างของแถว (PendingEdit ของ round.ts: ครูที่เลือกแต่ยังไม่กดบันทึกครู
// · คาบคู่ที่บันทึกไม่สำเร็จ) อยู่นอกแถวและนอกหน้า: แถวถูกถอดเมื่อพับการ์ดหรือตัวกรอง/คำค้นตัดออก และทั้งหน้าถูกถอดเมื่อไปแท็บอื่น
// ของเว็บ (App สลับหน้าด้วย state) — เดิมร่างอยู่ใน state ของแถวจึงหายไปด้วย
// เก็บในหน่วยความจำของหน้าเว็บที่เปิดอยู่เท่านั้น: โหลดหน้าใหม่ (F5) = หาย · ไม่เขียนลงที่เก็บของเบราว์เซอร์ (เครื่องห้องพักครูใช้ร่วมกัน)
// · ผูกกับรอบเดียว: หน้าของรอบอื่นเข้ามา = ร่างของรอบเดิมหายทั้งหมด · ออกจากระบบ/หมดเวลาเข้าใช้งาน = App ล้าง (headDrafts.clear)
// ร่างที่เก็บไว้ไม่ถูกเชื่อเอง: ทุกที่ที่อ่านตัดสินกับแถวล่าสุดด้วย settlePending (แถวบนเซิร์ฟเวอร์เปลี่ยนจากตอนที่เลือก = หมดอายุ)
// และหน้าตัดช่องที่หมดอายุออกจากที่เก็บทุกครั้งที่รายการเปลี่ยน (settleDrafts) — รวมแถวที่ไม่อยู่บนจอ ร่างที่หมดอายุแล้วจึงไม่กลับมา
// แม้แถวกลับเป็นสถานะเดิมภายหลัง
// ไฟล์ล้วน (ไม่มี React) — node รันตรง ๆ ใน tests/ts/wldrafts.ts
import { releasePending, settlePending, teacherDraft, type AutoFields, type PendingEdit, type RoundRow } from "./round";

type HeldRow = Pick<RoundRow, "id" | "teacher_id" | "confirmed" | "is_double">;

/** ร่างของรอบเดียว: rows = ค่าที่ค้างตามรหัสแถว (ตัวที่เก็บ ยังไม่ตัดสินกับแถวล่าสุด) · roundId null = ยังไม่เข้ารอบไหน */
export type DraftBook = { readonly roundId: number | null; readonly rows: ReadonlyMap<number, PendingEdit> };

const NONE: ReadonlyMap<number, PendingEdit> = new Map();
export const EMPTY_DRAFTS: DraftBook = { roundId: null, rows: NONE };

/** หน้าของรอบนี้เปิดขึ้น: รอบเดียวกับที่เก็บอยู่ → ตัวเดิม (ร่างอยู่ครบ) · รอบอื่น → ว่าง (ร่างของรอบเดิมหายทั้งหมด) */
export function enterRound(book: DraftBook, roundId: number): DraftBook {
  return book.roundId === roundId ? book : { roundId, rows: NONE };
}

/** ร่างทุกแถวของรอบนี้ · ที่เก็บเป็นของรอบอื่น = ไม่มี */
export function roundDrafts(book: DraftBook, roundId: number): ReadonlyMap<number, PendingEdit> {
  return book.roundId === roundId ? book.rows : NONE;
}

/** แก้ร่างของแถวหนึ่ง: fn ได้ตัวที่เก็บอยู่ (ไม่มี = null) คืนตัวใหม่ (null หรือไม่มีช่องเหลือ = ล้าง) · ได้ตัวเดิม = สมุดตัวเดิม
 *  · ที่เก็บเป็นของรอบอื่น = ไม่ทำอะไร (การบันทึกที่ค้างของหน้ารอบเดิมตอบกลับทีหลัง ต้องไม่ล้างหรือทับร่างของรอบใหม่) */
export function updateDraft(
  book: DraftBook,
  roundId: number,
  rowId: number,
  fn: (p: PendingEdit | null) => PendingEdit | null,
): DraftBook {
  if (book.roundId !== roundId) return book;
  const cur = book.rows.get(rowId) ?? null;
  const next = fn(cur);
  if (next === cur) return book;
  const keep = next !== null && Object.keys(next.values).length > 0;
  if (!keep && cur === null) return book;
  const rows = new Map(book.rows);
  if (keep) rows.set(rowId, next);
  else rows.delete(rowId);
  return { roundId, rows };
}

/** รายการล่าสุดจากเซิร์ฟเวอร์ → ตัดช่องที่หมดอายุ (settlePending) ของทุกแถวในรายการ รวมแถวที่ไม่อยู่บนจอ · หมดทุกช่อง = ลบแถว
 *  · แถวที่ไม่อยู่ในรายการ (กลุ่มอื่นที่ admin เคยเปิด) ไม่แตะ · ไม่มีอะไรหมดอายุ = ตัวเดิม */
export function settleDrafts(book: DraftBook, roundId: number, rows: readonly HeldRow[]): DraftBook {
  if (book.roundId !== roundId || book.rows.size === 0) return book;
  let next: Map<number, PendingEdit> | null = null;
  for (const row of rows) {
    const p = book.rows.get(row.id);
    if (!p) continue;
    const live = settlePending(p, row);
    if (live === p) continue;
    next ??= new Map(book.rows);
    if (live) next.set(row.id, live);
    else next.delete(row.id);
  }
  return next ? { roundId, rows: next } : book;
}

/** ปล่อยช่องเหล่านี้ของหลายแถว ("ใส่ครูให้แถวที่เลือก" สำเร็จ → ปล่อยร่างครู แม้แถวบนเซิร์ฟเวอร์ไม่เปลี่ยน — ใส่ครูคนเดิมให้แถว
 *  ที่ยืนยันแล้ว ร่างไม่หมดอายุเอง) · released = แถวที่มีช่องนั้นค้างอยู่จริง (แถวนั้นล้างข้อความผิดพลาดของร่างที่ถูกแทน) */
export function releaseDrafts(
  book: DraftBook,
  roundId: number,
  ids: readonly number[],
  keys: readonly (keyof AutoFields)[],
): { book: DraftBook; released: number[] } {
  const held = roundDrafts(book, roundId);
  const released = ids.filter((id) => {
    const p = held.get(id);
    return p !== undefined && keys.some((k) => k in p.values);
  });
  let next = book;
  for (const id of released) next = updateDraft(next, roundId, id, (p) => releasePending(p, keys));
  return { book: next, released };
}

/** แถวในรายการที่มีร่างครูซึ่งยังใช้ได้ — "ยืนยันแถวที่เลือก" ข้าม · กล่องยืนยันการส่งนับ · รวมแถวที่ถูกถอดจากจอ (พับ/กรองออก)
 *  คาบคู่ที่ค้างอย่างเดียวไม่นับ (ไม่ใช่ร่างครู) · แถวที่ไม่อยู่ในรายการไม่นับ */
export function draftRowIds(book: DraftBook, roundId: number, rows: readonly HeldRow[]): ReadonlySet<number> {
  const held = roundDrafts(book, roundId);
  const out = new Set<number>();
  if (held.size === 0) return out;
  for (const r of rows) if (teacherDraft(r, held.get(r.id) ?? null) !== null) out.add(r.id);
  return out;
}

// ---- ที่เก็บของเว็บ (เปลี่ยนค่าได้ แต่ทุกการเปลี่ยนผ่านฟังก์ชันล้วนข้างบน) ----

export type DraftStore = {
  get: () => DraftBook;
  /** fn คืนตัวเดิม = ไม่แจ้งใคร */
  update: (fn: (book: DraftBook) => DraftBook) => void;
  /** หน้าที่เปิดอยู่ฟังการเปลี่ยน · คืนตัวเลิกฟัง */
  subscribe: (listener: () => void) => () => void;
  /** ออกจากระบบ/หมดเวลาเข้าใช้งาน → ว่าง (ยังไม่เข้ารอบไหน) */
  clear: () => void;
};

export function createDraftStore(): DraftStore {
  let book = EMPTY_DRAFTS;
  const listeners = new Set<() => void>();
  const update = (fn: (b: DraftBook) => DraftBook) => {
    const next = fn(book);
    if (next === book) return;
    book = next;
    for (const l of [...listeners]) l();
  };
  return {
    get: () => book,
    update,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => update(() => EMPTY_DRAFTS),
  };
}

/** ที่เก็บร่างตัวเดียวของเว็บ — HeadFillPage อ่าน/เขียน · App ล้างเมื่อออกจากระบบ */
export const headDrafts = createDraftStore();
