from typing import Any, Dict, Optional
from pydantic import BaseModel


class BarcodeLookupResponse(BaseModel):
    found: bool
    barcode: str
    format: Optional[str] = None
    provider: str
    name: Optional[str] = None
    brand: Optional[str] = None
    category: Optional[str] = None
    default_unit: Optional[str] = None
    allow_manual_entry: bool = True
    raw: Optional[Dict[str, Any]] = None
