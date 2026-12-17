"""
เว็บลงอัตรากำลัง: นำเข้าหลักสูตรจากไฟล์ Excel และดึงบางหลักสูตรจากภาคเรียนอื่น (POST /api/workload/curricula/import)

ใช้ฐานข้อมูลปลอมชุดเดียวกับ wlcurriculum.py · ห้อง 1-12 = ม.1/1-12 · กลุ่มสาระตามข้อมูลตั้งต้น (2 = คณิตศาสตร์)
"""
import sys

import mock_api
from wlcurriculum import ADMIN, HEAD, REQ, _call, _code, _db, _state, _subj, _term, _thai

fails: list[str] = []
Y, S = 2569, 2


def _plan(name="ม.1 ทั่วไป", rooms=("ม.1/7", "1/8"), lines=None):
    return {"name": name, "rooms": list(rooms), "lines": lines if lines is not None else [
        {"code": "ท21102", "name": "", "credits": "1.0", "weekly": "2", "kind": "พื้นฐาน", "department": ""},
        {"code": "ค21299", "name": "คณิตศาสตร์เพิ่มเติมใหม่", "credits": 1.5, "weekly": 3, "kind": "เพิ่มเติม",
         "department": "คณิตศาสตร์"},
        {"code": "ก21999", "name": "ชุมนุมใหม่", "credits": None, "weekly": 1, "kind": "กิจกรรม",
         "department": "กิจกรรมพัฒนาผู้เรียน"}]}


def _imp(db, plans, confirm=False, sess=ADMIN, **kw):
    body = {"year": Y, "semester": S, "source": "file", "plans": plans, "confirm": confirm, **kw}
    return _call(db, sess, mock_api.wl_curricula_import, REQ, body)


def test_match_department_by_short_or_full_name():
    deps = list(mock_api.DEPARTMENTS)
    assert mock_api.wl_match_department("คณิตศาสตร์", deps) == (2, None)
    assert mock_api.wl_match_department("กลุ่มสาระการเรียนรู้คณิตศาสตร์", deps) == (2, None)
    assert mock_api.wl_match_department(" กลุ่มสาระ คณิตศาสตร์ ", deps) == (2, None)
    assert mock_api.wl_match_department("สุขศึกษา", deps) == (6, None)
    assert mock_api.wl_match_department("", deps) == (None, None)
    gid, bad = mock_api.wl_match_department("ดาราศาสตร์", deps)
    assert gid is None and _thai(bad)


def test_preview_writes_nothing_and_reports_new_subjects():
    db = _db()
    before = _state(db)
    out = _imp(db, [_plan()])
    assert _state(db) == before
    assert out["done"] is False and out["problems"] == []
    assert out["counts"] == {"curricula": 1, "lines": 3, "groups": 2, "new_subjects": 2}
    assert [s["code"] for s in out["new_subjects"]] == ["ค21299", "ก21999"]
    assert out["summary"][0]["level"] == "ม.1" and out["summary"][0]["weekly"] == 6


def test_confirm_creates_curriculum_lines_rooms_and_new_subjects():
    db = _db()
    out = _imp(db, [_plan()], confirm=True)
    assert out["done"] is True
    view = _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year=str(Y), semester=str(S))
    (c,) = view["curricula"]
    assert c["name"] == "ม.1 ทั่วไป" and sorted(c["group_ids"]) == [7, 8]
    by = {ln["code"]: ln for ln in c["lines"]}
    # รหัสที่มีในทะเบียน: ผูกวิชา ชื่อและกลุ่มสาระมาจากทะเบียนเมื่อไฟล์เว้นว่าง
    assert by["ท21102"]["subject_id"] == _subj(db, "ท21102")["id"] and by["ท21102"]["name"] == "ภาษาไทยพื้นฐาน 2"
    assert by["ท21102"]["department_id"] == 1 and by["ท21102"]["weekly"] == 2 and by["ท21102"]["credits"] == 1
    # รหัสใหม่: สร้างวิชาในทะเบียนแล้วผูก
    new = _subj(db, "ค21299")
    assert new["name"] == "คณิตศาสตร์เพิ่มเติมใหม่" and new["department_id"] == 2 and new["sched_id"] is None
    assert by["ค21299"]["subject_id"] == new["id"] and by["ค21299"]["kind"] == "additional"
    assert _subj(db, "ก21999")["is_activity"] is True and by["ก21999"]["kind"] == "activity"
    (log,) = [r for r in db.tables["wl_curriculum_log"] if r["action"] == "import.file"]
    assert "สร้างวิชาใหม่ในทะเบียน 2 วิชา" in log["detail"]


def test_problems_block_confirm_and_nothing_changes():
    db = _db()
    _term(db)                                    # ม.1/1-6 อยู่ในหลักสูตร "ม.1/1-6" แล้ว
    before = _state(db)
    bad = [_plan(name="ม.1/1-6", rooms=["ม.1/1", "ม.9/9"]),
           _plan(name="ซ้ำห้อง", rooms=["ม.1/7"]), _plan(name="ซ้ำห้อง2", rooms=["ม.1/7"]),
           _plan(name="แถวผิด", rooms=[], lines=[
               {"code": "", "name": "x", "weekly": 1}, {"code": "X1", "name": "x", "weekly": 1.5},
               {"code": "X2", "name": "x", "weekly": 1, "kind": "อื่น ๆ"},
               {"code": "X3", "name": "", "weekly": 1},
               {"code": "X4", "name": "x", "weekly": 1, "department": "ดาราศาสตร์"},
               {"code": "X5", "name": "x", "weekly": 1, "credits": "หนึ่ง"}])]
    out = _imp(db, bad)
    text = "\n".join(out["problems"])
    for want in ("มีหลักสูตรชื่อนี้อยู่แล้ว", "ไม่พบห้อง ม.9/9", "อยู่ในหลักสูตร ม.1/1-6", "ซ้ำกับหลักสูตร ซ้ำห้อง",
                 "ต้องมีรหัสวิชา", "จำนวนเต็ม", "ประเภทต้องเป็น", "ต้องมีชื่อวิชา", "ไม่พบกลุ่มสาระ", "หน่วยกิต"):
        assert want in text, want
    assert any("ยังไม่มีห้องเรียน" in w for w in out["warnings"])
    c, d = _code(lambda: _imp(db, bad, confirm=True))
    assert c == 409 and _thai(d)
    assert _state(db) == before


def test_imports_into_a_term_that_already_has_curricula():
    db = _db()
    t = _term(db)
    _imp(db, [_plan()], confirm=True)
    names = {c["name"] for c in _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year=str(Y), semester=str(S))["curricula"]}
    assert names == {t["curriculum"]["name"], "ม.1 ทั่วไป"}


def test_filling_round_needs_department_and_gets_rows():
    db = _db()
    db.add("wl_rounds", year=Y, semester=S, label="2/2569", status="filling")
    out = _imp(db, [_plan(lines=[{"code": "Z1", "name": "ไม่มีกลุ่ม", "weekly": 1}])])
    assert any("ต้องระบุกลุ่มสาระ" in p for p in out["problems"])
    _imp(db, [_plan()], confirm=True)
    # แถวของรอบเกิดตามหลักสูตรใหม่: 3 บรรทัด × 2 ห้อง
    assert len(db.tables["wl_rows"]) == 6


def test_replace_overwrites_same_name_curricula_and_frees_rooms():
    db = _db()
    _imp(db, [_plan()], confirm=True)
    newer = _plan(rooms=("ม.1/7", "ม.1/8"), lines=[{"code": "ท21102", "name": "", "credits": 1, "weekly": 3,
                                                   "kind": "พื้นฐาน", "department": "ภาษาไทย"}])
    # ไม่ติ๊กวางทับ = ชื่อซ้ำและห้องซ้ำเป็นปัญหา
    plain = _imp(db, [newer])
    assert any("วางทับ" in p for p in plain["problems"]) and plain["replaced"] == 0
    before = _state(db)
    pre = _imp(db, [newer], replace=True)
    assert _state(db) == before
    assert pre["problems"] == [] and pre["replaced"] == 1 and any("วางทับ" in w for w in pre["warnings"])
    out = _imp(db, [newer], confirm=True, replace=True)
    assert out["done"] and out["replaced"] == 1
    (c,) = _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year=str(Y), semester=str(S))["curricula"]
    assert [(ln["code"], ln["weekly"]) for ln in c["lines"]] == [("ท21102", 3)] and sorted(c["group_ids"]) == [7, 8]
    # หลักสูตรที่ไม่อยู่ในไฟล์ไม่ถูกแตะ
    _imp(db, [_plan(name="อื่น", rooms=("ม.1/9",))], confirm=True)
    _imp(db, [newer], confirm=True, replace=True)
    names = {x["name"] for x in _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year=str(Y), semester=str(S))["curricula"]}
    assert names == {"ม.1 ทั่วไป", "อื่น"}


def test_replace_in_filling_round_warns_lost_teachers_then_rebuilds_rows():
    db = _db()
    db.add("wl_rounds", year=Y, semester=S, label="2/2569", status="filling")
    _imp(db, [_plan()], confirm=True)
    tid = db.add("wl_teachers", name="ครูทดสอบ")["id"]
    db.tables["wl_rows"][0]["teacher_id"] = tid
    pre = _imp(db, [_plan()], replace=True)
    assert any("1 แถวจะหาย" in w for w in pre["warnings"]), pre["warnings"]
    out = _imp(db, [_plan()], confirm=True, replace=True)
    assert out["done"] and len(db.tables["wl_rows"]) == 6
    assert all(r["teacher_id"] is None for r in db.tables["wl_rows"])


def test_delete_many_curricula_at_once():
    db = _db()
    _imp(db, [_plan(), _plan(name="สอง", rooms=("ม.1/9",)), _plan(name="สาม", rooms=())], confirm=True)
    cs = _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year=str(Y), semester=str(S))["curricula"]
    ids = {c["name"]: c["id"] for c in cs}
    before = _state(db)
    for bad in ({"year": Y, "semester": S, "ids": []}, {"year": Y, "semester": S, "ids": ["1"]},
                {"year": Y, "semester": 1, "ids": [ids["สอง"]]}):
        c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_curricula_delete_many, REQ, bad))
        assert c == 400 and _thai(d), (bad, c, d)
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_curricula_delete_many, REQ,
                               {"year": Y, "semester": S, "ids": [ids["สอง"], 99999]}))
    assert c == 404 and _thai(d)
    c, d = _code(lambda: _call(db, HEAD, mock_api.wl_curricula_delete_many, REQ,
                               {"year": Y, "semester": S, "ids": [ids["สอง"]]}))
    assert c == 403
    assert _state(db) == before
    out = _call(db, ADMIN, mock_api.wl_curricula_delete_many, REQ,
                {"year": Y, "semester": S, "ids": [ids["สอง"], ids["สาม"], ids["สอง"]]})
    assert out == {"ok": True, "deleted": 2}
    left = _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year=str(Y), semester=str(S))["curricula"]
    assert [c["name"] for c in left] == ["ม.1 ทั่วไป"]


def test_head_cannot_import_and_bad_source_is_400():
    db = _db()
    assert _code(lambda: _imp(db, [_plan()], sess=HEAD))[0] == 403
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_curricula_import, REQ,
                               {"year": Y, "semester": S, "source": "x"}))
    assert c == 400 and _thai(d)
    assert _imp(db, [])["problems"]


def test_pull_selected_curricula_from_another_term():
    db = _db()
    t = _term(db, 2569, 1)
    _call(db, ADMIN, mock_api.wl_curricula_create, REQ,
          {"year": 2569, "semester": 1, "name": "ไม่เอา", "group_ids": [9]})
    body = {"year": 2570, "semester": 1, "source": "term", "from_year": 2569, "from_semester": 1,
            "names": [t["curriculum"]["name"]], "confirm": True}
    out = _call(db, ADMIN, mock_api.wl_curricula_import, REQ, body)
    assert out["done"] and out["counts"]["curricula"] == 1 and out["counts"]["new_subjects"] == 0
    (c,) = _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year="2570", semester="1")["curricula"]
    src = _call(db, ADMIN, mock_api.wl_curricula_get, REQ, year="2569", semester="1")["curricula"][0]
    assert c["group_ids"] == src["group_ids"]
    keys = ("subject_id", "code", "name", "credits", "weekly", "kind", "department_id")
    assert [[ln[k] for k in keys] for ln in c["lines"]] == [[ln[k] for k in keys] for ln in src["lines"]]
    # ดึงซ้ำ = ชื่อซ้ำ → ตัวอย่างบอกปัญหา · ไม่เอาห้องมาก็ยังชื่อซ้ำ
    again = _call(db, ADMIN, mock_api.wl_curricula_import, REQ, {**body, "confirm": False})
    assert any("มีหลักสูตรชื่อนี้อยู่แล้ว" in p for p in again["problems"])
    # ไม่เอาห้องมา ใส่ภาคเรียนที่ห้องถูกใช้แล้วได้
    other = {**body, "year": 2570, "semester": 2, "with_rooms": False}
    _call(db, ADMIN, mock_api.wl_curricula_create, REQ,
          {"year": 2570, "semester": 2, "name": "มีห้องแล้ว", "group_ids": [1]})
    out = _call(db, ADMIN, mock_api.wl_curricula_import, REQ, other)
    assert out["done"] and out["counts"]["groups"] == 0
    # ภาคเรียนเดียวกัน 400 · ชื่อที่ไม่มี 404 · ไม่เลือก 400
    for bad, want in (({**body, "year": 2569, "semester": 1}, 400), ({**body, "names": ["ไม่มี"]}, 404),
                      ({**body, "names": []}, 400)):
        c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_curricula_import, REQ, bad))
        assert c == want and _thai(d), (bad, c, d)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
            except Exception as e:  # noqa: BLE001
                import traceback
                fails.append(f"{name}: {type(e).__name__} {e} {traceback.format_exc().splitlines()[-3]}")
    if fails:
        for f in fails:
            print("FAIL:", f)
        sys.exit(1)
    print("ALL PASS")
