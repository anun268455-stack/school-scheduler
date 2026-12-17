import { useEffect, useId, useState } from "react";
import { apiErrorText } from "../api";
import { termLabel } from "../curriculum";
import { getCurricula, importCurricula, type ImportBody, type ImportResult } from "../curriculumApi";
import { IMPORT_HEADERS, sheetToPlans, type ImportPlan } from "../curriculumImport";
import { Button, Card, Notice, Segmented } from "../ui";
import type { Kit } from "./CurriculumEditor";
import { Field, inputClass } from "./registryParts";

// นำเข้าหลักสูตรเพิ่มในภาคเรียนที่เปิดอยู่: จากไฟล์ Excel หรือดึงบางหลักสูตรจากภาคเรียนอื่น
// ทุกครั้งขอตัวอย่างจากเซิร์ฟเวอร์ก่อน (ไม่เขียนอะไร) แล้วจึงให้กดยืนยัน · ไม่ลบหรือแก้หลักสูตรที่มีอยู่

const SHOW = 40;
const HOW_TO: string[][] = [
  ["วิธีกรอกแบบฟอร์มนำเข้าหลักสูตร"],
  ["หนึ่งแถว = หนึ่งรายวิชาของหลักสูตร · ชื่อหลักสูตรกรอกครั้งเดียวที่แถวแรกของกลุ่มได้ แถวถัดไปที่เว้นว่างถือเป็นหลักสูตรเดียวกัน"],
  ["หลักสูตร: ชื่อที่ไม่ซ้ำกันในภาคเรียน เช่น ม.4 SMTP หรือ ม.4 วิทย์-คณิต"],
  ["ระดับชั้น: เช่น ม.4 (เว้นได้ — เว็บเดาจากห้อง)"],
  ["ห้องเรียน: ชื่อห้องตามโปรแกรมจัดตาราง คั่นด้วยจุลภาค เช่น ม.4/1, ม.4/2 หรือช่วง ม.4/3-5 · ห้องย่อยเขียนเต็ม เช่น ม.4/6ก"],
  ["ประเภท: พื้นฐาน เพิ่มเติม หรือ กิจกรรม (เว้นได้ — เว็บเดาจากรหัสวิชา)"],
  ["รหัสวิชา / ชื่อวิชา: รหัสที่ยังไม่มีในทะเบียนวิชา เว็บจะสร้างวิชาใหม่ให้ (ต้องมีชื่อวิชา)"],
  ["หน่วยกิต: ตัวเลข เช่น 1.5 (เว้นได้) · คาบ/สัปดาห์: จำนวนเต็ม เช่น 40 ชั่วโมงต่อภาค = 2 คาบ"],
  ["กลุ่มสาระ: เช่น คณิตศาสตร์ หรือ กลุ่มสาระคณิตศาสตร์ · หมายเหตุ: ไว้จดเอง เว็บไม่อ่าน"],
];

async function readWorkbook(file: File): Promise<unknown[][]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const name = wb.SheetNames.find((n) => n.trim() === "หลักสูตร") ?? wb.SheetNames[0];
  if (!name) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: "", raw: true });
}

async function downloadTemplate(): Promise<void> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([[...IMPORT_HEADERS]]);
  sheet["!cols"] = [22, 9, 22, 11, 11, 34, 9, 11, 22, 20].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, sheet, "หลักสูตร");
  const how = XLSX.utils.aoa_to_sheet(HOW_TO);
  how["!cols"] = [{ wch: 120 }];
  XLSX.utils.book_append_sheet(wb, how, "วิธีกรอก");
  XLSX.writeFile(wb, "แบบฟอร์มนำเข้าหลักสูตร.xlsx");
}

export function CurriculumImport(props: { kit: Kit; onClose: () => void }) {
  const { kit } = props;
  const id = useId();
  const label = termLabel(kit.term.year, kit.term.semester);
  const [mode, setMode] = useState<"file" | "term">("file");
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [preview, setPreview] = useState<{ body: ImportBody; result: ImportResult } | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);

  // ---- จากไฟล์ ----
  const [fileName, setFileName] = useState("");
  const [fileProblems, setFileProblems] = useState<string[]>([]);

  // ---- จากภาคเรียนอื่น ----
  const sources = kit.terms.filter((t) => !(t.year === kit.term.year && t.semester === kit.term.semester));
  const [from, setFrom] = useState(sources[0] ? `${sources[0].year}-${sources[0].semester}` : "");
  const picked = sources.find((t) => `${t.year}-${t.semester}` === from) ?? null;
  const [list, setList] = useState<{ name: string; level: string | null; rooms: string }[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [withRooms, setWithRooms] = useState(true);
  // วางทับ: หลักสูตรเดิมที่ชื่อตรงกับของที่นำเข้าถูกลบแล้วใส่ของใหม่แทน
  const [replace, setReplace] = useState(false);

  useEffect(() => {
    if (mode !== "term" || !picked) return;
    let live = true;
    setList(null);
    setListError(null);
    setChosen(new Set());
    getCurricula(picked.year, picked.semester).then(
      (v) => live && setList(v.curricula.map((c) => ({ name: c.name, level: c.level, rooms: c.group_names.join(" ") }))),
      (err) => live && setListError(apiErrorText(err)),
    );
    return () => {
      live = false;
    };
  }, [mode, picked?.year, picked?.semester]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    setPreview(null);
    setDone(null);
    setError(null);
  };

  const ask = async (body: ImportBody) => {
    setWorking(true);
    setError(null);
    try {
      setPreview({ body, result: await importCurricula(body) });
    } catch (err) {
      setPreview(null); // ตัวอย่างเก่าใช้ตัวเลือกเดิม — ห้ามค้างให้กดยืนยัน
      setError(apiErrorText(err));
    } finally {
      setWorking(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    reset();
    setFileProblems([]);
    if (!file) return;
    setFileName(file.name);
    let plans: ImportPlan[];
    try {
      const parsed = sheetToPlans(await readWorkbook(file));
      if (parsed.problems.length) {
        setFileProblems(parsed.problems);
        return;
      }
      plans = parsed.plans;
    } catch {
      setFileProblems(["อ่านไฟล์นี้ไม่ได้ — ต้องเป็นไฟล์ Excel (.xlsx) ที่ใช้แบบฟอร์มของหน้านี้"]);
      return;
    }
    await ask({ year: kit.term.year, semester: kit.term.semester, confirm: false, source: "file", plans, replace });
  };

  const confirm = async () => {
    if (!preview) return;
    setError(null);
    let result: ImportResult | null = null;
    const ok = await kit.write(async () => {
      result = await importCurricula({ ...preview.body, confirm: true });
    }, setError);
    if (ok && result) {
      setDone(result);
      setPreview(null);
    }
  };

  const busy = working || kit.busy;
  return (
    <Card as="section" aria-label="นำเข้าหลักสูตร" className="mb-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">นำเข้าหลักสูตรเข้าภาคเรียน {label}</h3>
          <p className="mt-1 text-sm text-muted">
            เพิ่มหลักสูตรใหม่ต่อจากที่มีอยู่ (ติ๊กวางทับเมื่อต้องการแทนหลักสูตรเดิมที่ชื่อซ้ำ) · เว็บแสดงตัวอย่างให้ตรวจก่อน แล้วจึงกดยืนยัน
          </p>
        </div>
        <Button onClick={props.onClose} disabled={kit.busy}>ปิด</Button>
      </div>
      <Segmented
        className="mt-4"
        label="นำเข้าจาก"
        value={mode}
        onChange={(m) => {
          setMode(m);
          reset();
        }}
        options={[
          { value: "file", label: "จากไฟล์ Excel" },
          { value: "term", label: "ดึงจากภาคเรียนอื่น" },
        ]}
      />

      {mode === "file" ? (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label="ไฟล์ Excel (.xlsx)" htmlFor={`${id}-file`}>
            <input
              id={`${id}-file`}
              type="file"
              accept=".xlsx,.xls"
              disabled={busy}
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = ""; // เลือกไฟล์เดิมซ้ำหลังแก้ ต้องอ่านใหม่
              }}
              className="text-sm"
            />
          </Field>
          <Button onClick={() => void downloadTemplate()} disabled={busy}>ดาวน์โหลดแบบฟอร์ม</Button>
          {fileName && <p className="w-full text-sm text-muted">ไฟล์: {fileName}</p>}
        </div>
      ) : sources.length === 0 ? (
        <p className="mt-4 text-muted">ยังไม่มีภาคเรียนอื่นที่มีหลักสูตรให้ดึง</p>
      ) : (
        <div className="mt-4 space-y-3">
          <Field label="ภาคเรียนต้นทาง" htmlFor={`${id}-from`}>
            <select id={`${id}-from`} value={from} onChange={(e) => { setFrom(e.target.value); reset(); }}
              disabled={busy} className={inputClass}>
              {sources.map((t) => (
                <option key={`${t.year}-${t.semester}`} value={`${t.year}-${t.semester}`}>{t.label}</option>
              ))}
            </select>
          </Field>
          {listError && <Notice tone="bad" role="alert">{listError}</Notice>}
          {list === null && !listError && <p role="status" className="text-muted">กำลังโหลดหลักสูตร...</p>}
          {list && (
            <fieldset className="rounded-xl border border-line p-3">
              <legend className="px-1 text-sm text-muted">เลือกหลักสูตรที่จะดึง ({chosen.size} จาก {list.length})</legend>
              <div className="mb-2 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => { setChosen(new Set(list.map((c) => c.name))); reset(); }} disabled={busy}>เลือกทั้งหมด</Button>
                {[...new Set(list.map((c) => c.level).filter((l): l is string => !!l))].map((lv) => (
                  <Button key={lv} size="sm" disabled={busy} onClick={() => {
                    setChosen(new Set([...chosen, ...list.filter((c) => c.level === lv).map((c) => c.name)]));
                    reset();
                  }}>+ {lv}</Button>
                ))}
                <Button size="sm" onClick={() => { setChosen(new Set()); reset(); }} disabled={busy}>ล้าง</Button>
              </div>
              <ul className="max-h-72 space-y-1 overflow-y-auto">
                {list.map((c) => (
                  <li key={c.name}>
                    <label className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1.5" checked={chosen.has(c.name)} disabled={busy}
                        onChange={(e) => {
                          const next = new Set(chosen);
                          if (e.target.checked) next.add(c.name); else next.delete(c.name);
                          setChosen(next);
                          reset();
                        }} />
                      <span>{c.name} <span className="text-sm text-muted">{c.rooms}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={withRooms} disabled={busy} onChange={(e) => { setWithRooms(e.target.checked); reset(); }} />
            เอาห้องเรียนมาด้วย (ไม่ติ๊ก = ดึงแต่รายวิชา แล้วใส่ห้องเองภายหลัง)
          </label>
          <Button variant="primary" disabled={busy || !picked || chosen.size === 0}
            onClick={() => picked && void ask({
              year: kit.term.year, semester: kit.term.semester, confirm: false, source: "term",
              from_year: picked.year, from_semester: picked.semester, names: [...chosen], with_rooms: withRooms,
              replace,
            })}>
            ดูตัวอย่าง
          </Button>
        </div>
      )}

      <label className="mt-4 flex items-start gap-2">
        <input type="checkbox" className="mt-1.5" checked={replace} disabled={busy} data-testid="import-replace"
          onChange={(e) => {
            const on = e.target.checked;
            setReplace(on);
            setDone(null);
            // มีตัวอย่างอยู่แล้ว → ตรวจใหม่ด้วยตัวเลือกใหม่ (ไม่ต้องเลือกไฟล์ซ้ำ)
            if (preview) void ask({ ...preview.body, replace: on });
          }} />
        <span>
          วางทับหลักสูตรเดิมที่ชื่อซ้ำ
          <span className="block text-sm text-muted">
            หลักสูตรในเว็บที่ชื่อตรงกับในไฟล์จะถูกลบแล้วใส่ของใหม่แทน · หลักสูตรอื่นไม่ถูกแตะ ·
            ถ้ารอบอัตรากำลังเปิดอยู่ ครูที่ลงไว้ในหลักสูตรที่ถูกวางทับจะหาย (ตัวอย่างบอกจำนวนก่อนยืนยัน)
          </span>
        </span>
      </label>
      {working && <p role="status" className="mt-4 text-muted">กำลังตรวจ...</p>}
      {fileProblems.length > 0 && <ProblemList title="อ่านไฟล์ไม่ได้" items={fileProblems} />}
      {error && <Notice tone="bad" role="alert" className="mt-4">{error}</Notice>}
      {preview && <PreviewView result={preview.result} busy={busy} onConfirm={() => void confirm()} />}
      {done && (
        <Notice tone="ok" role="status" className="mt-4">
          นำเข้าแล้ว {done.counts.curricula} หลักสูตร {done.counts.lines} รายวิชา ห้องเรียน {done.counts.groups} ห้อง
          {(done.replaced ?? 0) > 0 && ` (วางทับของเดิม ${done.replaced} หลักสูตร)`}
          {done.counts.new_subjects > 0 && ` · สร้างวิชาใหม่ในทะเบียน ${done.counts.new_subjects} วิชา`} — ตรวจและแก้ต่อได้ที่รายการหลักสูตรด้านล่าง
        </Notice>
      )}
    </Card>
  );
}

function ProblemList(props: { title: string; items: string[]; tone?: "bad" | "warn" }) {
  const tone = props.tone ?? "bad";
  return (
    <Notice tone={tone} role={tone === "bad" ? "alert" : undefined} className="mt-4">
      <p className="font-semibold">{props.title} ({props.items.length} ข้อ)</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
        {props.items.slice(0, SHOW).map((p, i) => <li key={i}>{p}</li>)}
      </ul>
      {props.items.length > SHOW && <p className="mt-1 text-sm">และอีก {props.items.length - SHOW} ข้อ</p>}
    </Notice>
  );
}

function PreviewView(props: { result: ImportResult; busy: boolean; onConfirm: () => void }) {
  const r = props.result;
  const blocked = r.problems.length > 0;
  return (
    <div className="mt-4">
      <p className="font-semibold">
        ตัวอย่าง: {r.counts.curricula} หลักสูตร · {r.counts.lines} รายวิชา · ห้องเรียน {r.counts.groups} ห้อง
        {r.counts.new_subjects > 0 && ` · วิชาใหม่ที่จะสร้างในทะเบียน ${r.counts.new_subjects} วิชา`}
      </p>
      {blocked && <ProblemList title="ต้องแก้ก่อนนำเข้า" items={r.problems} />}
      {r.warnings.length > 0 && <ProblemList title="ข้อสังเกต (นำเข้าได้)" items={r.warnings} tone="warn" />}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="text-muted">
            <tr><th className="py-1 pr-3">หลักสูตร</th><th className="pr-3">ระดับ</th><th className="pr-3">ห้อง</th>
              <th className="pr-3 text-right">วิชา</th><th className="pr-3 text-right">คาบ/สัปดาห์</th><th className="text-right">วิชาใหม่</th></tr>
          </thead>
          <tbody className="divide-y divide-line2">
            {r.summary.map((s) => (
              <tr key={s.name}>
                <td className="py-1 pr-3">{s.name}</td><td className="pr-3">{s.level ?? "-"}</td><td className="pr-3">{s.rooms}</td>
                <td className="pr-3 text-right">{s.lines}</td><td className="pr-3 text-right">{s.weekly}</td>
                <td className="text-right">{s.new_subjects || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.new_subjects.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer">วิชาใหม่ที่จะสร้างในทะเบียนวิชา ({r.counts.new_subjects})</summary>
          <ul className="mt-1 columns-1 pl-5 sm:columns-2">
            {r.new_subjects.map((s) => <li key={s.code}>{s.code} {s.name}</li>)}
          </ul>
        </details>
      )}
      <div className="mt-4">
        <Button variant="primary" onClick={props.onConfirm} disabled={props.busy || blocked}>
          ยืนยันนำเข้า {r.counts.curricula} หลักสูตร{(r.replaced ?? 0) > 0 && ` (วางทับ ${r.replaced})`}
        </Button>
        {blocked && <span className="ml-3 text-sm text-muted">แก้ไฟล์แล้วเลือกไฟล์ใหม่อีกครั้ง</span>}
      </div>
    </div>
  );
}
