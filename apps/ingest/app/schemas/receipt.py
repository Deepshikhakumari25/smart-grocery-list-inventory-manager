from typing import List, Optional
from pydantic import BaseModel, Field


class ReceiptLineSchema(BaseModel):
    line_number: int
    raw_text: Optional[str] = None
    product_name: str
    quantity: float = Field(default=1.0, gt=0)
    unit: str = "PIECE"
    unit_price: Optional[float] = Field(default=None, ge=0)
    total_price: Optional[float] = Field(default=None, ge=0)


class ReceiptExtractResponse(BaseModel):
    provider: str
    status: str  # PROCESSED | MANUAL_REVIEW | FAILED
    store_name: Optional[str] = None
    receipt_date: Optional[str] = None
    currency: Optional[str] = None
    subtotal_amount: Optional[float] = None
    tax_amount: Optional[float] = None
    total_amount: Optional[float] = None
    raw_text: Optional[str] = None
    lines: List[ReceiptLineSchema] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    requires_user_confirmation: bool = True


class ParseTextReceiptRequest(BaseModel):
    text: str = Field(min_length=1, max_length=50000)
