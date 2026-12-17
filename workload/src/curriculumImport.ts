// ตรรกะล้วนของการนำเข้าหลักสูตรจากไฟล์ Excel — แปลงแถวของชีตเป็นรูปที่ POST /curricula/import รับ
// ห้าม import อะไรที่ node รันเองไม่ได้ (ไม่มี xlsx/axios/React) เพื่อให้ tests/run.sh ทดสอบได้โดยไม่ต้องลง dependency
// การอ่านไฟล์จริง (xlsx) อยู่ในหน้า CurriculumImport.tsx · เซิร์ฟเวอร์ตรวจทุกค่าซ้ำอีกรอบเสมอ

/** หัวตารางของแบบฟอร์ม (ลำดับนี้ตอนสร้างแบบฟอร์ม · ตอนอ่านหาด้วยชื่อ จึงสลับคอลัมน์ได้) */
export const IMPORT_HEADERS = [
  "หลักสูตร", "ระดับชั้น", "ห้องเรียน", "ประเภท", "รหัสวิชา", "ชื่อวิชา", "หน่วยกิต", "คาบ/สัปดาห์", "กลุ่มสาระ", "หมายเหตุ",
] as const;

type Header = (typeof IMPORT_HEADERS)[number];
const REQUIRED: Header[] = ["หลักสูตร", "รหัสวิชา", "คาบ/สัปดาห์"];

export type ImportLine = {
  code: string;
  name: string;
  credits: string | number | null;
  weekly: string | number | null;
  kind: string;
  department: string;
};
export type ImportPlan = { name: string; level: string; rooms: string[]; lines: ImportLine[] };
export type ParsedSheet = { plans: ImportPlan[]; problems: string[] };

const squash = (v: unknown): string => String(v ?? "").replace(/\s+/g, "");
const text = (v: unknown): string => String(v ?? "").trim();
const cell = (v: unknown): string | number | null =>
  typeof v === "number" ? v : text(v) === "" ? null : text(v);

/** "ม.4/1-3" → ["ม.4/1","ม.4/2","ม.4/3"] · "ม.4/1, ม.4/2 4/5" → แยกด้วยจุลภาค เซมิโคลอน หรือช่องว่าง · ชื่ออื่นคงเดิม */
export function splitRooms(raw: unknown): string[] {
  const out: string[] = [];
  for (const part of text(raw).replace(/ม\.\s+/g, "ม.").split(/[,;，\s]+/)) {
    const p = part.trim();
    if (!p) continue;
    const m = /^(ม\.?)?(\d+)\/(\d+)\s*-\s*(\d+)$/.exec(p);
    if (m) {
      const [a, b] = [Number(m[3]), Number(m[4])];
      if (b >= a && b - a < 40) {
        for (let i = a; i <= b; i++) out.push(`ม.${m[2]}/${i}`);
        continue;
      }
    }
    out.push(p);
  }
  return [...new Set(out)];
}

/**
 * แถวของชีต (แถวละอาร์เรย์ของเซลล์) → หลักสูตร · หาแถวหัวตารางจากชื่อคอลัมน์ (ข้ามแถวชื่อเรื่องด้านบนได้)
 * ช่องหลักสูตรว่าง = ใช้ชื่อของแถวก่อนหน้า (กรอกชื่อครั้งเดียวต่อกลุ่มแถวได้) · ห้อง/ระดับชั้นรวมจากทุกแถวของหลักสูตร
 * แถวที่ไม่มีทั้งรหัสและชื่อวิชา = แถวบอกห้อง/ระดับชั้นอย่างเดียว ไม่ใช่รายวิชา
 */
export function sheetToPlans(rows: readonly (readonly unknown[])[]): ParsedSheet {
  const problems: string[] = [];
  const headerAt = rows.findIndex((r) => {
    const cells = r.map(squash);
    return cells.includes("รหัสวิชา") && cells.includes("หลักสูตร");
  });
  if (headerAt < 0) {
    return { plans: [], problems: ["ไม่พบแถวหัวตาราง (ต้องมีคอลัมน์ \"หลักสูตร\" และ \"รหัสวิชา\") — ใช้แบบฟอร์มที่ดาวน์โหลดจากหน้านี้"] };
  }
  const col = new Map<Header, number>();
  rows[headerAt].forEach((v, i) => {
    const h = IMPORT_HEADERS.find((x) => squash(x) === squash(v));
    if (h && !col.has(h)) col.set(h, i);
  });
  const missing = REQUIRED.filter((h) => !col.has(h));
  if (missing.length) return { plans: [], problems: [`ไม่พบคอลัมน์ ${missing.join(", ")}`] };
  const get = (r: readonly unknown[], h: Header): unknown => (col.has(h) ? r[col.get(h)!] : "");

  const plans = new Map<string, ImportPlan>();
  let current = "";
  rows.slice(headerAt + 1).forEach((r, i) => {
    if (r.every((v) => text(v) === "")) return;
    const named = text(get(r, "หลักสูตร"));
    if (named) current = named;
    const rowNo = headerAt + i + 2;
    if (!current) {
      problems.push(`แถวที่ ${rowNo}: ไม่มีชื่อหลักสูตร`);
      return;
    }
    let plan = plans.get(current);
    if (!plan) {
      plan = { name: current, level: "", rooms: [], lines: [] };
      plans.set(current, plan);
    }
    if (!plan.level) plan.level = text(get(r, "ระดับชั้น"));
    for (const room of splitRooms(get(r, "ห้องเรียน"))) if (!plan.rooms.includes(room)) plan.rooms.push(room);
    const code = text(get(r, "รหัสวิชา"));
    const name = text(get(r, "ชื่อวิชา"));
    if (!code && !name) return;
    plan.lines.push({
      code, name,
      credits: cell(get(r, "หน่วยกิต")),
      weekly: cell(get(r, "คาบ/สัปดาห์")),
      kind: text(get(r, "ประเภท")),
      department: text(get(r, "กลุ่มสาระ")),
    });
  });
  if (plans.size === 0 && problems.length === 0) problems.push("ไม่มีรายการใต้แถวหัวตาราง");
  return { plans: [...plans.values()], problems };
}
