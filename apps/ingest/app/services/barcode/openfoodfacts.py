import re
from typing import Optional
import httpx

from app.config import settings
from app.schemas.barcode import BarcodeLookupResponse
from app.services.barcode.base import BarcodeProvider


def _infer_unit(quantity_text: Optional[str]) -> Optional[str]:
    if not quantity_text:
        return None
    lower = quantity_text.lower()
    if re.search(r"\b\d+(?:\.\d+)?\s*(kg|kilogram)", lower):
        return "KILOGRAM"
    if re.search(r"\b\d+(?:\.\d+)?\s*(g|gm|gram)", lower):
        return "GRAM"
    if re.search(r"\b\d+(?:\.\d+)?\s*(ml|milliliter)", lower):
        return "MILLILITER"
    if re.search(r"\b\d+(?:\.\d+)?\s*(l|lt|ltr|liter|litre)", lower):
        return "LITER"
    return "PACK"


class OpenFoodFactsBarcodeProvider(BarcodeProvider):
    @property
    def name(self) -> str:
        return "openfoodfacts"

    async def lookup(self, barcode: str, barcode_format: str) -> BarcodeLookupResponse:
        url = f"{settings.openfoodfacts_base_url.rstrip('/')}/api/v2/product/{barcode}.json"
        timeout_sec = max(1.0, settings.openfoodfacts_timeout_ms / 1000.0)

        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                resp = await client.get(
                    url,
                    headers={"User-Agent": "SmartGroceryInventoryManager/1.0"},
                )

            if resp.status_code != 200:
                return BarcodeLookupResponse(
                    found=False,
                    barcode=barcode,
                    format=barcode_format,
                    provider=self.name,
                    allow_manual_entry=True,
                )

            data = resp.json()
            if data.get("status") != 1 or not data.get("product"):
                return BarcodeLookupResponse(
                    found=False,
                    barcode=barcode,
                    format=barcode_format,
                    provider=self.name,
                    allow_manual_entry=True,
                )

            prod = data["product"]
            name = (
                prod.get("product_name")
                or prod.get("product_name_en")
                or prod.get("generic_name")
            )
            if not name:
                return BarcodeLookupResponse(
                    found=False,
                    barcode=barcode,
                    format=barcode_format,
                    provider=self.name,
                    allow_manual_entry=True,
                )

            brands = prod.get("brands")
            categories_tags = prod.get("categories_tags") or []
            category = None
            if categories_tags and isinstance(categories_tags, list):
                category = str(categories_tags[0]).split(":")[-1].replace("-", " ").title()
            elif prod.get("categories"):
                category = str(prod["categories"]).split(",")[0].strip()

            return BarcodeLookupResponse(
                found=True,
                barcode=barcode,
                format=barcode_format,
                provider=self.name,
                name=str(name).strip()[:200],
                brand=str(brands).split(",")[0].strip()[:140] if brands else None,
                category=category[:100] if category else "Uncategorized",
                default_unit=_infer_unit(prod.get("quantity")),
                allow_manual_entry=True,
                raw={
                    "quantity": prod.get("quantity"),
                    "categories": prod.get("categories"),
                },
            )
        except Exception:
            return BarcodeLookupResponse(
                found=False,
                barcode=barcode,
                format=barcode_format,
                provider="openfoodfacts-unavailable",
                allow_manual_entry=True,
            )
