from abc import ABC, abstractmethod
from dataclasses import dataclass
import struct
from typing import Optional, Tuple

from app.schemas.receipt import ReceiptExtractResponse


class ReceiptValidationError(ValueError):
    """Raised when an uploaded receipt file fails validation."""


ALLOWED_MIME_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
    "text/plain",
}


@dataclass
class ValidatedFileInfo:
    mime_type: str
    size_bytes: int
    width: Optional[int] = None
    height: Optional[int] = None


def validate_receipt_bytes(
    data: bytes,
    mime_type: str,
    max_bytes: int,
) -> ValidatedFileInfo:
    if not data:
        raise ReceiptValidationError("Uploaded receipt file is empty.")

    if len(data) > max_bytes:
        raise ReceiptValidationError(
            f"Receipt file size ({len(data)} bytes) exceeds limit ({max_bytes} bytes)."
        )

    normalized_mime = (mime_type or "").split(";")[0].strip().lower()
    if normalized_mime not in ALLOWED_MIME_TYPES:
        raise ReceiptValidationError(f"Unsupported receipt MIME type: {mime_type}")

    width: Optional[int] = None
    height: Optional[int] = None

    if normalized_mime == "image/png":
        if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
            raise ReceiptValidationError("Invalid PNG file header.")
        width, height = struct.unpack(">II", data[16:24])
        if width <= 0 or height <= 0:
            raise ReceiptValidationError("Invalid PNG image dimensions.")

    elif normalized_mime == "image/jpeg":
        if len(data) < 4 or data[0:3] != b"\xff\xd8\xff":
            raise ReceiptValidationError("Invalid JPEG file header.")
        width, height = _extract_jpeg_dimensions(data)

    elif normalized_mime == "image/webp":
        if len(data) < 16 or data[0:4] != b"RIFF" or data[8:12] != b"WEBP":
            raise ReceiptValidationError("Invalid WEBP file header.")

    elif normalized_mime == "application/pdf":
        if not data.startswith(b"%PDF-"):
            raise ReceiptValidationError("Invalid PDF file header.")

    elif normalized_mime == "text/plain":
        if b"\x00" in data:
            raise ReceiptValidationError("Invalid binary data in text receipt.")

    return ValidatedFileInfo(
        mime_type=normalized_mime,
        size_bytes=len(data),
        width=width,
        height=height,
    )


def _extract_jpeg_dimensions(data: bytes) -> Tuple[Optional[int], Optional[int]]:
    idx = 2
    length = len(data)
    while idx + 9 < length:
        if data[idx] != 0xFF:
            break
        marker = data[idx + 1]
        if marker in (0xC0, 0xC1, 0xC2):
            height, width = struct.unpack(">HH", data[idx + 5 : idx + 9])
            return width, height
        if marker in (0xD8, 0xD9):
            idx += 2
            continue
        seg_len = struct.unpack(">H", data[idx + 2 : idx + 4])[0]
        if seg_len < 2:
            break
        idx += 2 + seg_len
    return None, None


class OcrProvider(ABC):
    @property
    @abstractmethod
    def name(self) -> str:
        """Provider identifier."""

    @abstractmethod
    async def extract(
        self,
        data: bytes,
        filename: str,
        mime_type: str,
        file_info: ValidatedFileInfo,
    ) -> ReceiptExtractResponse:
        """Extract structured receipt data from a validated upload."""
