from app.config import settings
from app.services.barcode.base import BarcodeProvider
from app.services.barcode.fallback import FallbackBarcodeProvider
from app.services.barcode.openfoodfacts import OpenFoodFactsBarcodeProvider


def get_barcode_provider() -> BarcodeProvider:
    selected = settings.barcode_provider.strip().lower()
    if selected == "openfoodfacts":
        return OpenFoodFactsBarcodeProvider()
    return FallbackBarcodeProvider()
