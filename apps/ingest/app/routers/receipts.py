from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.config import settings
from app.schemas.receipt import ParseTextReceiptRequest, ReceiptExtractResponse
from app.services.ocr.base import OcrProvider, ReceiptValidationError, validate_receipt_bytes
from app.services.ocr.factory import get_ocr_provider
from app.services.ocr.parser import ReceiptTextParser

router = APIRouter(prefix="/api/v1/receipts", tags=["Receipts"])


@router.post("/extract", response_model=ReceiptExtractResponse)
async def extract_receipt(
    file: UploadFile = File(...),
    provider: OcrProvider = Depends(get_ocr_provider),
):
    data = await file.read()
    mime_type = file.content_type or "application/octet-stream"

    try:
        file_info = validate_receipt_bytes(
            data=data,
            mime_type=mime_type,
            max_bytes=settings.max_receipt_file_bytes,
        )
    except ReceiptValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return await provider.extract(
        data=data,
        filename=file.filename or "receipt",
        mime_type=file_info.mime_type,
        file_info=file_info,
    )


@router.post("/parse-text", response_model=ReceiptExtractResponse)
async def parse_receipt_text(payload: ParseTextReceiptRequest):
    parser = ReceiptTextParser()
    return parser.parse(payload.text, provider="text-parser-v1")
