from io import BytesIO
import importlib
from pypdf import PdfReader

from app.schemas.receipt import ReceiptExtractResponse
from app.services.ocr.base import OcrProvider, ValidatedFileInfo
from app.services.ocr.parser import ReceiptTextParser


class LightweightOcrProvider(OcrProvider):
    """
    Lightweight, zero-bloat OCR provider:
    - Plain text receipts: parsed directly.
    - Text PDFs: extracted via pypdf and parsed.
    - Images: validated structurally; uses pytesseract if installed on host,
      otherwise gracefully returns MANUAL_REVIEW with zero fabricated lines.
    """

    def __init__(self) -> None:
        self._parser = ReceiptTextParser()

    @property
    def name(self) -> str:
        return "lightweight-ocr-v1"

    async def extract(
        self,
        data: bytes,
        filename: str,
        mime_type: str,
        file_info: ValidatedFileInfo,
    ) -> ReceiptExtractResponse:
        if file_info.mime_type == "text/plain":
            text = data.decode("utf-8", errors="replace")
            return self._parser.parse(text, provider=self.name)

        if file_info.mime_type == "application/pdf":
            try:
                reader = PdfReader(BytesIO(data))
                extracted_pages = [
                    (page.extract_text() or "").strip() for page in reader.pages
                ]
                combined = "\n".join(p for p in extracted_pages if p)
                if combined.strip():
                    return self._parser.parse(combined, provider=self.name)
                return ReceiptExtractResponse(
                    provider=self.name,
                    status="MANUAL_REVIEW",
                    warnings=[
                        "PDF contains no embedded text layer (scanned PDF). Please review and enter lines manually."
                    ],
                    requires_user_confirmation=True,
                )
            except Exception as exc:
                return ReceiptExtractResponse(
                    provider=self.name,
                    status="MANUAL_REVIEW",
                    warnings=[f"Could not extract PDF text cleanly: {exc}"],
                    requires_user_confirmation=True,
                )

        # Image upload: optionally invoke pytesseract + PIL if installed
        try:
            pytesseract = importlib.import_module("pytesseract")
            pil_image = importlib.import_module("PIL.Image")
            image = pil_image.open(BytesIO(data))
            ocr_text = pytesseract.image_to_string(image)
            if ocr_text and ocr_text.strip():
                return self._parser.parse(ocr_text, provider="lightweight-tesseract")
        except Exception:
            pass

        dims = (
            f" ({file_info.width}x{file_info.height})"
            if file_info.width and file_info.height
            else ""
        )
        return ReceiptExtractResponse(
            provider=self.name,
            status="MANUAL_REVIEW",
            warnings=[
                f"Image receipt validated{dims}, but no local native OCR engine (Tesseract/PaddleOCR) is enabled. Enter or confirm lines manually."
            ],
            requires_user_confirmation=True,
        )
