"""
เว็บลงอัตรากำลัง: ปุ่ม "ดูรหัส" ของผู้ดูแลระบบ

สำเนารหัสเก็บแบบล็อกด้วยกุญแจ WORKLOAD_CODE_KEY ของ Render · ฐานข้อมูลไม่มีกุญแจ
ตัวทดสอบนี้ไม่ใช้รหัสหรือกุญแจจริงของโรงเรียน (ค่าข้างล่างเป็นค่าทดสอบที่สร้างขึ้นเอง)
"""
import contextlib
import os
import sys
from types import SimpleNamespace

from fastapi import HTTPException

import mock_api

fails: list[str] = []
KEY_A = "test-key-aaaaaaaaaaaaaaaa"
KEY_B = "test-key-bbbbbbbbbbbbbbbb"


def _code(fn):
    try:
        return None, fn()
    except HTTPException as e:
        return e.status_code, e.detail


def test_seal_round_trip_thai_and_ascii():
    keys = mock_api.wl_seal_keys(KEY_A)
    for code in ("Thai01x", "ครูใหญ่2569", "a" * 200):
        blob = mock_api.wl_seal(code, keys)
        assert code.encode() not in blob
        assert mock_api.wl_unseal(blob, keys) == code


def test_seal_is_randomised():
    keys = mock_api.wl_seal_keys(KEY_A)
    assert mock_api.wl_seal("same-code", keys) != mock_api.wl_seal("same-code", keys)


def test_wrong_key_or_tampered_blob_fails():
    ka, kb = mock_api.wl_seal_keys(KEY_A), mock_api.wl_seal_keys(KEY_B)
    blob = mock_api.wl_seal("secret99", ka)
    assert mock_api.wl_unseal(blob, kb) is None
    bad = bytearray(blob); bad[20] ^= 1
    assert mock_api.wl_unseal(bytes(bad), ka) is None
    assert mock_api.wl_unseal(b"", ka) is None
    assert mock_api.wl_unseal(None, ka) is None
    assert mock_api.wl_unseal(b"\x02" + blob[1:], ka) is None
    assert mock_api.wl_unseal(memoryview(blob), ka) == "secret99"


def test_key_must_be_long_enough():
    assert mock_api.wl_seal_keys(None) is None
    assert mock_api.wl_seal_keys("") is None
    assert mock_api.wl_seal_keys("short-key") is None
    assert mock_api.wl_seal_keys("x" * (mock_api.WL_CODE_KEY_MIN_LEN - 1)) is None
    assert mock_api.wl_seal_keys("x" * mock_api.WL_CODE_KEY_MIN_LEN) is not None


def test_no_key_means_no_copy():
    old = os.environ.pop(mock_api.WL_CODE_KEY_ENV, None)
    try:
        assert mock_api._wl_seal_or_none("abcdefg") is None
        os.environ[mock_api.WL_CODE_KEY_ENV] = KEY_A
        blob = mock_api._wl_seal_or_none("abcdefg")
        assert mock_api.wl_unseal(blob, mock_api.wl_seal_keys(KEY_A)) == "abcdefg"
    finally:
        os.environ.pop(mock_api.WL_CODE_KEY_ENV, None)
        if old is not None:
            os.environ[mock_api.WL_CODE_KEY_ENV] = old


def test_view_note():
    keys = mock_api.wl_seal_keys(KEY_A)
    assert mock_api.wl_code_view_note(b"x", None) == mock_api.WL_KEY_MISSING
    assert mock_api.wl_code_view_note(None, keys) == mock_api.WL_NOT_SEALED
    assert mock_api.wl_code_view_note(b"x", keys) is None


# ── route: ใช้ฐานข้อมูลปลอมและแทน _wl_code_rows / wl_require_admin ─────────────
class _Env:
    def __init__(self, rows, role="admin", key=KEY_A):
        self.rows, self.role, self.key = rows, role, key

    def __enter__(self):
        self.saved = {k: getattr(mock_api, k) for k in ("_wl_db", "_wl_code_rows", "wl_require_admin")}
        self.old_key = os.environ.pop(mock_api.WL_CODE_KEY_ENV, None)
        if self.key is not None:
            os.environ[mock_api.WL_CODE_KEY_ENV] = self.key

        @contextlib.contextmanager
        def fake_db():
            yield SimpleNamespace()
        mock_api._wl_db = fake_db
        mock_api._wl_code_rows = lambda cur, exclude_id=None: self.rows
        role = self.role

        def req_admin(request, cur):
            if role != "admin":
                raise HTTPException(403, mock_api.WL_ADMIN_ONLY)
            return {"role": "admin", "token_hash": b"t"}
        mock_api.wl_require_admin = req_admin
        return self

    def __exit__(self, *a):
        for k, v in self.saved.items():
            setattr(mock_api, k, v)
        os.environ.pop(mock_api.WL_CODE_KEY_ENV, None)
        if self.old_key is not None:
            os.environ[mock_api.WL_CODE_KEY_ENV] = self.old_key


def _row(i, sealed, role="head"):
    return {"id": i, "role": role, "department_id": None if role == "admin" else i,
            "label": f"กลุ่ม {i}", "salt": b"s", "hash": b"h", "active": True, "sealed": sealed}


REQ = SimpleNamespace(headers={})


def test_reveal_returns_code_without_cache():
    blob = mock_api.wl_seal("Math2569x", mock_api.wl_seal_keys(KEY_A))
    with _Env([_row(1, None, "admin"), _row(2, blob)]):
        s, res = _code(lambda: mock_api.wl_codes_reveal(2, REQ))
        assert s is None and res.content == {"code": "Math2569x"}
        assert res.headers.get("Cache-Control") == "no-store"


def test_reveal_refusals_are_thai_and_specific():
    blob = mock_api.wl_seal("Math2569x", mock_api.wl_seal_keys(KEY_A))
    with _Env([_row(2, blob)], role="head"):
        assert _code(lambda: mock_api.wl_codes_reveal(2, REQ))[0] == 403
    with _Env([_row(2, blob)]):
        assert _code(lambda: mock_api.wl_codes_reveal(9, REQ))[0] == 404
    with _Env([_row(2, None)]):
        assert _code(lambda: mock_api.wl_codes_reveal(2, REQ)) == (409, mock_api.WL_NOT_SEALED)
    with _Env([_row(2, blob)], key=None):
        assert _code(lambda: mock_api.wl_codes_reveal(2, REQ)) == (409, mock_api.WL_KEY_MISSING)
    with _Env([_row(2, blob)], key=KEY_B):
        assert _code(lambda: mock_api.wl_codes_reveal(2, REQ)) == (409, mock_api.WL_SEAL_BROKEN)


def test_list_has_view_state_and_never_the_code():
    blob = mock_api.wl_seal("Math2569x", mock_api.wl_seal_keys(KEY_A))
    with _Env([_row(1, None, "admin"), _row(2, blob)]):
        out = mock_api.wl_codes_list(REQ)
        assert [r["viewable"] for r in out] == [False, True]
        assert out[0]["view_note"] == mock_api.WL_NOT_SEALED and out[1]["view_note"] is None
        assert [r["view_reason"] for r in out] == ["not_sealed", None]
        assert all("sealed" not in r and "code" not in r for r in out)
        assert "Math2569x" not in repr(out)
    with _Env([_row(2, blob)], key=None):
        out = mock_api.wl_codes_list(REQ)
        assert out[0]["viewable"] is False and out[0]["view_note"] == mock_api.WL_KEY_MISSING
        assert out[0]["view_reason"] == "no_key"


for name, fn in list(globals().items()):
    if name.startswith("test_") and callable(fn):
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            fails.append(f"{name}: {type(e).__name__} {e}")

if fails:
    for f in fails:
        print("FAIL:", f)
    sys.exit(1)
print("ALL PASS")
