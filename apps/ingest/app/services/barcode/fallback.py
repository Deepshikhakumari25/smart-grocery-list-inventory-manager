from app.schemas.barcode import BarcodeLookupResponse
from app.services.barcode.base import BarcodeProvider


class FallbackBarcodeProvider(BarcodeProvider):
    @property
    def name(self) -> str:
        return "local-fallback"

    async def lookup(self, barcode: str, barcode_format: str) -> BarcodeLookupResponse:
        # Honest fallback: never fabricate product mappings from barcode prefixes
        return BarcodeLookupResponse(
            found=False,
            barcode=barcode,
            format=barcode_format,
            provider=self.name,
            allow_manual_entry=True,
        )
