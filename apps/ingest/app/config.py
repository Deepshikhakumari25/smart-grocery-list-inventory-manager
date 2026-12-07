from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        extra="ignore",
    )

    ingest_port: int = 8100
    ocr_provider: str = "lightweight"
    barcode_provider: str = "openfoodfacts"
    openfoodfacts_base_url: str = "https://world.openfoodfacts.org"
    openfoodfacts_timeout_ms: int = 5000
    max_receipt_file_bytes: int = 10 * 1024 * 1024


settings = Settings()
