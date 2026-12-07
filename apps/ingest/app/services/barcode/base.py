from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional

from app.schemas.barcode import BarcodeLookupResponse


@dataclass
class BarcodeValidationResult:
    valid: bool
    normalized: str
    format: Optional[str] = None
    error: Optional[str] = None


def _mod10_check_digit(data_digits: str) -> int:
    total = 0
    length = len(data_digits)
    for i, ch in enumerate(data_digits):
        pos_from_right = length - i
        weight = 3 if pos_from_right % 2 == 1 else 1
        total += int(ch) * weight
    return (10 - (total % 10)) % 10


def validate_barcode(raw_code: str) -> BarcodeValidationResult:
    code = raw_code.strip()
    if not code.isdigit():
        return BarcodeValidationResult(
            valid=False,
            normalized=code,
            error="Barcode must contain digits only.",
        )

    if len(code) == 13:
        fmt = "EAN_13"
    elif len(code) == 12:
        fmt = "UPC_A"
    elif len(code) == 8:
        fmt = "EAN_8"
    else:
        return BarcodeValidationResult(
            valid=False,
            normalized=code,
            error="Unsupported barcode length. Supported formats: EAN-13, UPC-A, EAN-8.",
        )

    expected = _mod10_check_digit(code[:-1])
    actual = int(code[-1])
    if expected != actual:
        return BarcodeValidationResult(
            valid=False,
            normalized=code,
            format=fmt,
            error=f"Invalid {fmt} check digit.",
        )

    return BarcodeValidationResult(valid=True, normalized=code, format=fmt)


class BarcodeProvider(ABC):
    @property
    @abstractmethod
    def name(self) -> str:
        """Provider name."""

    @abstractmethod
    async def lookup(self, barcode: str, barcode_format: str) -> BarcodeLookupResponse:
        """Look up barcode metadata externally."""
