from datetime import date
from io import BytesIO
from pathlib import Path
import tempfile

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..auth import get_current_user, require_admin
from ..database import get_db
from ..import_service import ImportErrorJP, build_backup, run_import
from ..models import User
from ..operation_log import log_operation

router = APIRouter(
    prefix="/imports",
    tags=["imports"],
    dependencies=[Depends(get_current_user)],
)

ALLOWED_SUFFIXES = {".xlsx", ".xlsm"}
MAX_FILE_BYTES = 25 * 1024 * 1024


async def save_upload(upload: UploadFile | None, folder: Path, label: str) -> Path | None:
    if upload is None or not upload.filename:
        return None
    name = Path(upload.filename).name
    suffix = Path(name).suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(
            status_code=400,
            detail=f"{label}はExcelファイル（.xlsx / .xlsm）を選んでください。",
        )
    data = await upload.read()
    if not data:
        raise HTTPException(status_code=400, detail=f"{label}が空です。")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"{label}のファイルサイズが大きすぎます（25MBまで）。",
        )
    path = folder / name
    path.write_bytes(data)
    return path


@router.post("/run")
async def upload_and_import(
    request: Request,
    customer_file: UploadFile | None = File(default=None),
    item_file: UploadFile | None = File(default=None),
    order_file: UploadFile | None = File(default=None),
    quote_l_file: UploadFile | None = File(default=None),
    quote_3d_file: UploadFile | None = File(default=None),
    sales_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> dict:
    with tempfile.TemporaryDirectory(prefix="phase1_upload_") as temp:
        folder = Path(temp)
        paths = {
            "customer": await save_upload(customer_file, folder, "顧客マスタ"),
            "item": await save_upload(item_file, folder, "品名マスタ"),
            "order": await save_upload(order_file, folder, "受注台帳"),
            "quote_l": await save_upload(quote_l_file, folder, "L加工見積根拠"),
            "quote_3d": await save_upload(quote_3d_file, folder, "3D見積根拠"),
            "sales": await save_upload(sales_file, folder, "★DATABASE"),
        }
        try:
            summary = run_import(
                db,
                customer_file=paths["customer"],
                item_file=paths["item"],
                order_file=paths["order"],
                quote_l_file=paths["quote_l"],
                quote_3d_file=paths["quote_3d"],
                sales_file=paths["sales"],
            )
        except ImportErrorJP as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:  # noqa: BLE001 - keep internals out of the UI
            db.rollback()
            raise HTTPException(
                status_code=500,
                detail="取り込み中にエラーが発生しました。ファイルの内容を確認してください。",
            ) from exc

    file_names = [path.name for path in paths.values() if path]
    log_operation(
        db,
        user=user,
        action="data_import",
        detail=", ".join(file_names),
        request=request,
    )
    db.commit()

    return {
        "summary": summary,
        "files": file_names,
    }


@router.get("/backup")
def download_backup(
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> StreamingResponse:
    stream: BytesIO = build_backup(db)
    filename = f"phase1_backup_{date.today():%Y%m%d}.xlsx"
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
