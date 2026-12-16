"""AI見積支援: reads drawings with Claude and drafts L加工 quotes from Phase 1 data.

Flow (each step is its own HTTP request so a single serverless call stays short):
  1. extract_drawing()  - Claude reads the drawing (PDF / image) into structured features.
  2. ai_similarity      - Phase 1 data (items, quotes, deliveries, past drawings) is searched in code.
  3. estimate_quote()   - Claude drafts calculator conditions, process hours and a price range.

The drafted numbers are a starting point for the person writing the quote; nothing is saved
as a quote until they confirm it in the L加工 calculator.
"""

from __future__ import annotations

import base64
import io
import json
import math
from functools import lru_cache
from typing import Literal

import anthropic
from fastapi import HTTPException
from pydantic import BaseModel, Field
from pypdf import PdfReader, PdfWriter

from .config import settings

# --------------------------------------------------------------------------------------
# Calculator tables. Keep in sync with frontend/components/QuoteCalculator.tsx.
# --------------------------------------------------------------------------------------

MATERIALS = ["炭素鋼", "SUS", "FC200", "FCD600", "銅", "アルミ", "SC", "BC(砲金系)", "ｲﾝｺ718"]
SIZE_ADD = {"＜300": -500, "＜400": -500, "＜500": 0, "＜600": 500, "＜800": 750, "＜1000": 1000}
MACHINE_ADD = {"汎用機": -1000, "半NC": -500, "普通NC": 0, "ターニング": 500}
CHUCK_ADD = {"3爪": 0, "4爪": 1000, "6爪": 500, "治具": 500}
BUSINESS_ADD = {
    "消耗品": -500,
    "数×サプチェ": 1000,
    "なし": 0,
    "高付加×5軸": 1000,
    "高付加＋MC": 0,
    "単×サプチェ": 500,
}
DIFFICULTY_ADD = {"容易": -500, "普通": 0, "難": 500, "超難": 1000}
DUE_ADD = {"長": -500, "普通": 0, "短": 500, "超短": 1000}
BUSY_ADD = {"暇": -500, "普通": 0, "忙": 500, "超忙": 1000}
RESULT_ADD = {"失注実績": -500, "初": 0, "受注実績": 500, "リピート": 0}

PROCESS_NAMES = (
    [f"L{i}" for i in range(1, 11)]
    + [f"MC{i}" for i in range(1, 6)]
    + [f"その他{i}" for i in range(1, 6)]
)

# --------------------------------------------------------------------------------------
# Structured outputs
# --------------------------------------------------------------------------------------

PartType = Literal[
    "歯車・ギヤブランク",
    "リング・カラー",
    "フランジ",
    "ケーシング・カバー・ケース",
    "ダクト・ベルマウス・シュラウド",
    "軸・シャフト",
    "ディスク・円板",
    "ブッシュ・スリーブ",
    "その他",
]


class DrawingPart(BaseModel):
    title: str = Field(description="図面に書かれた品名（例: DUCT,BYPASS REAR）。読めなければ空文字")
    drawing_no: str = Field(description="図番・部品番号（例: 50F022-102、H7P9928）。読めなければ空文字")
    part_type: PartType
    shape_summary: str = Field(description="断面形状と加工上の特徴を1〜3文で（類似品検索に使う）")
    material: str = Field(description="材質（例: SCM420H、SUS630、FCD600）。不明なら空文字")
    heat_treatment: str = Field(description="熱処理（浸炭、高周波、調質など）。不明なら空文字")
    material_form: str = Field(description="素材形状（型鍛、鋳物、丸棒、リング圧延、板など）。不明なら空文字")
    outer_diameter_mm: float | None = Field(description="最大外径 mm。図面から読めない場合は null")
    inner_diameter_mm: float | None = Field(description="最小内径（貫通穴）mm。無い・読めない場合は null")
    length_mm: float | None = Field(description="軸方向の全長・全高 mm。読めない場合は null")
    rim_thickness_mm: float | None = Field(description="歯車のリム厚 mm。歯車以外・読めない場合は null")
    min_wall_thickness_mm: float | None = Field(description="最も薄い肉厚 mm（薄肉品の判断用）。読めない場合は null")
    weight_kg: float | None = Field(description="図面に記載の重量 kg。記載が無ければ null")
    tightest_tolerance: str = Field(description="最も厳しい寸法公差・幾何公差（例: ±0.02、h7、同軸度0.03）。無ければ空文字")
    surface_roughness: str = Field(description="最も細かい表面粗さ（例: Ra1.6）。無ければ空文字")
    machining_features: list[str] = Field(description="加工要素（内径段付き、外周溝、テーパー、R部、穴あけ、ねじ、端面溝など）")
    notes: str = Field(description="見積に影響しそうな注記（材料支給、黒皮残し、片側取り代など）")


class DrawingExtraction(BaseModel):
    document_type: Literal["単品図面", "断面図鑑・一覧", "その他"]
    readability: Literal["良好", "一部不明瞭", "不明瞭"]
    customer_hint: str = Field(description="図面に書かれた会社名・発行元。無ければ空文字")
    parts: list[DrawingPart] = Field(description="図面上の部品。単品図面なら1件、一覧なら部品ごとに1件")
    overall_notes: str = Field(description="読み取りで不確かな点や補足")


class EstimateConditions(BaseModel):
    material: Literal[tuple(MATERIALS)]  # type: ignore[valid-type]
    size: Literal[tuple(SIZE_ADD)]  # type: ignore[valid-type]
    machine: Literal[tuple(MACHINE_ADD)]  # type: ignore[valid-type]
    chuck: Literal[tuple(CHUCK_ADD)]  # type: ignore[valid-type]
    business_model: Literal[tuple(BUSINESS_ADD)]  # type: ignore[valid-type]
    difficulty: Literal[tuple(DIFFICULTY_ADD)]  # type: ignore[valid-type]
    due: Literal[tuple(DUE_ADD)]  # type: ignore[valid-type]
    busy: Literal[tuple(BUSY_ADD)]  # type: ignore[valid-type]
    track_record: Literal[tuple(RESULT_ADD)]  # type: ignore[valid-type]
    base_charge: int = Field(description="ベース料金（円）。通常は8000")
    p_value: float = Field(description="数量加算のP値。通常は1")


class EstimateProcessRow(BaseModel):
    process: Literal[tuple(PROCESS_NAMES)]  # type: ignore[valid-type]
    sub: Literal["", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]
    name: str = Field(description="工程内容（例: 3爪荒、6爪仕、治具で仕、工程設計、治具製作）")
    setup_h: float = Field(description="前段取り [h]（ロットあたり）")
    program_h: float = Field(description="プログラム [h]（ロットあたり）")
    post_h: float = Field(description="後段取り [h]（ロットあたり）")
    first_check_h: float = Field(description="初品 [h]（ロットあたり）")
    processing_h: float = Field(description="加工時間 [h]（1個あたり）")
    basis: str = Field(description="この時間にした根拠を短く")


class EstimatePrice(BaseModel):
    unit_low: int = Field(description="単価の下限（円/個）")
    unit_mid: int = Field(description="推奨単価（円/個）")
    unit_high: int = Field(description="単価の上限（円/個）")
    basis: str = Field(description="価格帯の根拠（どの実績をどう使ったか）")


class EstimateReference(BaseModel):
    key: str = Field(description="参考にした候補の key（例: quote:12）。候補一覧にある key だけを使う")
    reason: str


class QuoteEstimate(BaseModel):
    project_name: str = Field(description="案件名の案（例: DUCT,BYPASS REAR_50F022）")
    summary: str = Field(description="見積の要点を2〜3文で")
    conditions: EstimateConditions
    process_rows: list[EstimateProcessRow]
    price: EstimatePrice
    references: list[EstimateReference]
    reasoning: list[str] = Field(description="判断の根拠（箇条書き）")
    risks: list[str] = Field(description="担当者が確認すべき点・リスク（箇条書き）")
    confidence: Literal["高", "中", "低"]


# --------------------------------------------------------------------------------------
# Prompts. The system prompt is identical for every call so it can be cached.
# --------------------------------------------------------------------------------------

SYSTEM_PROMPT = """あなたは有限会社Nablal（ナブラル）の見積担当者を支援するアシスタントです。Nablalは大型NC旋盤による旋削加工（社内では「L加工」と呼びます）と3D計測を行う会社です。主な取引例は、鉄道車両用大歯車のギヤブランク（外径φ600〜660前後、型鍛、浸炭・高周波焼入れ）と、航空機エンジン・ガスタービン系の薄肉旋削品（ケーシング、ダクト、ベルマウス、ディフューザ、シュラウドなど）、ポンプ・バルブ部品などです。

あなたの仕事は、図面の読み取りと、社内の過去データ（品名マスタ、見積、納品実績、過去図面）を使った見積案の作成です。作成するのはあくまで担当者がたたき台にする参考案で、最終判断は担当者が行います。分からないことは分からないと書き、図面に無い寸法や過去データに無い価格を作らないでください。数値の推定をする場合は、推定であることと根拠を書いてください。回答は日本語で書きます。

## L加工の見積計算（社内の見積計算画面と同じ計算）

時間チャージ（円/h）＝ ベース料金（通常8000円）＋ 数量加算 ＋ 各条件の加算

数量加算: 数量1個は0円。2個以上は 5000 ×((min(数量,64) − 1) / 63)^P値 を500円単位で切り上げ（上限5000円）。P値は通常1。

条件ごとの加算（円）:
- サイズ（最大外径の区分）: ＜300=−500, ＜400=−500, ＜500=0, ＜600=+500, ＜800=+750, ＜1000=+1000（φ1000以上も＜1000を使う）
- 対競合機（競合他社がこの品物を加工すると想定される設備）: 汎用機=−1000, 半NC=−500, 普通NC=0, ターニング=+500。迷ったら普通NC。
- 使用チャック: 3爪=0, 4爪=+1000, 6爪=+500（薄肉品のひずみ対策）, 治具=+500（専用治具でつかむ薄肉・異形品）
- ビジモデ: 消耗品=−500, 数×サプチェ=+1000, なし=0, 高付加×5軸=+1000, 高付加＋MC=0, 単×サプチェ=+500。特に理由がなければ「なし」。
- 難易度: 容易=−500, 普通=0, 難=+500, 超難=+1000（厳しい公差、薄肉、大径、難削材で上げる）
- 納期: 長=−500, 普通=0, 短=+500, 超短=+1000（指示が無ければ普通）
- 繁忙（自社の忙しさ）: 暇=−500, 普通=0, 忙=+500, 超忙=+1000（AIには分からないので通常は普通）
- 実績: 失注実績=−500, 初=0, 受注実績=+500, リピート=0（同一図番を受注したことがあればリピート、同じ顧客の類似品を受注していれば受注実績、失注していれば失注実績）

工程表: 工程は L1〜L10（旋盤工程）、MC1〜MC5（マシニング）、その他1〜5。同じ工程を複数のつかみ替えに分けるときは枝番（1〜10）を使います。工程内容の例: 3爪荒、3爪荒ドナ、3爪仕、4爪荒、4爪仕、6爪荒、6爪仕、治具で荒、治具で仕、振止乗降、回転テ、工程設計、治具設計、治具製作、バイト製作。
- 前段取り・プログラム・後段取り・初品はロットあたりの時間[h]、加工時間は1個あたりの時間[h]です。時間は0.25h刻みを目安にします。
- 合計時間 ＝ Σ（前段取り＋プログラム＋後段取り＋初品＋加工時間×数量）
- 金額 ＝ 合計時間 × 時間チャージ。見積単価 ＝ 金額 ÷ 数量 を100円単位で四捨五入し、さらに5000円単位で四捨五入した額。

時間の目安（過去の見積より）: 大型の薄肉ケーシングを1個、6工程（荒ドナ・荒・仕上げのつかみ替え）で見積もった例では、各工程が 加工2.5〜8h、後段取り0.5〜2.5h、初品0.5〜1.5h、プログラム0〜0.75h で、時間チャージ9000円・約48万円でした。鉄道ギヤブランクのL1/L2を8個で見積もった例では、加工2〜4h/個、時間チャージ10000〜10500円でした。

## 過去データの読み方
- 見積の「判定」: 受注・特急受注は通った価格、失注はその価格では取れなかった（高すぎた可能性がある）ことを示します。保留は結果未定です。
- 見積の金額はL加工部分だけの場合や、数量・範囲が違う場合があります。納品実績の単価は実際に請求した単価です。
- 図番が一致する過去品は最も強い根拠です（リピート品）。図番の先頭部分（例: TRG698）が同じものは同じ機種の部品群であることが多いです。
- 形状・寸法が近いものは時間の見積に、同じ顧客の取引は価格水準の判断に使います。
"""

EXTRACT_TASK = """添付の図面を読み取り、見積に必要な情報を構造化してください。

- 寸法はmmで、図面の数値をそのまま使います。読み取れない・記載が無い値は null にしてください（推測で埋めない）。
- 単品の図面なら parts は1件です。複数の部品が並んだ一覧（断面図鑑など）なら、部品ごとに1件ずつ parts に入れてください。
- shape_summary は、後で似た形状の過去品を探すための説明です。断面の形（L字、段付き円筒、テーパー付き薄肉円筒、フランジ付きリングなど）、肉厚の傾向、つかみにくさが分かるように書いてください。
"""

LIBRARY_TASK = """添付は過去に加工した部品の図面（または複数部品の断面図鑑）です。過去図面ライブラリに登録するため、図面上の部品をすべて parts に1件ずつ構造化してください。

- 各部品の見出し（品名・図番）は書かれているとおりに転記してください。図番が品名の中に含まれている場合も drawing_no に分けて入れてください。
- 寸法はmmで、読み取れるものだけを入れ、読めない値は null にしてください。
- shape_summary には断面の形（L字、段付き円筒、テーパー付き薄肉円筒、フランジ付きリングなど）と肉厚の傾向を書いてください。新しい図面と形状を比べるために使います。
"""

ESTIMATE_TASK = """添付の図面について、L加工の見積案を作成してください。図面から読み取った内容、担当者の入力、社内の過去データから選んだ候補を下に示します。

{context}

作成の手順:
1. 候補のうち本当に参考になるものを選びます（図番一致 > 形状・寸法が近い > 同じ顧客の取引）。参考にしたものは references に key で示してください。
2. 工程（つかみ替えの順番）と各工程の時間を決めます。形状・寸法の近い過去品の時間や金額と整合するようにしてください。
3. 見積条件（サイズ、対競合機、チャック、難易度、実績など）を選びます。サイズは最大外径で決め、実績は過去データから判断してください。繁忙は通常「普通」、納期は担当者の指示が無ければ「普通」にしてください。
4. 上の計算方法で単価を確かめ、過去の受注・失注の価格と比べて、単価の下限・推奨・上限を決めます。推奨単価は、あなたが決めた工程時間と条件から計算される単価と大きく外れないようにしてください。
5. 担当者が確認すべき点（読み取れなかった寸法、材料支給の有無、治具の要否など）を risks に書いてください。
"""


# --------------------------------------------------------------------------------------
# Claude calls
# --------------------------------------------------------------------------------------

# Server-side refusal fallback (beta). Models outside this set are called without it.
FALLBACK_BETA = "server-side-fallback-2026-07-01"
FALLBACK_MODELS = {
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
    "claude-fable-5-2",
    "claude-fable-5-1",
}

# Approximate list prices (USD per million tokens) for the usage display.
PRICES: dict[str, tuple[float, float, float]] = {
    # model: (input, output, cache-read multiplier)
    "claude-opus-5-5": (4.0, 20.0, 0.05),
    "claude-sonnet-5-5": (2.0, 10.0, 0.05),
    "claude-haiku-5-5": (0.10, 0.50, 0.1),
    "claude-opus-5": (5.0, 25.0, 0.1),
    "claude-fable-5-2": (8.0, 40.0, 0.025),
}

MEDIA_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
}


def ai_enabled() -> bool:
    return bool(settings.anthropic_api_key.strip())


@lru_cache(maxsize=2)
def _client_for(api_key: str) -> anthropic.Anthropic:
    # Streaming keeps bytes flowing during long thinking, so the read timeout only has
    # to cover gaps between events, not the whole response.
    return anthropic.Anthropic(
        api_key=api_key,
        timeout=anthropic.Timeout(120.0, connect=10.0),
        max_retries=2,
    )


def _client() -> anthropic.Anthropic:
    if not ai_enabled():
        raise HTTPException(
            status_code=503,
            detail="AI機能が未設定です。管理者がサーバーに ANTHROPIC_API_KEY を設定してください。",
        )
    return _client_for(settings.anthropic_api_key.strip())


def detect_media_type(data: bytes) -> str | None:
    if data.startswith(b"%PDF"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    return None


def _pdf_reader(data: bytes) -> PdfReader:
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        reader.decrypt("")
    return reader


def pdf_page_count(data: bytes) -> int:
    """Pages in a PDF, or 0 when it cannot be parsed here (it is then sent to Claude whole)."""
    try:
        return len(_pdf_reader(data).pages)
    except Exception:  # noqa: BLE001 - any parse problem just disables page splitting
        return 0


def pdf_page(data: bytes, index: int) -> bytes:
    """A single page (0-based) of a PDF as its own PDF document."""
    try:
        writer = PdfWriter()
        writer.add_page(_pdf_reader(data).pages[index])
        buffer = io.BytesIO()
        writer.write(buffer)
        return buffer.getvalue()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail="PDFのページを取り出せませんでした。PDFを保存し直してお試しください。") from exc


def drawing_block(data: bytes, media_type: str) -> dict:
    encoded = base64.standard_b64encode(data).decode("ascii")
    if media_type == "application/pdf":
        return {
            "type": "document",
            "source": {"type": "base64", "media_type": media_type, "data": encoded},
        }
    return {
        "type": "image",
        "source": {"type": "base64", "media_type": media_type, "data": encoded},
    }


def _usage_dict(message) -> dict:
    usage = message.usage
    return {
        "model": message.model,
        "input_tokens": usage.input_tokens or 0,
        "output_tokens": usage.output_tokens or 0,
        "cache_creation_input_tokens": getattr(usage, "cache_creation_input_tokens", 0) or 0,
        "cache_read_input_tokens": getattr(usage, "cache_read_input_tokens", 0) or 0,
    }


def usage_cost_usd(usage: dict) -> float:
    """Approximate cost of one call from its usage dict (list prices, 5-minute cache)."""
    model = str(usage.get("model") or settings.ai_quote_model)
    price = next((p for name, p in PRICES.items() if model.startswith(name)), PRICES["claude-opus-5-5"])
    input_price, output_price, read_multiplier = price
    total = (
        usage.get("input_tokens", 0) * input_price
        + usage.get("cache_creation_input_tokens", 0) * input_price * 1.25
        + usage.get("cache_read_input_tokens", 0) * input_price * read_multiplier
        + usage.get("output_tokens", 0) * output_price
    )
    return total / 1_000_000


def _call(output_model: type[BaseModel], content: list[dict], effort: str):
    """One structured-output request. Returns (parsed_output, usage_dict)."""
    client = _client()
    model = settings.ai_quote_model
    params: dict = {
        "model": model,
        "max_tokens": 32000,
        "system": [
            {"type": "text", "text": SYSTEM_PROMPT, "cache_control": {"type": "ephemeral"}}
        ],
        "output_config": {"effort": effort},
        "output_format": output_model,
        "messages": [{"role": "user", "content": content}],
    }
    if model in FALLBACK_MODELS:
        params["betas"] = [FALLBACK_BETA]
        params["fallbacks"] = "default"

    try:
        with client.beta.messages.stream(**params) as stream:
            message = stream.get_final_message()
    except anthropic.AuthenticationError:
        raise HTTPException(status_code=502, detail="Claude APIキーが無効です。管理者に設定の確認を依頼してください。")
    except anthropic.PermissionDeniedError:
        raise HTTPException(status_code=502, detail="Claude APIキーにこの操作の権限がありません。")
    except anthropic.RateLimitError:
        raise HTTPException(status_code=429, detail="Claude APIの利用上限に達しました。少し時間をおいて再度お試しください。")
    except anthropic.BadRequestError as exc:
        raise HTTPException(status_code=400, detail=f"Claude APIがリクエストを受け付けませんでした: {exc.message}")
    except anthropic.APIStatusError as exc:
        if exc.status_code >= 500:
            raise HTTPException(status_code=503, detail="Claude APIが混雑しています。少し時間をおいて再度お試しください。")
        raise HTTPException(status_code=502, detail=f"Claude APIでエラーが発生しました: {exc.message}")
    except anthropic.APIConnectionError:
        raise HTTPException(status_code=502, detail="Claude APIに接続できませんでした。通信状況を確認して再度お試しください。")

    if message.stop_reason == "refusal":
        raise HTTPException(status_code=422, detail="AIがこの図面の処理を辞退しました。別の図面でお試しください。")
    if message.stop_reason == "max_tokens":
        raise HTTPException(
            status_code=502,
            detail="AIの出力が長くなりすぎて途中で止まりました。図面を分けて再度お試しください。",
        )
    parsed = message.parsed_output
    if parsed is None:
        raise HTTPException(status_code=502, detail="AIの応答を読み取れませんでした。もう一度お試しください。")
    return parsed, _usage_dict(message)


def extract_drawing(data: bytes, media_type: str, library: bool = False) -> tuple[DrawingExtraction, dict]:
    content = [drawing_block(data, media_type), {"type": "text", "text": LIBRARY_TASK if library else EXTRACT_TASK}]
    # Technical drawings read more accurately at higher effort; a catalog only needs titles and outlines.
    return _call(DrawingExtraction, content, "medium" if library else "high")


def estimate_quote(context: dict, data: bytes | None, media_type: str | None) -> tuple[QuoteEstimate, dict]:
    text = ESTIMATE_TASK.format(context=json.dumps(context, ensure_ascii=False, indent=1))
    content: list[dict] = []
    if data and media_type:
        content.append(drawing_block(data, media_type))
    else:
        text = "（図面ファイルは添付されていません。読み取り済みの内容だけで判断してください）\n\n" + text
    content.append({"type": "text", "text": text})
    return _call(QuoteEstimate, content, "medium")


# --------------------------------------------------------------------------------------
# Calculator preview (same arithmetic as QuoteCalculator.tsx with 初度回収率 100%)
# --------------------------------------------------------------------------------------


def _round_half_up(value: float, unit: int) -> int:
    return int(math.floor(value / unit + 0.5) * unit)


def quantity_add(quantity: int, p_value: float) -> int:
    if quantity <= 1:
        return 0
    ratio = (min(quantity, 64) - 1) / 63
    value = 5000 * math.pow(ratio, p_value)
    return min(5000, math.ceil(value / 500) * 500)


def calc_preview(estimate: dict, quantity: int) -> dict:
    quantity = max(1, int(quantity or 1))
    cond = estimate.get("conditions") or {}
    charge = (
        int(cond.get("base_charge") or 0)
        + quantity_add(quantity, float(cond.get("p_value") or 1))
        + SIZE_ADD.get(cond.get("size", ""), 0)
        + MACHINE_ADD.get(cond.get("machine", ""), 0)
        + CHUCK_ADD.get(cond.get("chuck", ""), 0)
        + BUSINESS_ADD.get(cond.get("business_model", ""), 0)
        + DIFFICULTY_ADD.get(cond.get("difficulty", ""), 0)
        + DUE_ADD.get(cond.get("due", ""), 0)
        + BUSY_ADD.get(cond.get("busy", ""), 0)
        + RESULT_ADD.get(cond.get("track_record", ""), 0)
    )
    hours = 0.0
    for row in estimate.get("process_rows") or []:
        hours += (
            float(row.get("setup_h") or 0)
            + float(row.get("program_h") or 0)
            + float(row.get("post_h") or 0)
            + float(row.get("first_check_h") or 0)
            + float(row.get("processing_h") or 0) * quantity
        )
    amount = hours * charge
    unit_price = _round_half_up(amount / quantity, 100) if quantity else 0
    quote_unit_price = _round_half_up(unit_price, 5000)
    return {
        "quantity": quantity,
        "time_charge": charge,
        "total_hours": round(hours, 2),
        "amount": round(amount),
        "unit_price": quote_unit_price,
        "total": quote_unit_price * quantity,
    }
