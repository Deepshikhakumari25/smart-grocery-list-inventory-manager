from datetime import datetime
import re
from typing import List, Optional, Tuple

from app.schemas.receipt import ReceiptExtractResponse, ReceiptLineSchema

UNIT_ALIASES = {
    "kg": "KILOGRAM",
    "kgs": "KILOGRAM",
    "kilogram": "KILOGRAM",
    "kilograms": "KILOGRAM",
    "g": "GRAM",
    "gm": "GRAM",
    "gms": "GRAM",
    "gram": "GRAM",
    "grams": "GRAM",
    "l": "LITER",
    "lt": "LITER",
    "ltr": "LITER",
    "liter": "LITER",
    "liters": "LITER",
    "litre": "LITER",
    "litres": "LITER",
    "ml": "MILLILITER",
    "milliliter": "MILLILITER",
    "pc": "PIECE",
    "pcs": "PIECE",
    "piece": "PIECE",
    "pieces": "PIECE",
    "ea": "PIECE",
    "doz": "DOZEN",
    "dz": "DOZEN",
    "dozen": "DOZEN",
    "pack": "PACK",
    "packs": "PACK",
    "pkt": "PACK",
    "pkts": "PACK",
    "bottle": "BOTTLE",
    "bottles": "BOTTLE",
    "btl": "BOTTLE",
    "can": "CAN",
    "cans": "CAN",
    "box": "BOX",
    "boxes": "BOX",
    "bag": "BAG",
    "bags": "BAG",
    "tbsp": "TABLESPOON",
    "tsp": "TEASPOON",
}

SKIP_LINE_KEYWORDS = (
    "subtotal",
    "sub total",
    "tax",
    "gst",
    "cgst",
    "sgst",
    "vat",
    "total",
    "amount due",
    "balance",
    "change",
    "cash",
    "card",
    "upi",
    "thank you",
    "invoice",
    "receipt",
    "date",
    "time",
    "phone",
    "tel:",
    "discount",
    "savings",
)

DATE_PATTERNS = [
    (r"\b(\d{4}-\d{2}-\d{2})\b", "%Y-%m-%d"),
    (r"\b(\d{2}/\d{2}/\d{4})\b", "%d/%m/%Y"),
    (r"\b(\d{2}-\d{2}-\d{4})\b", "%d-%m-%Y"),
]

TOTAL_PATTERN = re.compile(
    r"(?:grand\s+total|total\s+amount|amount\s+due|total)\s*[:\-]?\s*(?:[₹$€£]|rs\.?|inr|usd)?\s*(\d+(?:[.,]\d{1,2})?)",
    re.IGNORECASE,
)
SUBTOTAL_PATTERN = re.compile(
    r"(?:sub\s*total|subtotal)\s*[:\-]?\s*(?:[₹$€£]|rs\.?|inr|usd)?\s*(\d+(?:[.,]\d{1,2})?)",
    re.IGNORECASE,
)
TAX_PATTERN = re.compile(
    r"(?:tax|gst|vat)\s*[:\-]?\s*(?:[₹$€£]|rs\.?|inr|usd)?\s*(\d+(?:[.,]\d{1,2})?)",
    re.IGNORECASE,
)

# Examples matched:
# "2 x Whole Milk 1L 136.00"
# "Whole Milk 2 liter 136.00"
# "Roma Tomatoes 1.5 kg 75.00"
# "Farm Eggs 1 dozen $4.50"
ITEM_PRICE_END = re.compile(
    r"^(?P<body>.+?)\s+(?:[₹$€£]|rs\.?)?\s*(?P<price>\d+(?:[.,]\d{1,2})?)\s*$",
    re.IGNORECASE,
)
QTY_PREFIX = re.compile(
    r"^(?P<qty>\d+(?:\.\d+)?)\s*(?:x|X|\*)?\s+(?P<rest>.+)$"
)
INLINE_UNIT = re.compile(
    r"(?P<qty>\d+(?:\.\d+)?)\s*(?P<unit>kgs?|kilograms?|gms?|grams?|g|ltrs?|liters?|litres?|l|ml|pcs?|pieces?|doz(?:en)?|packs?|pkts?|bottles?|btl|cans?|boxes?|bags?|tbsp|tsp)\b",
    re.IGNORECASE,
)


class ReceiptTextParser:
    def parse(
        self,
        raw_text: str,
        provider: str,
        warnings: Optional[List[str]] = None,
    ) -> ReceiptExtractResponse:
        lines_raw = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
        store_name = self._extract_store_name(lines_raw)
        receipt_date = self._extract_date(raw_text)
        currency = self._detect_currency(raw_text)
        subtotal_amount = self._extract_money(SUBTOTAL_PATTERN, lines_raw)
        tax_amount = self._extract_money(TAX_PATTERN, lines_raw)
        total_amount = self._extract_money(TOTAL_PATTERN, lines_raw)

        extracted_lines: List[ReceiptLineSchema] = []
        line_num = 1

        for ln in lines_raw:
            lower = ln.lower()
            if any(k in lower for k in SKIP_LINE_KEYWORDS):
                continue
            if self._looks_like_header_or_separator(ln):
                continue

            parsed_item = self._parse_item_line(ln)
            if parsed_item is None:
                continue

            product_name, quantity, unit, unit_price, total_price = parsed_item
            extracted_lines.append(
                ReceiptLineSchema(
                    line_number=line_num,
                    raw_text=ln,
                    product_name=product_name,
                    quantity=quantity,
                    unit=unit,
                    unit_price=unit_price,
                    total_price=total_price,
                )
            )
            line_num += 1

        if total_amount is None and extracted_lines:
            priced = [l.total_price for l in extracted_lines if l.total_price is not None]
            if priced:
                total_amount = round(sum(priced), 2)

        return ReceiptExtractResponse(
            provider=provider,
            status="PROCESSED" if extracted_lines else "MANUAL_REVIEW",
            store_name=store_name,
            receipt_date=receipt_date,
            currency=currency,
            subtotal_amount=subtotal_amount,
            tax_amount=tax_amount,
            total_amount=total_amount,
            raw_text=raw_text,
            lines=extracted_lines,
            warnings=warnings or [],
            requires_user_confirmation=True,
        )

    def _looks_like_header_or_separator(self, line: str) -> bool:
        if re.fullmatch(r"[-=*_.#/\s]{3,}", line):
            return True
        if re.search(r"\b\d{4}-\d{2}-\d{2}\b", line) and len(line) <= 25:
            return True
        return False

    def _extract_store_name(self, lines: List[str]) -> Optional[str]:
        for ln in lines[:4]:
            lower = ln.lower()
            if any(k in lower for k in ("receipt", "invoice", "date", "tel", "gst")):
                continue
            if ITEM_PRICE_END.match(ln):
                continue
            if len(ln) >= 2 and not re.fullmatch(r"[-=*_.\s\d]+", ln):
                return ln[:140]
        return None

    def _extract_date(self, text: str) -> Optional[str]:
        for pattern, fmt in DATE_PATTERNS:
            m = re.search(pattern, text)
            if m:
                try:
                    dt = datetime.strptime(m.group(1), fmt)
                    return dt.date().isoformat()
                except ValueError:
                    continue
        return None

    def _detect_currency(self, text: str) -> str:
        upper = text.upper()
        if "₹" in text or "INR" in upper or re.search(r"\bRS\.?\b", upper):
            return "INR"
        if "€" in text or "EUR" in upper:
            return "EUR"
        if "£" in text or "GBP" in upper:
            return "GBP"
        return "USD"

    def _extract_money(
        self, pattern: re.Pattern[str], lines: List[str]
    ) -> Optional[float]:
        for ln in reversed(lines):
            m = pattern.search(ln)
            if m:
                val = float(m.group(1).replace(",", "."))
                return round(val, 2)
        return None

    def _parse_item_line(
        self, line: str
    ) -> Optional[Tuple[str, float, str, Optional[float], Optional[float]]]:
        m = ITEM_PRICE_END.match(line)
        if not m:
            return None

        body = m.group("body").strip()
        price_str = m.group("price").replace(",", ".")
        total_price = round(float(price_str), 2)

        if not any(ch.isalpha() for ch in body):
            return None

        quantity = 1.0
        unit = "PIECE"

        # Check explicit prefix quantity (e.g., "2 x Whole Milk 1L")
        prefix_match = QTY_PREFIX.match(body)
        if prefix_match:
            qty_candidate = float(prefix_match.group("qty"))
            if 0 < qty_candidate <= 10000:
                quantity = qty_candidate
                body = prefix_match.group("rest").strip()

        # Check inline unit/quantity descriptor (e.g., "Roma Tomatoes 1.5 kg" or "Milk 1L")
        inline_matches = list(INLINE_UNIT.finditer(body))
        if inline_matches:
            last_match = inline_matches[-1]
            raw_unit = last_match.group("unit").lower()
            mapped_unit = UNIT_ALIASES.get(raw_unit, "PIECE")
            inline_qty = float(last_match.group("qty"))

            if prefix_match:
                # e.g., "2 x Milk 1L" -> keep 2 PACK or multiply? Use pack count if prefix & size both present
                unit = mapped_unit if quantity == 1 else "PACK"
            else:
                quantity = inline_qty
                unit = mapped_unit
                # Remove trailing inline qty+unit from product name cleanly
                start, end = last_match.span()
                cleaned = (body[:start] + body[end:]).strip(" -@x")
                if cleaned:
                    body = cleaned

        unit_price = round(total_price / quantity, 2) if quantity > 0 else total_price
        product_name = re.sub(r"\s{2,}", " ", body).strip(" -:@")
        if not product_name:
            return None

        return product_name[:200], round(quantity, 3), unit, unit_price, total_price
