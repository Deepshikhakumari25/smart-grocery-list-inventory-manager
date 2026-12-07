from fastapi import FastAPI

from app.routers import barcode, health, receipts

app = FastAPI(
    title="Smart Grocery Ingest Service",
    description="Modular Receipt OCR & Barcode Lookup microservice",
    version="1.0.0",
)

app.include_router(health.router)
app.include_router(receipts.router)
app.include_router(barcode.router)
