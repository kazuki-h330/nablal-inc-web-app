from datetime import date, timedelta

from .auth import hash_password
from .config import settings
from .database import SessionLocal
from .models import Customer, Item, Order, OrderLine, Quote, QuoteLine, User


SEED_USERS = [
    {
        "email": "murao1995@gmail.com",
        "name": "村尾 祐介",
        "password": "GV2WYTTHG42",
        "role": "admin",
        "position": "有限会社Nablal 代表取締役",
    },
]


def seed() -> None:
    db = SessionLocal()
    try:
        if not db.query(User).first() and settings.admin_email and settings.admin_password:
            db.add(
                User(
                    email=settings.admin_email.strip().lower(),
                    name=settings.admin_name,
                    password_hash=hash_password(settings.admin_password),
                    role="admin",
                )
            )
            db.flush()

        for su in SEED_USERS:
            existing = db.query(User).filter(User.email == su["email"]).first()
            if not existing:
                db.add(
                    User(
                        email=su["email"],
                        name=su["name"],
                        password_hash=hash_password(su["password"]),
                        role=su["role"],
                        position=su.get("position"),
                    )
                )
            elif su.get("position") and not existing.position:
                existing.position = su["position"]

        customers: list[Customer] = db.query(Customer).order_by(Customer.id).all()
        if not customers:
            customers = [
                Customer(
                    code="C001",
                    name="株式会社サンプル商事",
                    contact_name="山田 太郎",
                    email="yamada@example.com",
                    phone="03-1234-5678",
                    address="東京都千代田区丸の内1-1-1",
                ),
                Customer(
                    code="C002",
                    name="テスト工業株式会社",
                    contact_name="佐藤 花子",
                    email="sato@example.com",
                    phone="06-2345-6789",
                    address="大阪府大阪市北区梅田2-2-2",
                ),
                Customer(
                    code="C003",
                    name="山田商事株式会社",
                    contact_name="鈴木 一郎",
                    email="suzuki@example.com",
                    phone="052-3456-7890",
                    address="愛知県名古屋市中区栄3-3-3",
                ),
                Customer(
                    code="C004",
                    name="株式会社ミライ製作所",
                    contact_name="高橋 次郎",
                    email="takahashi@example.com",
                    phone="092-4567-8901",
                    address="福岡県福岡市博多区博多駅前4-4-4",
                ),
                Customer(
                    code="C005",
                    name="日本サンプル株式会社",
                    contact_name="伊藤 三郎",
                    email="ito@example.com",
                    phone="011-5678-9012",
                    address="北海道札幌市中央区大通西5-5-5",
                ),
            ]
            db.add_all(customers)
            db.flush()

        items: list[Item] = db.query(Item).order_by(Item.id).all()
        if not items:
            items = [
                Item(code="P001", name="精密部品A", unit="個", category="切削部品", unit_price=1200),
                Item(code="P002", name="精密部品B", unit="個", category="切削部品", unit_price=1800),
                Item(code="P003", name="加工品C", unit="個", category="加工品", unit_price=2500),
                Item(code="P004", name="測定治具D", unit="台", category="治具", unit_price=45000),
                Item(code="P005", name="組立ユニットE", unit="台", category="組立", unit_price=78000),
                Item(code="P006", name="標準ボルトF", unit="本", category="部品", unit_price=120),
                Item(code="P007", name="特殊ナットG", unit="個", category="部品", unit_price=350),
                Item(code="P008", name="検査サービスH", unit="式", category="サービス", unit_price=15000),
            ]
            db.add_all(items)
            db.flush()

        if not db.query(Order).first() and len(customers) >= 4 and len(items) >= 8:
            today = date.today()
            orders = [
                Order(
                    order_no=f"ORD-{today.year}-0001",
                    customer_id=customers[0].id,
                    order_date=today - timedelta(days=10),
                    due_date=today + timedelta(days=20),
                    status="open",
                    notes="初回サンプル受注",
                    total_amount=100 * 1200 + 50 * 1800,
                    lines=[
                        OrderLine(item_id=items[0].id, quantity=100, unit_price=1200),
                        OrderLine(item_id=items[1].id, quantity=50, unit_price=1800),
                    ],
                ),
                Order(
                    order_no=f"ORD-{today.year}-0002",
                    customer_id=customers[1].id,
                    order_date=today - timedelta(days=5),
                    due_date=today + timedelta(days=15),
                    status="in_progress",
                    notes="加工品と治具の受注",
                    total_amount=20 * 2500 + 1 * 45000,
                    lines=[
                        OrderLine(item_id=items[2].id, quantity=20, unit_price=2500),
                        OrderLine(item_id=items[3].id, quantity=1, unit_price=45000),
                    ],
                ),
                Order(
                    order_no=f"ORD-{today.year}-0003",
                    customer_id=customers[2].id,
                    order_date=today - timedelta(days=2),
                    due_date=today + timedelta(days=30),
                    status="open",
                    notes="組立ユニット2台",
                    total_amount=2 * 78000,
                    lines=[OrderLine(item_id=items[4].id, quantity=2, unit_price=78000)],
                ),
                Order(
                    order_no=f"ORD-{today.year}-0004",
                    customer_id=customers[3].id,
                    order_date=today - timedelta(days=20),
                    due_date=today - timedelta(days=1),
                    status="completed",
                    notes="完了済みの受注",
                    total_amount=500 * 120 + 200 * 350,
                    lines=[
                        OrderLine(item_id=items[5].id, quantity=500, unit_price=120, delivered_quantity=500),
                        OrderLine(item_id=items[6].id, quantity=200, unit_price=350, delivered_quantity=200),
                    ],
                ),
            ]
            db.add_all(orders)

        if not db.query(Quote).first() and len(customers) >= 3 and len(items) >= 3:
            today = date.today()
            quotes = [
                Quote(
                    quote_no=f"Q-{today.year}-0001",
                    customer_id=customers[0].id,
                    quote_date=today - timedelta(days=3),
                    status="draft",
                    notes="精密部品の見積",
                    total_amount=80 * 1200 + 40 * 1800,
                    lines=[
                        QuoteLine(item_id=items[0].id, quantity=80, unit_price=1200),
                        QuoteLine(item_id=items[1].id, quantity=40, unit_price=1800),
                    ],
                ),
                Quote(
                    quote_no=f"Q-{today.year}-0002",
                    customer_id=customers[4].id,
                    quote_date=today - timedelta(days=1),
                    status="sent",
                    notes="検査サービスの見積",
                    total_amount=1 * 15000,
                    lines=[QuoteLine(item_id=items[7].id, quantity=1, unit_price=15000)],
                ),
                Quote(
                    quote_no=f"Q-{today.year}-0003",
                    customer_id=customers[1].id,
                    quote_date=today,
                    status="accepted",
                    notes="加工品の追加見積",
                    total_amount=10 * 2500,
                    lines=[QuoteLine(item_id=items[2].id, quantity=10, unit_price=2500)],
                ),
            ]
            db.add_all(quotes)

        db.commit()
    finally:
        db.close()
