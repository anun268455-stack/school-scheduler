"""
ครูสอนร่วมเพิ่ม (หลายคน) และตารางติดตาม — ฝั่งเซิร์ฟเวอร์

   "ช่วยเพิ่มระบบ เพิ่มครูสอนร่วมไปอีก โดยมีรูปบวกเพิ่มหลังชื่อ"
   "เลือกได้ว่าครูคนนี้จะเอาตารางของครูคนไหนมาเป็นแบบ แต่ตารางของนักเรียนจะเห็นแค่ครูคนแรก"

ข้อห้ามของผู้ใช้: ห้ามขยับคาบเดิม — ทุกข้อในนี้ตรวจว่าวัน/คาบของคาบที่มีอยู่ไม่เปลี่ยน
"""
import copy
import sys

import mock_api as M
from fastapi import HTTPException

fails: list[str] = []


def ok(cond: object, what: str) -> None:
    if not cond:
        fails.append(what)


def code(fn):
    try:
        fn()
    except HTTPException as e:
        return e.status_code, str(e.detail)
    return None, None


G1, G2 = (g["id"] for g in M._flat_groups()[:2])
T1, T2, T3, T4, DEP = (t["id"] for t in M.TEACHERS[:5])
SUBJ = M.SUBJECTS[0]["id"]


def slot(sid, gid, tid, day, period, **kw):
    return {"id": sid, "group_id": gid, "subject_id": SUBJ, "teacher_id": tid, "day": day, "period": period,
            "room_id": None, **kw}


def reset():
    M.SLOTS.clear()
    M.SLOTS.extend([slot(1, G1, T1, 0, 1), slot(2, G1, T1, 1, 2), slot(3, G2, T3, 0, 1), slot(4, G2, DEP, 2, 3)])
    M.REQUIREMENTS.clear()
    M.REQUIREMENTS.append({"id": 50, "group_id": G1, "subject_id": SUBJ, "teacher_id": T1, "weekly_count": 2,
                           "co_teacher_id": T2})
    for t in M.TEACHERS:
        t.pop("follows_teacher_id", None)
    M._FOLLOW_GEN[0] += 1


def places():
    return [(x["id"], x["day"], x["period"]) for x in M.SLOTS]


# ── ไม่ใช้ฟีเจอร์ใหม่ = ทุกอย่างเหมือนเดิม ──────────────────────────────────
reset()
before = copy.deepcopy(M.SLOTS)
M.get_slots()
ok([{k: v for k, v in x.items() if not k.endswith("_name") and k not in ("subject_code", "room_type", "activity_teacher_names")}
    for x in M.SLOTS] == before, "อ่านตารางอย่างเดียวต้องไม่เพิ่มช่องใหม่ในคาบ")
ok(all("follower_ids" not in x for x in M.get_slots()), "ไม่มีใครติดตาม = ไม่มี follower_ids")
ok(M._slot_teachers(M.SLOTS[0]) == {T1}, "คาบปกติ = ครูผู้สอนคนเดียว")

# ── ครูสอนร่วมเพิ่ม ──────────────────────────────────────────────────────
reset()
p0 = places()
out = M.set_more_coteachers(50, {"teacher_ids": [T4]})
ok(out["slots"] == 2, f"แปะลงสองคาบของแถว (ได้ {out['slots']})")
ok(places() == p0, "เพิ่มครูสอนร่วมต้องไม่ย้ายคาบ")
ok(M.SLOTS[0].get("more_co_teacher_ids") == [T4] and M.SLOTS[2].get("more_co_teacher_ids") is None, "เฉพาะคาบของแถวนี้")
ok(T4 in M._slot_teachers(M.SLOTS[0]), "ครูที่เพิ่มไม่ว่างในคาบนั้น")
ok(M.get_slots()[0].get("more_co_teacher_names") == [M.TEACHERS[3]["name"]], "ชื่อครูที่เพิ่มขึ้นในคาบ")
ok(any(x["id"] == 1 for x in M.get_slots(teacher_id=T4)), "คาบขึ้นในตารางของครูที่เพิ่ม")
# ชน: T3 สอน G2 วันจันทร์คาบ 1 ตรงกับคาบที่ 1 ของแถว
c, d = code(lambda: M.set_more_coteachers(50, {"teacher_ids": [T4, T3]}))
ok(c == 409 and "ชน" in (d or ""), f"ครูที่ติดคาบอื่นอยู่ → 409 ({c} {d})")
ok(M.REQUIREMENTS[0]["more_co_teacher_ids"] == [T4], "ชนแล้วไม่เปลี่ยนอะไร")
for bad in ([T1], [T2], [T4, T4], ["x"], [99999]):
    c, _ = code(lambda: M.set_more_coteachers(50, {"teacher_ids": bad}))
    ok(c == 400, f"รายการ {bad} ต้อง 400 (ได้ {c})")
ok(code(lambda: M.set_more_coteachers(999, {"teacher_ids": []}))[0] == 404, "แถวที่ไม่มี 404")
M.update_req(50, {"more_co_teacher_ids": [T3], "weekly_count": 2})
ok(M.REQUIREMENTS[0]["more_co_teacher_ids"] == [T4], "แก้แถวทาง PUT เปลี่ยนรายการไม่ได้")
M.set_more_coteachers(50, {"teacher_ids": []})
ok("more_co_teacher_ids" not in M.SLOTS[0] and "more_co_teacher_ids" not in M.REQUIREMENTS[0], "เอาออกหมด = กลับเป็นแบบเดิม")
M.set_more_coteachers(50, {"teacher_ids": [T4]})
M._purge_teacher(T4)
ok(M.SLOTS[0].get("more_co_teacher_ids") == [] and M.REQUIREMENTS[0].get("more_co_teacher_ids") == [], "ลบครู → หลุดจากรายการ")

# ── ตารางติดตาม ──────────────────────────────────────────────────────────
reset()
p0 = places()
out = M.set_follow(T4, {"target_id": T1})
ok(places() == p0, "ตั้งตารางติดตามต้องไม่ย้ายคาบ")
ok(T4 in M._slot_teachers(M.SLOTS[0]) and T4 not in M._slot_own_teachers(M.SLOTS[0]), "ผู้ติดตามไม่ว่างแต่ไม่ใช่ผู้สอน")
mine = [x["id"] for x in M.get_slots(teacher_id=T4)]
ok(sorted(mine) == [1, 2], f"ตารางของผู้ติดตาม = คาบของครูต้นแบบ (ได้ {mine})")
row = next(x for x in M.get_slots() if x["id"] == 1)
ok(row.get("follower_ids") == [T4] and row["teacher_id"] == T1, "หน้าเว็บได้ follower_ids แต่คาบยังเป็นของครูผู้สอน")
ok("follower_ids" not in M.SLOTS[0], "follower_ids ไม่ถูกเก็บลงคาบ")
ok(M._slot_teacher_ids_all(M.SLOTS[0]) == {T1}, "ข้อมูลเทอม/สถิติไม่นับผู้ติดตาม")
M.update_teacher(T4, {"name": M.TEACHERS[3]["name"], "follows_teacher_id": None})
ok(M.TEACHERS[3].get("follows_teacher_id") == T1, "แก้ข้อมูลครูทาง PUT ไม่ลบตารางติดตาม")
# ชน: DEP สอน G2 วันพุธคาบ 3 · ให้ T3 (สอนวันจันทร์คาบ 1 ชนกับ T1) ติดตาม T1
c, d = code(lambda: M.set_follow(T3, {"target_id": T1}))
ok(c == 409 and "ชน" in (d or ""), f"ผู้ติดตามมีคาบชน → 409 ({c} {d})")
ok(M.TEACHERS[2].get("follows_teacher_id") is None, "ชนแล้วไม่ตั้ง")
for bad, want in (((T4, T4), 400), ((DEP, T4), 400), ((T1, DEP), 400), ((DEP, 99999), 400)):
    c, _ = code(lambda: M.set_follow(bad[0], {"target_id": bad[1]}))
    ok(c == want, f"ตั้ง {bad} ต้อง {want} (ได้ {c})")
# ย้ายคาบของคนอื่นไปทับเวลาที่ผู้ติดตามไม่ว่าง → ตัวตรวจคาบชนเห็น
M.SLOTS.append(slot(9, G2, T4, 0, 1))
ok(id(M.SLOTS[-1]) in M._slots_in_teacher_clash(M.SLOTS), "คาบที่ลงทับเวลาติดตามถูกจับว่าชน")
M.SLOTS.pop()
M.set_follow(T4, {"target_id": None})
ok(T4 not in M._slot_teachers(M.SLOTS[0]), "ยกเลิกแล้วว่างเหมือนเดิม")
M.set_follow(T4, {"target_id": T1})
M._purge_teacher(T1)
ok(M.TEACHERS[3].get("follows_teacher_id") is None, "ลบครูต้นแบบ → ตารางติดตามถูกล้าง")

if fails:
    for f in fails:
        print("FAIL:", f)
    sys.exit(1)
print("ALL PASS")
