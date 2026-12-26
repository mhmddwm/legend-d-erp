import os
import logging
import traceback
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse


from app.core.security import enforce_route_permission
from app.routers import (
    auth,
    accounting,
    inventory,
    purchasing,
    sales,
    localization,
    users,
    roles,
    activity_log,
    role_limits,
    permissions_catalog,
    warehouse,
    warehouse_locations,
    branches,
    reports,
    system,
    service_catalog,
    account_settings,
    ai_insights,
    sales_smart,
    purchase_docs,
    stocktakes,
    import_center,
)


# ============================================================
# Logging
# ============================================================

logger = logging.getLogger("uvicorn.error")


# ============================================================
# Application
# ============================================================

app = FastAPI(
    title="LEGEND D ERP System"
)


# ============================================================
# CORS
# ============================================================

# الواجهة تُخدَّم عادةً من نفس الخادم. يُسمح دائماً بـ localhost/127.0.0.1 لأغراض
# التطوير المحلي (script.js يخاطب 127.0.0.1:8080 حين تُفتح الصفحة من localhost).
# لأصول إضافية: CORS_ORIGINS=https://erp.example.com  (لا يُسمح بـ "*").
_cors_origins = [
    o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",")
    if o.strip() and o.strip() != "*"
]
from app.activity import activity_middleware
app.middleware("http")(activity_middleware)
app.add_middleware(GZipMiddleware, minimum_size=1024)   # ضغط الردود (JSON/JS/CSS) — يقلّل حجم النقل 70-85%

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=False,   # المصادقة بترويسة Bearer لا بالكوكيز
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# Global Exception Handler
# ============================================================

@app.exception_handler(Exception)
async def global_exception_handler(
    request: Request,
    exc: Exception
):

    logger.error(
        "\n========== SERVER ERROR ==========\n"
        "PATH: %s\n"
        "ERROR: %s\n"
        "%s"
        "\n==================================",
        request.url.path,
        exc,
        traceback.format_exc(),
    )

    if os.getenv("DEBUG", "").lower() in ("1", "true", "yes"):
        content = {
            "detail": str(exc),
            "type": type(exc).__name__,
            "path": request.url.path,
        }
    else:
        content = {"detail": "حدث خطأ داخلي في الخادم"}
    return JSONResponse(status_code=500, content=content)


# ============================================================
# Routers
# ============================================================

# كل الراوترات (عدا الدخول والترجمة) تمر عبر المصادقة + فحص الصلاحية المركزي
PROTECTED = [Depends(enforce_route_permission)]

# Auth (عام: تسجيل الدخول)
app.include_router(
    auth.router
)

# Localization
app.include_router(
    localization.router
)


# Accounting
app.include_router(
    sales_smart.router,
    dependencies=PROTECTED,
)

app.include_router(
    accounting.router,
    dependencies=PROTECTED,
)

app.include_router(
    accounting.journal_router,
    dependencies=PROTECTED,
)

app.include_router(
    accounting.cost_center_router,
    dependencies=PROTECTED,
)

app.include_router(
    accounting.tax_type_router,
    dependencies=PROTECTED,
)

app.include_router(
    account_settings.router,
    dependencies=PROTECTED,
)


# Branches
app.include_router(
    branches.router,
    dependencies=PROTECTED,
)

# Financial Reports
app.include_router(
    reports.router,
    dependencies=PROTECTED,
)

# System utilities
app.include_router(
    system.router,
    dependencies=PROTECTED,
)


# Stocktake (الجرد)
app.include_router(stocktakes.router, dependencies=PROTECTED)
from app.routers import app_settings as _app_settings  # noqa: E402
app.include_router(_app_settings.router, dependencies=PROTECTED)
from app.routers import purchase_edits as _purchase_edits  # noqa: E402
app.include_router(_purchase_edits.router, dependencies=PROTECTED)
from app.routers import doc_links as _doc_links  # noqa: E402
app.include_router(_doc_links.router, dependencies=PROTECTED)
from app.routers import health as _health  # noqa: E402
app.include_router(_health.router, dependencies=PROTECTED)
from app.routers import pos as _pos  # noqa: E402
app.include_router(_pos.router, dependencies=PROTECTED)
from app.routers import receipts as _receipts  # noqa: E402
app.include_router(_receipts.pm_router, dependencies=PROTECTED)
app.include_router(_receipts.router, dependencies=PROTECTED)

# Inventory
app.include_router(
    inventory.router,
    dependencies=PROTECTED,
)

app.include_router(
    inventory.stock_router,
    dependencies=PROTECTED,
)

app.include_router(
    inventory.supplier_router,
    dependencies=PROTECTED,
)

app.include_router(
    inventory.category_router,
    dependencies=PROTECTED,
)

app.include_router(
    inventory.brand_router,
    dependencies=PROTECTED,
)

app.include_router(
    inventory.unit_template_router,
    dependencies=PROTECTED,
)

app.include_router(
    inventory.price_list_router,
    dependencies=PROTECTED,
)


# Purchasing
app.include_router(
    purchasing.po_router,
    dependencies=PROTECTED,
)

app.include_router(
    purchasing.grn_router,
    dependencies=PROTECTED,
)

app.include_router(
    purchasing.pinv_router,
    dependencies=PROTECTED,
)

app.include_router(
    purchasing.prt_router,
    dependencies=PROTECTED,
)

app.include_router(
    purchasing.spay_router,
    dependencies=PROTECTED,
)


# Sales
app.include_router(
    sales.customer_router,
    dependencies=PROTECTED,
)

app.include_router(
    import_center.router,
    dependencies=PROTECTED,
)

app.include_router(
    sales.si_router,
    dependencies=PROTECTED,
)

app.include_router(
    sales.so_router,
    dependencies=PROTECTED,
)

app.include_router(
    sales.dn_router,
    dependencies=PROTECTED,
)

app.include_router(
    sales.sq_router,
    dependencies=PROTECTED,
)

app.include_router(
    sales.sr_router,
    dependencies=PROTECTED,
)


# Users / Roles / Permissions
app.include_router(
    users.router,
    dependencies=PROTECTED,
)

app.include_router(
    roles.router,
    dependencies=PROTECTED,
)

app.include_router(activity_log.router, dependencies=PROTECTED)
app.include_router(role_limits.router, dependencies=PROTECTED)

app.include_router(
    permissions_catalog.router,
    dependencies=PROTECTED,
)


# Services (بطاقات الخدمات + فواتير خدمات المبيعات/المشتريات)
app.include_router(service_catalog.router, dependencies=PROTECTED)
app.include_router(service_catalog.sales_router, dependencies=PROTECTED)
app.include_router(service_catalog.purchase_router, dependencies=PROTECTED)


# Warehouse
app.include_router(
    warehouse.router,
    dependencies=PROTECTED,
)

app.include_router(
    warehouse.stock_router,
    dependencies=PROTECTED,
)

app.include_router(
    warehouse_locations.router,
    dependencies=PROTECTED,
)


# ============================================================
# إنشاء مدير النظام الأول (إن لم يوجد أي مستخدم)
# ============================================================

@app.on_event("startup")
def bootstrap_admin():
    from app.bootstrap import ensure_initial_admin
    ensure_initial_admin()


@app.on_event("startup")
def check_schema_on_startup():
    # فحص قراءة فقط: يحذّر إن كانت الهجرات غير مطبَّقة (انظر app/schema_check.py)
    from app.schema_check import run_startup_check
    run_startup_check()


# ============================================================
# Health Check
# ============================================================

@app.get("/api")
def api_home():

    return {
        "message": "ERP API is running",
        "system": "LEGEND D ERP"
    }


# ============================================================
# Frontend
# ============================================================

BASE_DIR = Path(__file__).resolve().parents[2]

FRONTEND_DIR = BASE_DIR / "frontend"


# AI insights (RFQ)
app.include_router(
    ai_insights.router,
    dependencies=PROTECTED,
)

app.include_router(
    purchase_docs.router,
    dependencies=PROTECTED,
)

if FRONTEND_DIR.exists():

    import hashlib
    import re as _re

    _asset_hash: dict = {}

    def _file_hash(rel: str) -> str:
        """بصمة محتوى الملف (تُخزَّن حسب وقت التعديل) — تتغير تلقائياً عند أي تعديل فيتحدّث المتصفح فوراً."""
        p = FRONTEND_DIR / rel
        try:
            mt = p.stat().st_mtime_ns
        except OSError:
            return "0"
        hit = _asset_hash.get(rel)
        if hit and hit[0] == mt:
            return hit[1]
        h = hashlib.md5(p.read_bytes()).hexdigest()[:10]
        _asset_hash[rel] = (mt, h)
        return h

    _ASSET_RE = _re.compile(r'(<script\s+src="|<link[^>]*href=")([^"/:?#][^"?#]*\.(?:js|css))(\?v=[^"]*)?(")')

    def _index_html() -> str:
        html = (FRONTEND_DIR / "index.html").read_text(encoding="utf-8")
        return _ASSET_RE.sub(lambda m: f'{m.group(1)}{m.group(2)}?v={_file_hash(m.group(2))}{m.group(4)}', html)

    @app.get("/", include_in_schema=False)
    @app.get("/index.html", include_in_schema=False)
    def _serve_index():
        # الصفحة نفسها لا تُخزَّن (لتلتقط أرقام الإصدارات الجديدة)، وملفاتها المُبصَّمة تُخزَّن طويلاً
        return HTMLResponse(_index_html(), headers={"Cache-Control": "no-cache"})

    class _Static(StaticFiles):
        async def get_response(self, path, scope):
            resp = await super().get_response(path, scope)
            if resp.status_code == 200:
                if b"v=" in (scope.get("query_string") or b"") and path.endswith((".js", ".css")):
                    resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
                else:
                    resp.headers["Cache-Control"] = "no-cache"      # يُعاد التحقق (ETag) فيرجع 304 بلا تنزيل
            return resp

    app.mount(
        "/",
        _Static(
            directory=str(FRONTEND_DIR),
            html=True
        ),
        name="frontend",
    )


# ============================================================
# Local Run
# ============================================================


if __name__ == "__main__":

    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=int(
            os.environ.get(
                "PORT",
                8000
            )
        ),
        reload=True,
    )
