from app.config import settings
from app.services.ocr.base import OcrProvider
from app.services.ocr.lightweight_ocr import LightweightOcrProvider
from app.services.ocr.paddle_ocr import OptionalPaddleOcrProvider


def get_ocr_provider() -> OcrProvider:
    selected = settings.ocr_provider.strip().lower()
    if selected == "paddleocr":
        return OptionalPaddleOcrProvider()
    return LightweightOcrProvider()
