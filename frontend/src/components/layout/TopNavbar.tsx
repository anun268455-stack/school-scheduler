/**
 * TopNavbar v3 — Consolidated top-toolbar with Periods + Bulk-Lock nav items.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useReactToPrint } from "react-to-print";

import { useTimetableStore } from "../../store/timetableStore";
import { syncChip } from "../../utils/serverWake";
import { SolverWidget } from "../solver/SolverWidget";
import { RepairClassesModal } from "../solver/RepairClassesModal";
import { BalanceTeachersModal } from "../solver/BalanceTeachersModal";
import { TeacherPlanModal } from "../teachers/TeacherPlanModal";
import { ProposeNewModal } from "../timetable/ProposeNewModal";
import { RoomAuditModal } from "../rooms/RoomAuditModal";
import { ConsistencyModal } from "../solver/ConsistencyModal";
import { PeriodCheckModal } from "../solver/PeriodCheckModal";
import { CapacityModal } from "../solver/CapacityModal";
import { CurriculumAuditModal } from "../curriculum/CurriculumAuditModal";
import { AlertChips } from "../common/AlertChips";
import { PrintOptionsModal } from "../print/PrintOptionsModal";
import { useDismissOnOutside } from "../common/ModalShell";
import { SearchableSelect } from "../common/SearchableSelect";
import { byTeacherCode } from "../../utils/teacherOrder";
import { activeTerm, bannerView, isReadOnly, TERM_PRINT_EVENT } from "../../utils/terms";
import { stepTarget, stepPosition } from "../../utils/entityStep";
import type { PrintMode, PrintOptions } from "../print/PrintView";
import type { ViewMode } from "../../types";

interface TopNavbarProps {
  printRef:    React.RefObject<HTMLDivElement>;
  printOptions: PrintOptions;
  onPrintOptionsChange: (o: PrintOptions) => void;
  onCrudNav:   (page: string) => void;
  currentPage: string;
}

/**
 * 💾 บันทึกแล้ว HH:MM — the copy in this browser, visible at all times.
 *
 * The school's question was not "does it save?" but "is what I am doing right
 * now saved?", and no amount of machinery answers that from behind the scenes.
 * A clock time does: if it says 15:04 and it is 15:20, something is wrong, and
 * they can see that without being told what to look for.
 */
const SaveIndicator: React.FC = () => {
  const at      = useTimetableStore((s) => s.serverSavedAt);
  const saving  = useTimetableStore((s) => s.serverSaving);
  const problem = useTimetableStore((s) => s.serverStoreError);
  const localAt = useTimetableStore((s) => s.lastSavePointAt);
  // Re-render on the minute so "x นาทีที่แล้ว" does not go stale on screen.
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const time = at
    ? new Date(at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })
    : null;
  const mins = at ? Math.floor((Date.now() - at) / 60000) : null;

  const label = problem ? "ยังไม่ปลอดภัย"
    : saving ? "กำลังเซฟ…"
    : time ? `เซฟ ${time}`
    : "ยังไม่ได้เซฟ";

  return (
    <div className="flex items-center px-2 border-r border-gray-700 shrink-0">
      <span
        title={
          problem
            ? `เซิร์ฟเวอร์ยังไม่ได้เก็บข้อมูลลงฐานข้อมูล (${problem}) — `
              + "ข้อมูลอาจหายเมื่อระบบรีสตาร์ท ดูรายละเอียดที่แถบเตือนด้านบน"
            : at
            ? `เซิร์ฟเวอร์บันทึกลงฐานข้อมูลแล้วเมื่อ ${new Date(at).toLocaleString("th-TH")}`
              + ` (${mins} นาทีที่แล้ว)`
              + (localAt ? ` · สำเนาในเบราว์เซอร์นี้ ${new Date(localAt).toLocaleTimeString("th-TH")}` : "")
            : "ยังไม่มีการแก้ไขตั้งแต่เปิดหน้านี้ — ระบบจะบันทึกให้เองทุกครั้งที่แก้ไข"
        }
        className={clsx(
          "flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-medium border",
          problem ? "bg-red-900/40 border-red-700 text-red-300"
          : saving ? "bg-amber-900/40 border-amber-700 text-amber-200"
          : at ? "bg-emerald-900/40 border-emerald-700 text-emerald-300"
          : "bg-gray-800 border-gray-600 text-gray-400",
        )}
      >
        <span>{problem ? "⚠" : "💾"}</span>
        {label}
      </span>
    </div>
  );
};

const VIEW_TABS: { id: ViewMode; icon: string; label: string }[] = [
  { id: "group",   icon: "👥", label: "ห้อง"   },
  { id: "teacher", icon: "👨‍🏫", label: "ครู"    },
  { id: "room",    icon: "🚪", label: "ห้องสอน" },
];

const CRUD_ITEMS = [
  { id: "groups",       icon: "👥", label: "ห้องเรียน",      divider: false },
  { id: "teachers",     icon: "👨‍🏫", label: "ครู",            divider: false },
  { id: "subjects",     icon: "📚", label: "วิชา",           divider: false },
  { id: "rooms",        icon: "🚪", label: "ห้องสอน",        divider: false },
  { id: "yards",        icon: "🌳", label: "ลำดับลาน",       divider: false },
  { id: "requirements", icon: "📋", label: "การสอน/วิชา",    divider: false },
  { id: "curriculum",    icon: "📚", label: "หลักสูตร",       divider: false },
  { id: "electives",    icon: "🎓", label: "วิชาเสรี",       divider: false },
  { id: "activities",   icon: "🤝", label: "คาบกิจกรรมประจำระดับ", divider: true  },
  { id: "periods",      icon: "⏰", label: "คาบ & เวลา",     divider: false },
  { id: "locks",        icon: "🔒", label: "ล็อคคาบ (กลุ่ม)", divider: false },
  { id: "departments", icon: "🏛", label: "กลุ่มสาระฯ",       divider: true  },
  { id: "analytics",  icon: "📊", label: "วิเคราะห์ตาราง",   divider: false },
  { id: "settings",   icon: "🏫", label: "ตั้งค่าโรงเรียน",  divider: false },
  { id: "terms",      icon: "🗓", label: "เทอม",             divider: false },
  { id: "help",       icon: "📖", label: "คู่มือการใช้งาน", divider: true  },
];

/**
 * หนึ่งบรรทัดในเมนูสั่งงาน — ไอคอน ชื่อ และคำอธิบายสั้น ๆ ว่าปุ่มนี้ทำอะไร
 *
 * คำอธิบายอยู่ในเมนูเลย ไม่ใช่ซ่อนใน title ที่ต้องเอาเมาส์ไปค้าง เพราะพอยุบ
 * ปุ่มเข้ามาแล้ว ชื่อปุ่มอย่างเดียวไม่พอให้แยก "สร้างตาราง" กับ "จัดให้เสร็จ"
 */
const ActionItem: React.FC<{
  icon: string; label: string; hint: string; tone: string;
  disabled?: boolean; onClick: () => void;
}> = ({ icon, label, hint, tone, disabled, onClick }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="w-full flex items-start gap-2 px-3 py-1.5 text-left hover:bg-gray-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
  >
    <span className="text-sm leading-tight shrink-0">{icon}</span>
    <span className="min-w-0">
      <span className={clsx("block text-xs font-semibold leading-tight", tone)}>{label}</span>
      <span className="block text-[10px] text-gray-400 leading-snug">{hint}</span>
    </span>
  </button>
);

export const TopNavbar: React.FC<TopNavbarProps> = ({ printRef, onCrudNav, currentPage, printOptions, onPrintOptionsChange }) => {
  const {
    viewMode, setViewMode,
    groups, teachers, rooms,
    selectedGroupId, setSelectedGroupId,
    selectedTeacherId, setSelectedTeacherId,
    selectedRoomId, setSelectedRoomId,
    preLockMode, setPreLockMode, manualMode, setManualMode,
    yardPickMode, setYardPickMode,
    guideMode, setGuideMode,
    lockAll, unlockAll,
    liveSync, setLiveSync, syncState, dataState, remoteUpdates, isSolving, runSolver,
    terms, viewingTerm, viewingError, closeViewing,
  } = useTimetableStore();

  // แถบเทอมที่ปิด — ติดค้างตราบที่เทอมที่ปิดอยู่บนจอ ไม่หายเอง (ตัดสินที่ utils/terms.bannerView)
  const banner = bannerView(viewingTerm, activeTerm(terms) ?? null, viewingError);
  // ค่าเดียวกับที่ตารางได้ (App ส่ง readOnly ให้ TimetableGrid) — ปุ่มที่เขียนข้อมูลต้องกดไม่ได้
  // ระหว่างดูเทอมที่ปิด ไม่ใช่ปล่อยให้กดแล้วเจอ error ที่ไม่รู้สาเหตุ
  const readOnly = isReadOnly(viewingTerm, terms);
  // โหมดที่เปิดค้างไว้ก่อนเข้าเทอมเก่า ปิดให้ทั้งหมดตอนเข้า: ถ้าแค่ disable ปุ่ม โหมดที่ตั้งไว้จะ
  // ติดค้างและโผล่กลับมาตอนกลับเทอมปัจจุบัน (แถบของโหมดซ่อนอยู่ที่ตาราง แต่ค่ายังเป็นจริง)
  useEffect(() => {
    if (!readOnly) return;
    setManualMode(false); setGuideMode(false); setPreLockMode(false); setYardPickMode(false);
  }, [readOnly, setManualMode, setGuideMode, setPreLockMode, setYardPickMode]);
  const [leaving, setLeaving] = useState(false);
  const backToLive = async () => {
    setLeaving(true);
    try { await closeViewing(); } finally { setLeaving(false); }
  };

  // ป้ายสถานะการติดต่อ — ตัวตัดสินอยู่ใน utils/serverWake เพื่อทดสอบได้
  const chip = syncChip(liveSync, syncState, dataState);

  const [showSolver,  setShowSolver]  = useState(false);
  const [showRepair,  setShowRepair]  = useState(false);
  const [showRoomAudit, setShowRoomAudit] = useState(false);
  const [showPropose, setShowPropose] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [showBalance, setShowBalance] = useState(false);
  const [showPlan,    setShowPlan]    = useState(false);
  const [showCrud,    setShowCrud]    = useState(false);
  const [showTools,   setShowTools]   = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showPrintOpts, setShowPrintOpts] = useState(false);
  /** โหมดที่ตั้งไว้ให้กล่องพิมพ์ตอนเปิด — null คือใช้ค่าที่ค้างอยู่เดิม */
  const [printPreset, setPrintPreset] = useState<PrintMode | null>(null);
  const [showCheck,   setShowCheck]   = useState(false);
  const [showPeriods, setShowPeriods] = useState(false);
  const [showCapacity, setShowCapacity] = useState(false);
  const [showCurric,  setShowCurric]  = useState(false);

  // Toolbar popovers close when you click anywhere else, or press Esc.
  const solverRef = useRef<HTMLDivElement>(null);
  const crudRef   = useRef<HTMLDivElement>(null);
  const toolsRef  = useRef<HTMLDivElement>(null);
  useDismissOnOutside(solverRef, showSolver, useCallback(() => setShowSolver(false), []));
  useDismissOnOutside(solverRef, showActions, useCallback(() => setShowActions(false), []));
  useDismissOnOutside(crudRef,   showCrud,   useCallback(() => setShowCrud(false), []));
  useDismissOnOutside(toolsRef,  showTools,  useCallback(() => setShowTools(false), []));

  // ห้องที่ปิดไว้ว่า "จัดเสร็จแล้ว" — นับเฉพาะห้องที่กดปิดเอง ไม่นับห้องย่อย
  // ที่ถูกปิดตามห้องแม่ ไม่งั้นตัวเลขจะดูเยอะเกินจริงจนคนไม่เข้าใจว่ามาจากไหน
  const lockedClassNames = useMemo(
    () => groups.flatMap((g) => [g, ...(g.children ?? [])])
      .filter((g) => g.schedule_locked)
      .map((g) => g.name),
    [groups],
  );

  const entityOptions = viewMode === "group"
    ? groups.flatMap((g) => [g, ...(g.children ?? [])])
    : viewMode === "teacher"
    ? byTeacherCode(teachers)   // same order as the ครูผู้สอน page
    : rooms;

  const selectedId = viewMode === "group" ? selectedGroupId
    : viewMode === "teacher" ? selectedTeacherId : selectedRoomId;

  // ลำดับที่ปุ่ม ◀ ▶ เดินตาม — ลำดับเดียวกับในช่องเลือก ไม่ใช่ลำดับ id
  const entityIds = useMemo(
    () => entityOptions.map((e) => (e as { id: number }).id),
    [entityOptions],
  );
  const entityPos = stepPosition(entityIds, selectedId);

  // ── แป้นพิมพ์: ← → เลื่อนดูคนก่อนหน้า/คนต่อไป ─────────────────────────
  // "ตรงปุ่มที่เลื่อนห้องสามารถกดปุ่มที่แป้นพิมพ์ได้"
  //
  // ทำงานเฉพาะเมื่อยังไม่ได้คลิกอะไรเลย (โฟกัสอยู่ที่ตัวหน้าเว็บ) — ถ้ากำลัง
  // พิมพ์ในช่องค้นหา หรือเปิดกล่องอยู่ ลูกศรต้องเป็นของที่นั่น ไม่ใช่ของแถบนี้
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (currentPage !== "timetable") return;
      // ห้ามแย่งลูกศรตอนกำลังพิมพ์ (ช่องค้นหา ช่องกรอก) และตอนมีกล่องเปิดอยู่
      // ที่เหลือ — คลิกคาบไว้ คลิกปุ่มไว้ หรือยังไม่ได้คลิกอะไร — กดได้
      const at = document.activeElement as HTMLElement | null;
      const tag = at?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"
          || at?.isContentEditable) return;
      if (document.querySelector(".fixed.inset-0")) return;   // มีกล่องเปิดอยู่
      const dir = e.key === "ArrowRight" ? 1 : -1;
      const next = stepTarget(entityIds, selectedId, dir);
      if (next == null) return;
      e.preventDefault();
      handleEntityChange(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** null clears the selection and shows the "pick one" screen again. */
  const handleEntityChange = (id: number | null) => {
    if (viewMode === "group")   setSelectedGroupId(id);
    if (viewMode === "teacher") setSelectedTeacherId(id);
    if (viewMode === "room")    setSelectedRoomId(id);
  };

  const handlePrint = useReactToPrint({
    content: () => printRef.current,
    documentTitle: "ตารางเรียน",
    pageStyle: "@page { size: A4 portrait; margin: 8mm 10mm; } * { -webkit-print-color-adjust: exact; }",
  });

  // ปุ่ม “ปริ้น” ในรายการเทอม: เปิดเทอมแล้วขอให้เปิดกล่องตัวเลือกการพิมพ์ที่นี่
  useEffect(() => {
    const open = () => { setPrintPreset(null); setShowPrintOpts(true); };
    window.addEventListener(TERM_PRINT_EVENT, open);
    return () => window.removeEventListener(TERM_PRINT_EVENT, open);
  }, []);

  // Apply the chosen options, let React paint the new sheets, then print.
  const confirmPrint = (o: PrintOptions) => {
    onPrintOptionsChange(o);
    setShowPrintOpts(false);
    setTimeout(() => handlePrint(), 150);
  };

  const handlePDF = async () => {
    if (!printRef.current) return;
    setIsExporting(true);
    try {
      const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([
        import("jspdf"),
        import("html2canvas"),
      ]);
      const pages = printRef.current.querySelectorAll<HTMLElement>(".print-page");
      const pdf   = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      for (let i = 0; i < pages.length; i++) {
        if (i > 0) pdf.addPage();
        const canvas  = await html2canvas(pages[i], { scale: 2, useCORS: true });
        const imgData = canvas.toDataURL("image/png");
        const w       = pdf.internal.pageSize.getWidth();
        const h       = (canvas.height * w) / canvas.width;
        pdf.addImage(imgData, "PNG", 0, 0, w, Math.min(h, pdf.internal.pageSize.getHeight()));
      }
      pdf.save(`timetable-${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally {
      setIsExporting(false);
    }
  };


  return (
    <header className="no-print sticky top-0 z-50 flex flex-wrap items-center gap-y-1 bg-gray-900 text-white shadow-lg border-b border-gray-700 px-3 py-1 min-h-12 shrink-0">

      {/* Logo */}
      <div
        className="flex items-center gap-1.5 pr-3 border-r border-gray-700 cursor-pointer shrink-0"
        onClick={() => onCrudNav("timetable")}
      >
        <span className="text-lg">📐</span>
        <span className="font-bold text-sm tracking-wide">ตารางเรียน</span>
      </div>

      {/* View Tabs */}
      <div className="flex items-center gap-0.5 px-2 border-r border-gray-700 shrink-0">
        {VIEW_TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => { setViewMode(tab.id); onCrudNav("timetable"); }}
            className={clsx(
              "flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium transition-colors",
              viewMode === tab.id && currentPage === "timetable"
                ? "bg-blue-600 text-white"
                : "text-gray-300 hover:bg-gray-700",
            )}
          >
            <span>{tab.icon}</span>{tab.label}
          </button>
        ))}
      </div>

      {/* Entity Selector. A fixed width, not flex-1: every other item on this
          bar is shrink-0, so this was the only thing that could give — and it
          gave all of it, collapsing to a single letter and an arrow. The bar
          wraps to a second line when it must, which is the better way to lose
          space. */}
      {currentPage === "timetable" && (
        <div className="flex items-center gap-1 px-2 border-r border-gray-700 shrink-0">
          {/* ◀ ▶ เลื่อนดูคนต่อไปตามลำดับรายชื่อ — ตรวจตารางครู 170 คนด้วยการ
              พิมพ์ชื่อทีละคน ต้องจำเองว่าดูถึงใคร ปุ่มนี้จำแทนให้ */}
          <button
            onClick={() => handleEntityChange(stepTarget(entityIds, selectedId, -1))}
            disabled={stepTarget(entityIds, selectedId, -1) === null}
            title={(viewMode === "teacher" ? "ครูคนก่อนหน้า"
              : viewMode === "group" ? "ห้องก่อนหน้า" : "ห้องสอนก่อนหน้า")
              + " — กดปุ่มลูกศรซ้ายบนแป้นพิมพ์ก็ได้"}
            className="px-1.5 py-1 rounded text-sm text-gray-300 hover:bg-gray-700 disabled:text-gray-600 disabled:hover:bg-transparent shrink-0"
          >◀</button>
          <div className="w-[252px]">
          {/* Typing beats scrolling 143 teachers or 93 classes. */}
          <SearchableSelect
            tone="dark"
            value={selectedId == null ? "" : String(selectedId)}
            onChange={(v) => handleEntityChange(v === "" ? null : Number(v))}
            placeholder={viewMode === "group" ? "-- เลือกห้อง --"
              : viewMode === "teacher" ? "-- เลือกครู --"
              : "-- เลือกห้องสอน --"}
            emptyLabel={viewMode === "group" ? "-- เลือกห้อง --"
              : viewMode === "teacher" ? "-- เลือกครู --"
              : "-- เลือกห้องสอน --"}
            searchThreshold={8}
            options={entityOptions.map((e) => {
              const row = e as { id: number; name: string; code?: string | null; level?: string | null };
              return {
                value: String(row.id),
                // Teacher codes are how staff refer to each other, so they are
                // searchable here as well as the name.
                label: viewMode === "teacher" && row.code ? `${row.code} ${row.name}` : row.name,
                group: viewMode === "group" ? (row.level ?? undefined) : undefined,
              };
            })}
          />
          </div>
          <button
            onClick={() => handleEntityChange(stepTarget(entityIds, selectedId, 1))}
            disabled={stepTarget(entityIds, selectedId, 1) === null}
            title={(viewMode === "teacher" ? "ครูคนต่อไป"
              : viewMode === "group" ? "ห้องต่อไป" : "ห้องสอนต่อไป")
              + " — กดปุ่มลูกศรขวาบนแป้นพิมพ์ก็ได้"}
            className="px-1.5 py-1 rounded text-sm text-gray-300 hover:bg-gray-700 disabled:text-gray-600 disabled:hover:bg-transparent shrink-0"
          >▶</button>
          {/* ดูถึงคนที่เท่าไรจากทั้งหมดกี่คน — ไม่ต้องเดาว่าเหลืออีกเยอะไหม */}
          <span className="text-[10px] text-gray-400 tabular-nums w-11 shrink-0">
            {entityPos.index > 0 ? `${entityPos.index}/${entityPos.total}` : `${entityPos.total} ราย`}
          </span>
        </div>
      )}

      {/* Pushes the actions right when there is room, and simply wraps when
          there is not — nothing gets cut off the edge either way. */}
      <div className="flex-1 min-w-0" />

      {/* The copy in this browser, said out loud.
          "I don't know whether what I'm doing is saved" is not answered by a
          copy being taken; it is answered by seeing when it was taken. */}
      <SaveIndicator />

      {/* Live-sync indicator — shows that two people can edit at once */}
      {/* relative เพื่อให้กล่องรายละเอียดของ AlertChips กางออกมาใต้ป้ายพอดี */}
      <div className="relative flex items-center gap-1.5 px-2 border-r border-gray-700 shrink-0">
        <button
          onClick={() => setLiveSync(!liveSync)}
          title={
            !liveSync ? "ซิงค์อัตโนมัติปิดอยู่ — คลิกเพื่อเปิด"
            : chip.tone === "waking"
              ? "เซิร์ฟเวอร์หลับเมื่อไม่มีคนใช้ กำลังปลุกให้ — ไม่ต้องทำอะไร "
                + "ข้อมูลจะขึ้นเองเมื่อตื่น"
            : chip.tone === "offline" ? "ต่อเซิร์ฟเวอร์ไม่ได้ — กำลังลองใหม่"
            : "ซิงค์อัตโนมัติเปิดอยู่ — เห็นการแก้ไขของคนอื่นโดยไม่ต้องรีเฟรช"
          }
          className={clsx(
            "flex items-center gap-1.5 px-2 py-1 rounded text-[10px] font-medium border transition-colors",
            chip.tone === "off"     ? "bg-gray-800 border-gray-600 text-gray-400 hover:text-gray-200"
            : chip.tone === "waking"  ? "bg-amber-900/40 border-amber-700 text-amber-300"
            : chip.tone === "offline" ? "bg-red-900/40 border-red-700 text-red-300"
            : "bg-emerald-900/40 border-emerald-700 text-emerald-300",
          )}
        >
          <span className={clsx(
            "inline-block w-1.5 h-1.5 rounded-full",
            chip.tone === "off"     ? "bg-gray-500"
            : chip.tone === "waking"  ? "bg-amber-400 animate-pulse"
            : chip.tone === "offline" ? "bg-red-400"
            : "bg-emerald-400 animate-pulse",
          )} />
          {chip.label}
          {chip.tone === "live" && remoteUpdates > 0 && (
            <span className="text-emerald-400/70">·{remoteUpdates}</span>
          )}
        </button>
        {/* เรื่องที่ต้องรู้แต่ไม่ต้องกินพื้นที่: รุ่นของเซิร์ฟเวอร์ · คาบไม่พอ
            เงียบสนิทเมื่อไม่มีอะไรผิด กดแล้วค่อยกางรายละเอียด */}
        <AlertChips />
      </div>

      {/* เครื่องมือ — one button.
          Lock mode, lock-all, unlock-all, print and PDF were five buttons in
          a row competing with the three that matter (the view tabs, the
          picker, สร้างตาราง). Four of them are things you reach for now and
          then, so they live behind one ⋯ and the bar stays readable. Lock
          mode keeps a lit state on the button itself, because while it is on
          every click in the grid does something different. */}
      <div ref={toolsRef} className="relative px-2 border-r border-gray-700 shrink-0">
        <button
          onClick={() => { setShowTools((v) => !v); setShowSolver(false); setShowCrud(false); }}
          className={clsx(
            "flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition-all border",
            preLockMode
              ? "bg-amber-500 border-amber-400 text-white shadow-amber-500/30 shadow-md"
              : yardPickMode
              ? "bg-teal-600 border-teal-400 text-white shadow-teal-500/30 shadow-md"
              : guideMode
              ? "bg-indigo-700 border-indigo-400 text-white shadow-indigo-500/30 shadow-md"
              : "bg-gray-700 border-gray-600 text-gray-200 hover:bg-gray-600",
          )}
          title="เครื่องมือ — ล็อกคาบ เลือกคาบเรียนลาน นำทางการจัดคาบ พิมพ์ และ PDF"
        >
          {manualMode ? "✋ จัดเอง" : preLockMode ? "🔒 กำลังล็อก" : yardPickMode ? "📌 กำลังเลือกลาน"
            : guideMode ? "🧩 นำทางจัดคาบ" : "⋯ เครื่องมือ"} <span className="text-[10px]">▾</span>
        </button>
        {showTools && (
          <div className="absolute right-0 top-full mt-1 bg-gray-800 border border-gray-700 rounded-lg shadow-xl overflow-y-auto overscroll-contain max-h-[calc(100vh-4.5rem)] z-50 min-w-[230px] py-1">
            {currentPage === "timetable" && (
              <>
                {/* โหมดจัดเอง — ลากวางได้ตามต้องการ ระบบเตือนแต่ไม่ห้าม
                    แก้อาการ "เลื่อนแล้วเด้งกลับมาที่เดิม" ซึ่งเกิดจากเซิร์ฟเวอร์
                    ปฏิเสธการย้ายที่ทำให้ชนกัน แล้วหน้าจอคืนคาบกลับที่เดิม */}
                <button
                  onClick={() => { setManualMode(!manualMode); setShowTools(false); }}
                  disabled={readOnly}
                  className={clsx("w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                    manualMode ? "bg-indigo-600 text-white" : "text-gray-200 hover:bg-gray-700")}>
                  ✋
                  <span className="flex-1">โหมดจัดเอง — วางได้แม้จะชนกัน</span>
                  {manualMode && <span className="text-[10px]">กำลังเปิด</span>}
                </button>
                {/* โหมดนำทางการจัดคาบ — "ย้ายคาบครูคนนี้แต่ก็จะติดไปเรื่อยๆ"
                    เลือกคาบ แล้วหน้าจอเสนอทางเลือกหลายทางให้เลือกเอง
                    ทีละขั้น ยังไม่แตะตารางจนกดลงมือทำทั้งชุด */}
                <button
                  onClick={() => { setGuideMode(!guideMode); setShowTools(false); }}
                  disabled={readOnly}
                  className={clsx("w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                    guideMode ? "bg-indigo-700 text-white" : "text-gray-200 hover:bg-gray-700")}>
                  🧩
                  <span className="flex-1">โหมดนำทางการจัดคาบ — เลือกทางเองทีละขั้น</span>
                  {guideMode && <span className="text-[10px]">กำลังเปิด</span>}
                </button>
                <button
                  onClick={() => { setPreLockMode(!preLockMode); setShowTools(false); }}
                  disabled={readOnly}
                  className={clsx("w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                    preLockMode ? "bg-amber-600 text-white" : "text-gray-200 hover:bg-gray-700")}>
                  {preLockMode ? "🔒" : "🔓"}
                  <span className="flex-1">โหมดล็อก — คลิกคาบเพื่อล็อก</span>
                  {preLockMode && <span className="text-[10px]">กำลังเปิด</span>}
                </button>
                {/* Picks the ลาน for an hour of a class — empty hours too. Saves
                    as it goes; the timetable follows at the next สร้างตาราง. */}
                <button
                  onClick={() => { setYardPickMode(!yardPickMode); setShowTools(false); }}
                  disabled={readOnly}
                  className={clsx("w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed",
                    yardPickMode ? "bg-teal-600 text-white" : "text-gray-200 hover:bg-gray-700")}>
                  📌
                  <span className="flex-1">โหมดเลือกคาบเรียนลาน</span>
                  {yardPickMode && <span className="text-[10px]">กำลังเปิด</span>}
                </button>
                <button onClick={() => { lockAll(); setShowTools(false); }} disabled={readOnly}
                  className="disabled:opacity-40 disabled:cursor-not-allowed w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
                  🔒 <span>ล็อกทุกคาบ</span>
                </button>
                <button onClick={() => { unlockAll(); setShowTools(false); }} disabled={readOnly}
                  className="disabled:opacity-40 disabled:cursor-not-allowed w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
                  🔓 <span>ปลดล็อกทุกคาบ</span>
                </button>
                <div className="border-t border-gray-700 my-1" />
              </>
            )}
            <button
              onClick={() => { setPrintPreset(null); setShowPrintOpts(true);
                               setShowTools(false); setShowSolver(false); setShowCrud(false); }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
              🖨 <span>พิมพ์…</span>
            </button>
            {/* ตารางการใช้ห้องสอน — "ช่วยทำปุ่มกดเพื่อปริ้น ตารางการใช้ห้องสอน
                เพิ่มเติมด้วย" กดแล้วกล่องพิมพ์เปิดมาพร้อมโหมดนี้เลย ไม่ต้องไป
                หาปุ่มในกล่องอีกชั้น */}
            <button
              onClick={() => { setPrintPreset("room"); setShowPrintOpts(true);
                               setShowTools(false); setShowSolver(false); setShowCrud(false); }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
              🏫 <span>พิมพ์ตารางการใช้ห้องสอน…</span>
            </button>
            <button onClick={() => { setShowTools(false); handlePDF(); }} disabled={isExporting}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700 disabled:text-gray-500">
              📥 <span>{isExporting ? "กำลังบันทึก…" : "บันทึกเป็น PDF"}</span>
            </button>
            <div className="border-t border-gray-700 my-1" />
            {/* The one place to ask "is everything still agreeing with
                everything else?" — renames, deletes and half-finished edits
                all leave their mark somewhere, and this finds them. */}
            <button
              onClick={() => { setShowCheck(true); setShowTools(false); }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
              🧭 <span>ตรวจความสอดคล้องของข้อมูล</span>
            </button>
            {/* ของที่สั่งไว้ใส่ลงได้ไหม — ถามก่อนกดสร้างตาราง ไม่ใช่หลังจาก
                อ่านตารางที่ออกมาแล้วเดาว่าติดกฎข้อไหน ส่วนที่เกินกว่าที่มีไม่มี
                วิธีจัดแบบไหนแก้ได้ ("ให้ลงคาบให้พอดีให้ได้") */}
            <button
              onClick={() => { setShowCapacity(true); setShowTools(false); }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
              ⚖️ <span>ตรวจว่าของที่สั่งไว้ใส่ลงได้ไหม</span>
            </button>
            {/* คาบสุดท้ายกับคาบว่างของแต่ละห้อง เทียบกับที่โรงเรียนตั้งไว้ —
                ตัวเลขที่โรงเรียนรู้ดีกว่าระบบ เพราะมาจากหลักสูตรของห้องนั้น */}
            <button
              onClick={() => { setShowPeriods(true); setShowTools(false); }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
              📐 <span>ตรวจคาบสุดท้าย / คาบว่าง</span>
            </button>
            {/* แผนการสอนของแต่ละห้องตรงกับหลักสูตรที่ผูกไว้ไหม — ห้องที่ไม่ได้ผูก
                ไม่ถูกตรวจ */}
            <button
              onClick={() => { setShowCurric(true); setShowTools(false); }}
              className="w-full flex items-center gap-2 px-4 py-2 text-sm text-left text-gray-200 hover:bg-gray-700">
              📚 <span>ตรวจหลักสูตร</span>
            </button>
          </div>
        )}
      </div>

      {/* ── ปุ่มสั่งงาน รวมอยู่ปุ่มเดียว ────────────────────────────────
          "ตรงตัวเลือกหลายๆตัวช่วยทำให้อยู่ในตัวเลือกเดี่ยวได้ไหม เพราะมันทำให้
           เส้นสีดำหนามามองจอไม่ถนัด"

          เดิมหกปุ่มเรียงซ้อนกันเป็นหกแถว แถบดำจึงสูงเกือบ 150 px กินพื้นที่
          ตารางไปฟรี ๆ ทั้งที่กดกันวันละไม่กี่ครั้ง ยุบเป็นปุ่มเดียวที่กดแล้ว
          มีเมนูลงมา แถบเหลือแถวเดียวเท่ากับปุ่มอื่น

          ชื่อและสีของแต่ละอันยังอยู่ครบในเมนู เพราะ ⚡ กับ 🔧 ต่างกันคนละเรื่อง
          (จัดใหม่ทั้งโรงเรียน vs เฉพาะห้องที่ติ๊ก) และต้องไม่ถูกกดสลับกัน */}
      <div ref={solverRef} className="relative px-2 border-r border-gray-700 shrink-0">
        <button
          onClick={() => { setShowActions((v) => !v); setShowCrud(false); setShowTools(false); }}
          title="สร้างตาราง จัดให้เสร็จ เกลี่ยคาบครู วิเคราะห์ห้อง"
          className={clsx(
            "flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold transition-colors border",
            // กำลังจัดอยู่ก็ยังกดเปิดเมนูได้ จะได้เข้าไปดูความคืบหน้าในแผง
            // ⚡ สร้างตาราง — ปุ่มที่สั่งงานใหม่ต่างหากที่ถูกปิดทีละอัน
            isSolving
              ? "bg-gray-700 border-gray-600 text-gray-300 animate-pulse"
              : "bg-indigo-600 border-indigo-500 text-white hover:bg-indigo-500",
          )}
        >
          {isSolving ? "⏳ กำลังจัด…" : "⚡ จัดตาราง"} <span className="text-[10px]">▾</span>
        </button>

        {showActions && (
          <div className="absolute right-0 top-full mt-1 bg-gray-800 border border-gray-700 rounded-lg shadow-xl overflow-y-auto overscroll-contain max-h-[calc(100vh-4.5rem)] z-50 min-w-[260px] py-1">
            {/* ห้องที่ปิดไว้ว่าจัดเสร็จแล้ว — บอกก่อนกด ไม่ใช่หลังกด
                "ถ้าฉันล็อกแล้ว ฉันให้จัดตารางใหม่ได้ไหม" ได้ และทุกปุ่มข้ามไป */}
            {lockedClassNames.length > 0 && (
              <div
                title={`จะไม่ถูกแตะ: ${lockedClassNames.join(", ")}`}
                className="mx-2 mb-1 px-2 py-1 rounded bg-gray-700/70 border border-gray-600 text-gray-300 text-[10px]"
              >
                🔒 ปิดไว้ {lockedClassNames.length} ห้อง · ทุกปุ่มข้างล่างจะไม่แตะ
              </div>
            )}

            <ActionItem
              icon="⚡" label="สร้างตาราง" tone="text-indigo-300"
              hint={isSolving ? "กำลังจัดอยู่ — เปิดดูความคืบหน้า" : "จัดใหม่ทั้งโรงเรียน"}
              disabled={readOnly}
              onClick={() => { setShowActions(false); setShowSolver(true); }}
            />
            <ActionItem
              icon="✅" label="จัดให้เสร็จ" tone="text-emerald-300"
              hint="จัดใหม่ทั้งโรงเรียน แล้วไล่ปิดคาบว่างกลางวันให้หมดเท่าที่ทำได้ — คาบที่หาห้องไม่ได้จะขึ้นกรอบแดงให้หาห้องเอง"
              disabled={isSolving || readOnly}
              onClick={() => { setShowActions(false); void runSolver({ closeGapsHard: true }); }}
            />
            <ActionItem
              icon="🔧" label="แก้เฉพาะห้องที่เลือก" tone="text-amber-300"
              hint="จัดใหม่เฉพาะห้องที่ติ๊ก ห้องอื่นอยู่ที่เดิมทุกคาบ"
              disabled={isSolving || readOnly}
              onClick={() => { setShowActions(false); setShowRepair(true); }}
            />

            <div className="border-t border-gray-700 my-1" />

            <ActionItem
              icon="⚖️" label="เกลี่ยคาบครู" tone="text-sky-300"
              hint="ครูไม่มีคาบมากเกินไปในวันเดียว และไม่สอนติดกันยาวเกินจำเป็น — ตารางนักเรียนมีคาบเท่าเดิมในช่องเดิม"
              disabled={isSolving || readOnly}
              onClick={() => { setShowActions(false); setShowBalance(true); }}
            />
            <ActionItem
              icon="🏫" label="วิเคราะห์ห้อง" tone="text-teal-300"
              hint="คาบไหนเรียนลานหรือไม่มีห้อง ทั้งที่ห้องว่างอยู่ในชั่วโมงนั้น"
              disabled={readOnly}
              onClick={() => { setShowActions(false); setShowRoomAudit(true); }}
            />
            {/* ปุ่มตรวจคาบ — "ทั้งหมดนี้อาจจะทำเป็นปุ่มตรวจคาบ นานก็ได้"
                เครื่องตัวใหม่ จัดใหม่ทั้งโรงเรียนแล้วคืนเป็นข้อเสนอ ไม่เขียน
                ลงตารางที่ใช้อยู่ */}
            <ActionItem
              icon="🧪" label="ลองจัดใหม่ด้วยเครื่องตัวใหม่" tone="text-fuchsia-300"
              hint="จัดตารางใหม่ทั้งโรงเรียนตั้งแต่ต้น แล้วบอกว่าได้ดีกว่าที่ใช้อยู่ตรงไหน — ตารางที่ใช้อยู่ไม่ถูกแตะ"
              disabled={readOnly}
              onClick={() => { setShowActions(false); setShowPropose(true); }}
            />
            {/* จัดคาบของครูคนนี้ — เฉพาะตอนเปิดตารางของครูอยู่ เพราะทำงานกับ
                ครูคนนั้นคนเดียว */}
            {viewMode === "teacher" && selectedTeacherId != null && currentPage === "timetable" && (
              <ActionItem
                icon="🧭" label="จัดคาบครูคนนี้" tone="text-violet-300"
                hint="คาบของครูคนนี้แต่ละคาบย้ายไปไหนได้ ต้องสลับกับคาบไหน"
                disabled={readOnly}
                onClick={() => { setShowActions(false); setShowPlan(true); }}
              />
            )}
          </div>
        )}

        {showSolver && (
          <div className="absolute right-0 top-full mt-1 z-50">
            <SolverWidget onClose={() => setShowSolver(false)} />
          </div>
        )}
      </div>

      {/* CRUD Menu */}
      <div ref={crudRef} className="relative px-2 border-r border-gray-700 shrink-0">
        <button
          onClick={() => { setShowCrud((v) => !v); setShowSolver(false); }}
          className="flex items-center gap-1 px-2.5 py-1 bg-gray-700 hover:bg-gray-600 rounded text-xs text-gray-200 transition-colors border border-gray-600"
        >
          ⚙ จัดการ <span className="text-[10px]">▾</span>
        </button>
        {showCrud && (
          <div className="absolute right-0 top-full mt-1 bg-gray-800 border border-gray-700 rounded-lg shadow-xl overflow-y-auto overscroll-contain max-h-[calc(100vh-4.5rem)] z-50 min-w-[180px]">
            {CRUD_ITEMS.map((item) => (
              <React.Fragment key={item.id}>
                {item.divider && <div className="border-t border-gray-700 my-0.5" />}
                <button
                  onClick={() => { onCrudNav(item.id); setShowCrud(false); }}
                  className={clsx(
                    "w-full flex items-center gap-2 px-4 py-2 text-sm text-left transition-colors",
                    currentPage === item.id ? "bg-blue-700 text-white" : "text-gray-200 hover:bg-gray-700",
                  )}
                >
                  <span>{item.icon}</span>{item.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      <div className="ml-auto" />

      {/* แถบเทอมที่ปิด — อยู่ในหัวที่ติดบนจอ ไม่มีตัวจับเวลา ไม่มีปุ่มปิด */}
      {banner && (
        <div role="status" className="basis-full w-full mt-1 px-3 rounded py-1.5 bg-amber-400 text-amber-950 text-xs border-t border-amber-600">
          {banner.text && (
            <div className="flex items-center gap-2 flex-wrap">
              <strong className="text-sm">{banner.text}</strong>
              <span className="flex-1" />
              <button
                onClick={() => { setPrintPreset(null); setShowPrintOpts(true); }}
                className="px-2 py-0.5 rounded bg-white/80 border border-amber-700 font-semibold hover:bg-white">
                🖨 ปริ้นเทอมนี้
              </button>
              <button
                onClick={() => void backToLive()} disabled={leaving}
                className="px-2 py-0.5 rounded bg-amber-950 text-amber-50 font-semibold hover:bg-amber-900 disabled:opacity-50">
                {leaving ? "กำลังกลับ…" : "กลับไปเทอมปัจจุบัน"}
              </button>
            </div>
          )}
          {banner.note && <div className="mt-0.5 text-[11px] text-amber-900">{banner.note}</div>}
          {banner.error && (
            <div className="mt-0.5 flex items-start gap-2 text-red-800 font-semibold">
              <span className="flex-1">{banner.error}</span>
              <button
                onClick={() => useTimetableStore.getState().patch({ viewingError: null })}
                className="px-1 text-red-800 hover:text-red-950" title="ปิดข้อความนี้ (แถบเทอมยังอยู่)">✕</button>
            </div>
          )}
        </div>
      )}
      {showCheck && <ConsistencyModal onClose={() => setShowCheck(false)} />}
      {showPeriods && <PeriodCheckModal onClose={() => setShowPeriods(false)} />}
      {showCapacity && <CapacityModal onClose={() => setShowCapacity(false)} />}
      {showCurric && <CurriculumAuditModal onClose={() => setShowCurric(false)} />}
      {showRepair && <RepairClassesModal onClose={() => setShowRepair(false)} />}
      {showBalance && <BalanceTeachersModal onClose={() => setShowBalance(false)} />}
      {showPropose && <ProposeNewModal onClose={() => setShowPropose(false)} />}
      {showRoomAudit && <RoomAuditModal onClose={() => setShowRoomAudit(false)} />}
      {showPlan && selectedTeacherId != null && (
        <TeacherPlanModal teacherId={selectedTeacherId} onClose={() => setShowPlan(false)} />
      )}
      {/* Print options */}
      {showPrintOpts && (
        <PrintOptionsModal
          value={printPreset
            ? { ...printOptions, mode: printPreset, selectedIds: [], sort: "name" }
            : printOptions}
          onChange={onPrintOptionsChange}
          onConfirm={confirmPrint}
          onClose={() => setShowPrintOpts(false)}
        />
      )}
    </header>
  );
};
