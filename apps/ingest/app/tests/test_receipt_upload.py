import struct
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _minimal_valid_png(width: int = 10, height: int = 10) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + ihdr + b"\x00\x00\x00\x00"


def test_upload_text_receipt():
    content = b"GreenValley Organic\n2026-12-05\nOrganic Oats 1 kg $6.50\nTotal: $6.50\n"
    resp = client.post(
        "/api/v1/receipts/extract",
        files={"file": ("receipt.txt", content, "text/plain")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "PROCESSED"
    assert body["requires_user_confirmation"] is True
    assert len(body["lines"]) == 1
    assert body["lines"][0]["product_name"] == "Organic Oats"
    assert body["lines"][0]["unit"] == "KILOGRAM"
    assert body["lines"][0]["total_price"] == 6.5


def test_upload_valid_png_returns_manual_review_without_fake_items():
    png_bytes = _minimal_valid_png(120, 240)
    resp = client.post(
        "/api/v1/receipts/extract",
        files={"file": ("receipt.png", png_bytes, "image/png")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "MANUAL_REVIEW"
    assert body["lines"] == []
    assert any("120x240" in w for w in body["warnings"])


def test_reject_disguised_png_file():
    resp = client.post(
        "/api/v1/receipts/extract",
        files={"file": ("fake.png", b"not actually a png", "image/png")},
    )
    assert resp.status_code == 400
    assert "PNG" in resp.json()["detail"]


def test_reject_unsupported_mime_type():
    resp = client.post(
        "/api/v1/receipts/extract",
        files={"file": ("malware.exe", b"MZ...", "application/x-msdownload")},
    )
    assert resp.status_code == 400


def test_reject_empty_upload():
    resp = client.post(
        "/api/v1/receipts/extract",
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert resp.status_code == 400
