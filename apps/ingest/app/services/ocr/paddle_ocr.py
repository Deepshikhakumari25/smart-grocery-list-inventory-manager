import importlib
from app.schemas.receipt import ReceiptExtractResponse
from app.services.ocr.base import OcrProvider, ValidatedFileInfo
from app.services.ocr.lightweight_ocr import LightweightOcrProvider
from app.services.ocr.parser import ReceiptTextParser


class OptionalPaddleOcrProvider(OcrProvider):
    """
    Adapter for PaddleOCR when explicitly enabled and installed.
    Falls back cleanly to LightweightOcrProvider when paddleocr is not installed.
    """

    def __init__(self) -> None:
        self._fallback = LightweightOcrProvider()
        self._parser = ReceiptTextParser()

    @property
    def name(self) -> str:
        return "paddleocr-adapter"

    async def extract(
        self,
        data: bytes,
        filename: str,
        mime_type: str,
        file_info: ValidatedFileInfo,
    ) -> ReceiptExtractResponse:
        if file_info.mime_type in ("text/plain", "application/pdf"):
            return await self._fallback.extract(data, filename, mime_type, file_info)

        try:
            paddle_mod = importlib.import_module("paddleocr")
            numpy_mod = importlib.import_module("numpy")
            pil_image = importlib.import_module("PIL.Image")
            from io import BytesIO

            img = numpy_mod.array(pil_image.open(BytesIO(data)).convert("RGB"))
            ocr = paddle_mod.PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
            result = ocr.ocr(img, cls=True)
            lines = []
            for block in result or []:
                for item in block or []:
                    if len(item) >= 2 and item[1]:
                        lines.append(str(item[1][0]))
            text = "\n".join(lines)
            if text.strip():
                return self._parser.parse(text, provider="paddleocr")
        except Exception:
            pass

        resp = await self._fallback.extract(data, filename, mime_type, file_info)
        resp.warnings.insert(
            0,
            "PaddleOCR package is not installed; fell back to lightweight OCR provider.",
        )
        return resp
