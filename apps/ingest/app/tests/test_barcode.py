from fastapi.testclient import TestClient

from app.main import app
from app.routers.barcode import get_barcode_provider
from app.schemas.barcode import BarcodeLookupResponse
from app.services.barcode.base import BarcodeProvider, validate_barcode
from app.services.barcode.fallback import FallbackBarcodeProvider

client = TestClient(app)


class StubOpenFoodFactsProvider(BarcodeProvider):
    @property
    def name(self) -> str:
        return "openfoodfacts-mock"

    async def lookup(self, barcode: str, barcode_format: str) -> BarcodeLookupResponse:
        if barcode == "3017620422003":
            return BarcodeLookupResponse(
                found=True,
                barcode=barcode,
                format=barcode_format,
                provider=self.name,
                name="Hazelnut Spread",
                brand="Ferrero",
                category="Spreads",
                default_unit="GRAM",
                allow_manual_entry=True,
            )
        return BarcodeLookupResponse(
            found=False,
            barcode=barcode,
            format=barcode_format,
            provider=self.name,
            allow_manual_entry=True,
        )


def test_barcode_format_validation():
    assert validate_barcode("3017620422003").format == "EAN_13"
    assert validate_barcode("036000291452").format == "UPC_A"
    assert validate_barcode("96385074").format == "EAN_8"
    assert validate_barcode("3017620422004").valid is False
    assert validate_barcode("12345").valid is False


def test_barcode_invalid_returns_400():
    resp = client.get("/api/v1/barcode/12345")
    assert resp.status_code == 400


def test_890_prefix_does_not_fabricate_product_when_unknown():
    app.dependency_overrides[get_barcode_provider] = lambda: FallbackBarcodeProvider()
    try:
        # Valid EAN-13 check digit starting with 890
        resp = client.get("/api/v1/barcode/8901030895555")
        assert resp.status_code == 200
        body = resp.json()
        assert body["found"] is False
        assert body["name"] is None
        assert body["allow_manual_entry"] is True
    finally:
        app.dependency_overrides.clear()


def test_external_barcode_provider_hit():
    app.dependency_overrides[get_barcode_provider] = lambda: StubOpenFoodFactsProvider()
    try:
        resp = client.get("/api/v1/barcode/3017620422003")
        assert resp.status_code == 200
        body = resp.json()
        assert body["found"] is True
        assert body["name"] == "Hazelnut Spread"
        assert body["default_unit"] == "GRAM"
    finally:
        app.dependency_overrides.clear()
