from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Phase1 管理システム"
    secret_key: str = "change-this-to-a-long-random-string"
    database_url: str = "sqlite:///./phase1.db"
    admin_email: str = ""
    admin_password: str = ""
    admin_name: str = "管理者"
    frontend_origin: str = "http://localhost:3000"

    # AI見積支援 (Claude API). The feature stays disabled until ANTHROPIC_API_KEY is set.
    anthropic_api_key: str = ""
    ai_quote_model: str = "claude-opus-5-5"
    # Vercel rejects request bodies over 4.5 MB, so keep uploads below that by default.
    ai_quote_max_upload_mb: float = 4.0

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
