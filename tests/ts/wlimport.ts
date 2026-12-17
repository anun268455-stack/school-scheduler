/**
 * ทดสอบ workload/src/curriculumImport.ts — แปลงแถวของชีต Excel เป็นหลักสูตรที่จะส่งให้เซิร์ฟเวอร์
 */
import { IMPORT_HEADERS, sheetToPlans, splitRooms } from "../../workload/src/curriculumImport.ts";

const fails: string[] = [];
const test = (name: string, fn: () => void): void => {
  try { fn(); } catch (e) { fails.push(`${name} — ${(e as Error).message}`); }
};
const eq = (a: unknown, b: unknown): void => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`ได้ ${JSON.stringify(a)} ควรเป็น ${JSON.stringify(b)}`);
};

test("แยกห้อง: จุลภาค ช่องว่าง ช่วง และห้องย่อย", () => {
  eq(splitRooms("ม.4/1-3, ม.4/6ก"), ["ม.4/1", "ม.4/2", "ม.4/3", "ม.4/6ก"]);
  eq(splitRooms("ม. 5/9  4/2;4/2"), ["ม.5/9", "4/2"]);
  eq(splitRooms(""), []);
  eq(splitRooms(null), []);
});

test("แถวชื่อเรื่องด้านบน ข้ามได้ · ชื่อหลักสูตรว่าง = ของแถวก่อน · ห้องรวมทุกแถว", () => {
  const rows = [
    ["หลักสูตรภาคเรียน 2/2569"], [],
    [...IMPORT_HEADERS],
    ["ม.4 SMTP", "ม.4", "ม.4/1", "พื้นฐาน", "ท31102", "ภาษาไทยพื้นฐาน 2", 1, 2, "ภาษาไทย", ""],
    ["", "", "", "เพิ่มเติม", "ค31208", "คณิตศาสตร์เพิ่มพูนศักยภาพ 2", "1.5", "3", "คณิตศาสตร์", "ตรวจ"],
    ["ม.4 วิทย์", "", "ม.4/2-3", "", "", "", "", "", "", ""],
    ["", "", "", "", "ว31202", "ฟิสิกส์เพิ่มเติม 2", 2, 4, "วิทยาศาสตร์", ""],
    ["", "", "", "", "", "", "", "", "", ""],
  ];
  const out = sheetToPlans(rows);
  eq(out.problems, []);
  eq(out.plans.map((p) => [p.name, p.level, p.rooms, p.lines.length]),
    [["ม.4 SMTP", "ม.4", ["ม.4/1"], 2], ["ม.4 วิทย์", "", ["ม.4/2", "ม.4/3"], 1]]);
  eq(out.plans[0].lines[1], { code: "ค31208", name: "คณิตศาสตร์เพิ่มพูนศักยภาพ 2", credits: "1.5", weekly: "3",
    kind: "เพิ่มเติม", department: "คณิตศาสตร์" });
  eq(out.plans[0].lines[0].credits, 1);
});

test("สลับคอลัมน์ได้ · ไม่มีคอลัมน์จำเป็น = บอกปัญหา", () => {
  const out = sheetToPlans([["คาบ/สัปดาห์", "รหัสวิชา", "หลักสูตร"], [2, "ท1", "ก"]]);
  eq(out.plans[0].lines[0].weekly, 2);
  eq(out.plans[0].lines[0].code, "ท1");
  eq(sheetToPlans([["หลักสูตร", "รหัสวิชา"]]).problems.length, 1);
  eq(sheetToPlans([["อะไร"]]).problems.length, 1);
  eq(sheetToPlans([[...IMPORT_HEADERS]]).problems.length, 1);
});

test("แถวแรกไม่มีชื่อหลักสูตร = ปัญหาบอกเลขแถว", () => {
  const out = sheetToPlans([[...IMPORT_HEADERS], ["", "", "", "", "ท1", "x", "", 1, "", ""]]);
  eq(out.problems, ["แถวที่ 2: ไม่มีชื่อหลักสูตร"]);
});

if (fails.length) {
  for (const f of fails) console.error("FAIL:", f);
  process.exit(1);
}
console.log("ALL PASS");
