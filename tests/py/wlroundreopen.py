"""
รอบที่ปิดแล้วแต่ยังไม่ส่งเข้าโปรแกรมจัดตาราง: เปิดกลับมาแก้ (POST /rounds/{id}/reopen) · ลบ (POST /rounds/{id}/delete)
รอบที่ส่งแล้วถูกปฏิเสธทั้งสองทาง (ทดสอบรวมใน wlexportunlock.py)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import mock_api
from wlcurriculum import ADMIN, REQ, _call, _code, _state, _thai
from wlrows import HEAD1, _filling

fails: list[str] = []


def _close(db, rid):
    return _call(db, ADMIN, mock_api.wl_rounds_close, rid, REQ, {"confirm_label": "2/2569"})


def _rounds(db):
    return db.tables["wl_rounds"]


def test_reopen_closed_round():
    db, t, rnd = _filling()
    rid = rnd["id"]
    _close(db, rid)
    rows_before = [dict(r) for r in db.tables["wl_rows"] if r["round_id"] == rid]
    for s in db.tables["wl_dept_status"]:
        if s["round_id"] == rid:
            s["status"] = "approved"
    out = _call(db, ADMIN, mock_api.wl_rounds_reopen, rid, REQ)
    assert out["status"] == "filling" and out["closed_at"] is None, out
    (r,) = [x for x in _rounds(db) if x["id"] == rid]
    assert r["status"] == "filling" and r["closed_at"] is None, r
    assert all(s["status"] == "filling" for s in db.tables["wl_dept_status"] if s["round_id"] == rid)
    assert [dict(r) for r in db.tables["wl_rows"] if r["round_id"] == rid] == rows_before   # ครูที่ลงไว้อยู่ครบ
    # เปิดอยู่แล้ว → 409 ไม่มีอะไรเปลี่ยน
    before = _state(db)
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_rounds_reopen, rid, REQ))
    assert c == 409 and _thai(d) and "เฉพาะรอบที่ปิดแล้ว" in d, (c, d)
    assert _state(db) == before


def test_reopen_refused_when_other_round_open_and_for_head():
    db, t, rnd = _filling()
    rid = rnd["id"]
    _close(db, rid)
    c, d = _code(lambda: _call(db, HEAD1, mock_api.wl_rounds_reopen, rid, REQ))
    assert c == 403, (c, d)
    other = dict(next(x for x in _rounds(db) if x["id"] == rid))
    other.update(id=rid + 100, label="1/2570", year=2570, semester=1, status="filling", closed_at=None)
    _rounds(db).append(other)
    before = _state(db)
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_rounds_reopen, rid, REQ))
    assert c == 409 and "1/2570" in d and "ทีละรอบ" in d, (c, d)
    assert _state(db) == before


def test_delete_closed_round():
    db, t, rnd = _filling()
    rid = rnd["id"]
    # ยังเปิดให้กรอก → 409 บอกให้ปิดก่อน
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_rounds_delete, rid, REQ, {"confirm_label": "2/2569"}))
    assert c == 409 and "ปิดรอบก่อน" in d, (c, d)
    _close(db, rid)
    before = _state(db)
    for body in ({}, {"confirm_label": "2/2568"}, {"confirm_label": 2569}):
        c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_rounds_delete, rid, REQ, body))
        assert c == 400 and "2/2569" in d, (body, c, d)
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_rounds_delete, rid, REQ, None))
    assert c == 400, (c, d)
    c, d = _code(lambda: _call(db, HEAD1, mock_api.wl_rounds_delete, rid, REQ, {"confirm_label": "2/2569"}))
    assert c == 403, (c, d)
    assert _state(db) == before
    curricula = [dict(c) for c in db.tables["wl_curricula"]]
    assert _call(db, ADMIN, mock_api.wl_rounds_delete, rid, REQ, {"confirm_label": " 2/2569 "}) == {"ok": True}
    assert not any(x["id"] == rid for x in _rounds(db))
    for table in ("wl_rows", "wl_option_teachers", "wl_dept_status"):
        assert not any(r["round_id"] == rid for r in db.tables[table]), table
    assert [dict(c) for c in db.tables["wl_curricula"]] == curricula       # หลักสูตรไม่หาย
    c, d = _code(lambda: _call(db, ADMIN, mock_api.wl_rounds_delete, rid, REQ, {"confirm_label": "2/2569"}))
    assert c == 404 and _thai(d), (c, d)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn()
            except Exception as e:  # noqa: BLE001
                import traceback
                fails.append(f"{name}: {type(e).__name__} {e}\n{traceback.format_exc()[-1500:]}")
    if fails:
        for f in fails:
            print("FAIL:", f)
        sys.exit(1)
    print("ALL PASS")
