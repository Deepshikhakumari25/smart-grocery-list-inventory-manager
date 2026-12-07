from app.services.ocr.parser import ReceiptTextParser


def test_parse_indian_grocery_receipt():
    raw = """
    FreshMart Superstore
    Date: 2026-12-01
    2 x Whole Milk 1L Rs 136.00
    Basmati Rice 2 kg 240.00
    Roma Tomatoes 500 g 35.00
    Subtotal: 411.00
    GST: 20.55
    Total: ₹431.55
    Thank you for shopping!
    """
    parser = ReceiptTextParser()
    result = parser.parse(raw, provider="test-parser")

    assert result.status == "PROCESSED"
    assert result.store_name == "FreshMart Superstore"
    assert result.receipt_date == "2026-12-01"
    assert result.currency == "INR"
    assert result.subtotal_amount == 411.0
    assert result.tax_amount == 20.55
    assert result.total_amount == 431.55
    assert result.requires_user_confirmation is True
    assert len(result.lines) == 3

    assert result.lines[1].product_name == "Basmati Rice"
    assert result.lines[1].quantity == 2.0
    assert result.lines[1].unit == "KILOGRAM"
    assert result.lines[1].total_price == 240.0

    assert result.lines[2].product_name == "Roma Tomatoes"
    assert result.lines[2].quantity == 500.0
    assert result.lines[2].unit == "GRAM"
