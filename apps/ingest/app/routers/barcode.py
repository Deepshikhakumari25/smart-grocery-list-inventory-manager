from fastapi import APIRouter, Depends, HTTPException, status

from app.schemas.barcode import BarcodeLookupResponse
from app.services.barcode.base import BarcodeProvider, validate_barcode
from app.services.barcode.factory import get_barcode_provider

router = APIRouter(prefix="/api/v1/barcode", tags=["Barcode"])


@router.get("/{code}", response_model=BarcodeLookupResponse)
async def lookup_barcode(
    code: str,
    provider: BarcodeProvider = Depends(get_barcode_provider),
):
    validation = validate_barcode(code)
    if not validation.valid or not validation.format:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=validation.error or "Invalid barcode",
        )

    return await provider.lookup(validation.normalized, validation.format)
