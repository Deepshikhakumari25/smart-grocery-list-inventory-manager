from fastapi import APIRouter
from app.config import settings

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "smart-grocery-ingest",
        "ocr_provider": settings.ocr_provider,
        "barcode_provider": settings.barcode_provider,
    }
