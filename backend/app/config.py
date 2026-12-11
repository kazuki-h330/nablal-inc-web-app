from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Phase1 管理システム"
    secret_key: str = "change-this-to-a-long-random-string"
    database_url: str = "sqlite:///./phase1.db"
    admin_email: str = ""
    admin_password: str = ""
    admin_name: str = "管理者"
    frontend_origin: str = "http://localhost:3000"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
