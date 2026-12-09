# CHANGELOG

## PF-01.9.0 — قوالب وحدات متعددة المستويات (حبة ← شدة ← كرتون)
### Added
- `database/migrations/037_unit_template_levels.sql`: جدول `unit_template_levels` (اسم الوحدة + كم تحوي من السابقة + المعامل التراكمي). القوالب القديمة تُنقل تلقائياً كمستوى واحد. **طبّقها قبل نشر الكود.**
- القالب الواحد يحمل حتى 6 مستويات: مثال كرتون شد 12 = حبة ← شدة (12) ← كرتون (6 شدات = 72 حبة). المعامل التراكمي يُحسب في الخادم.
- شاشة القوالب: محرر مستويات (إضافة/حذف مستوى، المعامل الحي، ملخص «1 كرتون = 6 شدة = 72 حبة»).
- فحص جديد في `check_integrity.py`: «مستويات قوالب الوحدات».
### Changed
- أوامر الشراء والاستلام والفواتير وقوائم الأسعار والاستيراد وطلب عرض السعر: قائمة وحدات الصنف تشمل كل مستويات القالب، والكمية تُحوَّل للأساسية بمعامل المستوى المختار.
- `higher_unit` و`factor` في القالب = أكبر مستوى (توافق مع أي شاشة أو تقرير قديم)؛ والواجهات القديمة التي ترسل وحدة أعلى واحدة تعمل كمستوى واحد.
- التحقق في الخادم: اسم الوحدة غير مكرر ولا يطابق الأساسية، ونسبة كل مستوى أكبر من 1، وحد أقصى 6 مستويات.

## PF-01.8.0 — شاشة الخدمات الاحترافية + ترحيل قيود دقيق
### Added
- `database/migrations/036_services_module.sql`: `services` و`service_invoices` و`service_invoice_lines`. **طبّقها قبل نشر الكود.**
- `backend/app/service_engine.py`: محرك فواتير وقيود الخدمات (Decimal، ضريبة لكل سطر، تحقق توازن، حفظ ذرّي، إلغاء بحالة القيد).
- `backend/app/routers/service_catalog.py`: `/api/services` (كتالوج + ملخص + كود تلقائي + تفعيل/تعطيل + حذف محمي)، و`/api/service-sales-invoices` و`/api/service-purchase-invoices` (قائمة، معاينة القيد، ترحيل، عرض مع القيد، إلغاء).
- `frontend/services.js` + لوحة `panel-services`: مؤشرات، كتالوج بمرشحات وترتيب وتصدير CSV، نموذج خدمة بتلميح الأثر المحاسبي، نموذج فاتورة بحساب حي ومعاينة القيد، عرض الفاتورة وقيدها، الإلغاء، الطباعة.
- الصلاحيات: `/api/services` = المخزون (القراءة لكل مسجَّل)، فواتير البيع = المبيعات، فواتير الشراء = المشتريات.
- فحص جديد في `check_integrity.py`: «فواتير الخدمات وقيودها». `docs/SERVICES.md`.
- `tests/test_services.py` (بينها اختبار عشوائي على 250 فاتورة لتوازن القيد).
### Changed
- رصيد العميل/المورد (`calc_receivable` / `calc_payable`) يشمل فواتير الخدمات الآجلة المرحّلة؛ ولا يُحذف عميل/مورد عليه فواتير خدمات.
- تصفير النظام يحذف فواتير الخدمات (وتبقى بطاقات الخدمات).
- مصدر القيد في دفتر اليومية: «فاتورة خدمات مبيعات/مشتريات».

## PF-01.7.1 — قالب وحدات بوحدة واحدة (حبة / كرتون) بلا معامل تحويل
### Fixed
- كان إدخال وحدة في «الوحدة الأعلى» بلا معامل يُرفض دائماً. الآن: قالب بوحدة واحدة (الوحدة الأساسية فقط، أو الاسم فقط، أو الأعلى = الأساسية) يُحفظ بلا وحدة أعلى ومعامل 1.
- قالب بوحدتين يبقى يتطلب معامل تحويل أكبر من 1، برسالة تشرح الفرق.
- الخادم يفرض نفس القاعدة عند الإضافة والتعديل (مسح الوحدة الأعلى يعيد المعامل إلى 1).
- نص إرشادي في نموذج القالب، وحقول الوحدة الأعلى اختيارية.

## PF-01.7.0 — إذن إضافة تلقائي للرصيد الافتتاحي
### Added
- `database/migrations/035_opening_stock_receipts.sql`: المورد اختياري في `goods_receipts`، وحساب نظامي `34` «أرصدة افتتاحية — مخزون». **طبّقها قبل نشر الكود.**
- `backend/app/opening_stock.py`: عند إضافة صنف برصيد افتتاحي يُنشأ إذن إضافة تلقائياً (إذن استلام بلا مورد، حالته `opening`) وحركة مخزون «افتتاحي» مرتبطة به، وقيد: مدين المخزون 123 / دائن 34 (إذا كانت التكلفة أكبر من صفر).
- `GET /api/items/{code}/delete-preview`: معاينة الحذف (هل يُحذف؟ وما الذي سيُحذف معه؟ وأي مستندات تمنعه بالاسم).
- فحص جديد في `check_integrity.py`: «أذون الرصيد الافتتاحي».
### Changed
- حذف الصنف: يُسمح فقط لما رصيده الافتتاحي وحده، بعد تأكيد المستخدم، ويُحذف معه إذن الإضافة وقيده وحركته وإدراجه في قوائم الأسعار. أي صنف عليه شراء/بيع/مرتجع/عرض سعر/حركة مخزون أخرى لا يُحذف أبداً، وتذكر الرسالة المستندات التي تمنعه.
- إذن الرصيد الافتتاحي لا يُعدَّل ولا يُفوتر، ولا يظهر ضمن الأذون القابلة للفوترة.
### Notes
- فاتورة الشراء المباشرة كانت تُنشئ إذن استلام تلقائياً من قبل؛ لم يتغير ذلك.
- الأرصدة الافتتاحية الأقدم من هذه النسخة تبقى بلا إذن وبلا قيد؛ يعرضها فحص السلامة.

## PF-01.6.3 — حذف الأصناف ذات الرصيد الافتتاحي + شاشة قوالب الوحدات
### Changed
- `DELETE /api/items/{code}`: يُسمح بحذف صنف حركته الوحيدة «افتتاحي» (تُحذف الحركة وصف مخزون المستودع معه)، ويُمنع إن وُجدت أي حركة أخرى أو تغيّر الرصيد أو كان الصنف مستخدماً في مستندات.
- شاشة قوالب الوحدات: قائمة وحدات جاهزة (حبة، كرتون، علبة...) تتسع بالوحدات المستخدمة فعلاً، ورسائل واضحة عند نقص البيانات، ورسالة نجاح عند الحفظ، وتفريغ النموذج بعد الحفظ.

## PF-01.6.2 — ربط الأصناف بقوالب الوحدات ومنع تكرار المشكلة
### Added
- `scripts/link_item_templates.py`: `report` / `export` / `apply` لربط الأصناف المحفوظة بقوالبها دفعة واحدة عبر ملف CSV (تجربة افتراضياً، و`--commit` للتنفيذ في معاملة واحدة).
- فحص جديد في `scripts/check_integrity.py`: «ارتباط الأصناف بالقوالب» (قالب غير موجود، أو وحدة لا تطابق، أو صنف بلا قالب وأكثر من قالب يناسبه).
- `tests/test_item_templates.py`.
### Changed (الخادم — `backend/app/routers/inventory.py`)
- إضافة/تعديل صنف: القالب المُرسَل يجب أن يكون موجوداً وأن تطابق وحدته الأساسية وحدة الصنف.
- صنف بلا قالب: يُربط تلقائياً إن وُجد قالب واحد يناسب وحدته، ويُرفض الحفظ إن وُجد أكثر من قالب (رسالة تذكر القوالب)، ويبقى بلا قالب إن لم يوجد قالب أصلاً.
- تعديل صنف لا يمس `unit` أو `unit_template` (سعر، حالة...) لا يخضع لهذا الفحص.
- قوالب الوحدات: اسم فريد، وإعادة تسمية القالب تُحدّث الأصناف المرتبطة به تلقائياً، ومنع تغيير الوحدة الأساسية أو حذف قالب مرتبط بأصناف (409).

## PF-01.6.1 — Fix: المنتجات وقوالب الوحدات
### Fixed
- حسم تعارضات الدمج في `scripts/migrate.py` و`README.md` و`CHANGELOG.md` (كان `migrate.py` لا يعمل بسبب علامات التعارض).
- `backend/app/schema_check.py`: عند تشغيل الخادم يقارن أعمدة الموديلات بقاعدة البيانات ويكتب تحذيراً واضحاً بالجداول/الأعمدة الناقصة (مثل `items.unit_template` أو جدول `unit_templates`) مع أمر الهجرة المطلوب.
- الواجهة: عند فشل تحميل الأصناف أو قوالب الوحدات يظهر شريط تنبيه مرئي بدل قائمة فارغة صامتة.
- `tests/test_schema_check.py`.
### Notes
- السبب الأرجح لاختفاء المنتجات: الهجرات 027 و028 و034 غير مطبَّقة على القاعدة المنشورة، فيفشل `GET /api/items` بخطأ 500. الحل: `python ../scripts/migrate.py status` ثم `apply`.

## PF-01.4 — Migrations
### Added
- `scripts/migrate.py`: مُشغِّل هجرات (`check` / `status` / `apply [--dry-run]` / `baseline`) مع تتبع ببصمة checksum وقفل ضد التشغيل المتزامن وتوقف عند أول فشل.
- فحص للملفات: تسمية موحّدة، منع أرقام مكررة جديدة، ورفض الأوامر المدمّرة بلا علامة صريحة.
- اختبارات `tests/test_migrate.py` على Postgres مؤقت (تعتمد `pgserver`).
- `docs/MIGRATIONS.md` وCI جديد `backend-checks.yml` يشغّل الفحص والاختبارات.
### Notes
- الأرقام المكررة القديمة 022/023/024 لم تُعاد تسميتها (أسماؤها مسجَّلة في القاعدة).
- فجوة معروفة: لا يمكن التركيب من الصفر لغياب لقطة بنية القاعدة الأساسية (انظر MIGRATIONS.md).

## PF-01.3 — Security Hardening
### Added
- تسجيل دخول حقيقي بـ JWT: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/change-password` + شاشة `login.html` و`auth.js` (إضافة الرمز تلقائياً لكل طلب، وتحويل لصفحة الدخول عند انتهاء الجلسة، وزر تسجيل الخروج في الهيدر).
- فرض صلاحيات مركزي على كل الراوترات (`enforce_route_permission`): وحدة + إجراء من المسار ونوع الطلب. القراءة من البيانات المرجعية (أصناف، عملاء، حسابات...) تتطلب تسجيل دخول فقط؛ الكتابة تتطلب صلاحية الوحدة. أي مسار غير مصنَّف مغلق لغير المدير.
- `POST /api/system/reset-transactions` لمدير النظام فقط.
- حد محاولات الدخول الفاشلة (5 محاولات ← قفل 5 دقائق).
- إنشاء المدير الأول تلقائياً من `ADMIN_EMAIL/ADMIN_PASSWORD` + `scripts/create_admin.py`.
- اختبارات `tests/test_auth.py` (15 اختباراً).
- `.gitignore` و`backend/.env.example`.
### Changed
- أُزيلت ترويسة `X-User-Id` غير الآمنة.
- CORS: لم يعد `*`؛ يُسمح بـ localhost/127.0.0.1 للتطوير + ما يُضبط في `CORS_ORIGINS`.
- رسائل الأخطاء الداخلية لا تكشف التفاصيل إلا مع `DEBUG=1`.
### Removed
- `backend/.env` و`__pycache__` من المشروع (كانت متتبَّعة في git).
### ⚠ مطلوب منك
- غيّر كلمة مرور قاعدة البيانات في Supabase (كانت ضمن تاريخ git)، وأنشئ `.env` جديداً، واضبط `JWT_SECRET`.

## PF-01.1 — Platform Foundation

### Added
- Added `docs/`, `vision/`, `deployment/`, `scripts/`, `tests/`, and `config/` folders.
- Added `LEGENDD.manifest.json` as the platform identity file.
- Added Engineering Constitution and Architecture Blueprint.
- Added first AI Roadmap and Platform Vision documents.
- Added backend core-engine skeleton folders and starter Python interfaces.
- Added deployment templates for Netlify, Cloudflare Pages, Docker, and GitHub Actions.
- Added basic run scripts for local development.

### Notes
- Existing `frontend/`, `backend/`, and `database/` folders were preserved.
- No business screen was intentionally removed or replaced.


## RFQ-001 – إصلاح وحدات المنتجات والضرائب في طلب عرض السعر
- حقل الوحدة في منتجات RFQ أصبح قائمة من وحدات المنتج/قالب الوحدات بدل إدخال يدوي.
- اختيار المنتج المضاف يدويًا في RFQ يجلب وحداته تلقائيًا.
- ضريبة عرض المورد أصبحت قائمة من إعدادات الضرائب مع ضريبة القيمة المضافة كافتراضي.
- تحسين تناسق جدول إدخال أسعار المورد ومحاذاة الهيدر مع الأعمدة.
- تحويل حقول الأسعار والخصم والشحن ومدة التوريد إلى إدخال نص رقمي بدون أسهم جانبية.

## RFQ-002 — RFQ workflow, font, and localization polish
- Added "Send for RFQ" action to saved Purchase Request rows.
- RFQ can now be opened directly from a Purchase Request and auto-links the PR reference.
- Improved RFQ source display with linked PR summary.
- Fixed PR reference dropdown population from saved purchase requests.
- Adopted Cairo for Arabic UI and Inter for English UI with consistent form/table rendering.
- Improved RFQ supplier offer table alignment.
- Added extra localization coverage for main modules and purchase/accounting/inventory menus.

## RFQ-004 — PR Sync, Partial AI Comparison, Supplier Contracts
- Added automatic sync when RFQ adds a product not found in the linked Purchase Request.
- New RFQ lines added after PR creation are marked with a note and saved back to PR lines with revision metadata.
- Added partial AI comparison for commonly priced items across suppliers when one supplier quotation is incomplete.
- Added supplier contract section to supplier form to track quarterly/annual contracts, targets, incentives, and active/expired status.

## RFQ-005 — Smart Purchasing Decision
- Fixed RFQ supplier offer total styling so header and footer totals follow the same visual system.
- Added AI recommendation approval and Create Purchase Order action in RFQ comparison.
- Added Purchase Intelligence Panel in RFQ comparison with last purchase price, average net price, average price including tax, current best quote, and last 3 purchase prices.
- Added clickable product rows in the comparison table to inspect historical purchase price context.
- Added demo purchase order generation from the approved/recommended RFQ supplier.

## ACC-CC-001 — Cost Centers screen (complete build)
- Replaced the "جاهزة للتطوير" placeholder with a full Cost Centers (مراكز التكلفة) screen: KPI summary cards, hierarchical (parent/child) or flat table view, search and filters (type, status), and an inline add/edit form.
- Backend: extended `cost_centers` with hierarchy (`parent_code`), type (`cost`/`profit`), manager, budget, and notes (migration `017_cost_centers_extended.sql`).
- Backend: added update, activate/deactivate, and delete endpoints; delete is blocked for centers with sub-centers and auto-deactivates centers already referenced by posted journal entries instead of hard-deleting, preserving historical report integrity.
- Backend: list/detail responses now include computed `actual_amount` and `entries_count` aggregated live from posted journal entry cost allocations, so budget-vs-actual is always driven by real ledger data.
- Frontend: budget consumption bar with over/near-budget highlighting, cycle-safe parent selector, CSV export, and automatic refresh of every cost-center dropdown across the system (journal entry lines, filters) after any change.

## ACC-COA-002 — Chart of Accounts export + professional Suppliers control account
- Chart of Accounts screen: added "تصدير Excel" and "تصدير PDF" buttons at the top of the screen. Excel export is a UTF-8 CSV preserving the tree order/indentation; PDF export opens a clean, print-ready report (LEGEND D letterhead, generation date, totals) via the browser print dialog — "Save as PDF".
- Accounts gained an `is_system` flag; system/foundational accounts (Suppliers 211 and its two new sub-accounts) show a "🔒 نظامي" badge in the tree and are protected from deletion and from being moved elsewhere in the hierarchy, both in the UI and the API.
- New fixed foundational sub-accounts under the Suppliers control account (211), matching Odoo/SAP default-payable-account practice:
  - `2111` — موردون - نشاط الشركة الأساسي (default for every new supplier)
  - `2112` — موردون - أنشطة أخرى
- Suppliers now carry an `account_code` linking them to one of these (or any other sub-account of 211 created later); the supplier form has a new "حساب المورد بدليل الحسابات" field, dynamically populated from the live chart of accounts and defaulting to `2111`. The API validates that a supplier's account is always a descendant of 211.
- Migration `018_supplier_accounts.sql`: adds `accounts.is_system`, seeds the two sub-accounts, adds `suppliers.account_code`, and backfills existing suppliers to `2111`.

## ACC-JRN-003 — Journal entry tax/supplier UX fixes
- Journal entries: the same tax type can no longer be applied to more than one line within the same entry — blocked both in the UI (duplicate option disabled in the per-line tax dropdown, plus a clear alert if attempted) and on the backend (`POST`/`PUT /api/journal` now reject a duplicate `tax_type_code` across an entry's lines with a 400 error), since duplicating a tax within one entry double-counts it.
- Journal entry form: "المورد" and "رقم فاتورة المورد" are now hidden by default and only appear once a line's tax panel is opened or a tax is actually applied to a line (or when editing an entry that already has one of them set) — keeping the form clean for entries that have nothing to do with VAT/suppliers.
- Confirmed the per-line tax type dropdown is already sourced live from the registered Tax Settings list (`/api/tax-types`), not a hardcoded list.

## ACC-JRN-004 — Explicit VAT toggle button in journal entry form
- Added a clearly-labeled "🧾 ضريبة القيمة المضافة" button above the journal entry lines table; clicking it explicitly reveals/hides the "المورد" and "رقم فاتورة المورد" fields — in addition to them still auto-revealing when a tax is applied to any line, or when editing an entry that already has one of them set.
- The button highlights (active state) whenever the supplier/invoice fields are currently visible, so it's obvious how to get back to them.

## ACC-JRN-005 — Tax amount number formatting + cache-busting
- Journal entry line tax panel: the "قيمة الضريبة" (tax amount) field now uses the same text-based numeric formatting as the debit/credit fields (comma-grouped Western digits) instead of a native `<input type="number">`, which was rendering as Arabic-Indic numerals and getting visually truncated in some browser/OS locale settings.
- Added a cache-busting version query string to script.js/i18n.js/users_roles.js so browsers and any CDN/proxy in front of the app reliably pick up new frontend code after each deployment instead of serving a stale cached copy — relevant since the last couple of fixes reportedly weren't showing up immediately.

## RFQ smart analysis (v36)
- Fixed: choosing a purchase request in RFQ now loads its lines with the original quantity and unit (e.g. 20 كرتون); the live index.html had no loader.
- Fixed: unit dropdown no longer falls back to the smallest unit; it uses the product's unit template and always keeps the line's own unit.
- Fixed: "إرسال لطلب عرض سعر" now opens the RFQ screen with the PR lines.
- New: frontend/rfq_smart.js — per-line importance score (sales, stock, reorder level, trend, ABC), recommended quantity, and supplier price comparison from purchase history.

## RFQ AI summary (v37)
- New: POST /api/ai/rfq-insights (backend/app/routers/ai_insights.py), guarded by the central permission check (module: purchasing).
- The frontend sends computed figures only; the model writes an Arabic summary and cannot invent numbers. Without ANTHROPIC_API_KEY the endpoint returns enabled=false and the numeric panel keeps working.

## RFQ UI refresh (v38)
- frontend/rfq_ui.css: IBM Plex Sans Arabic for the RFQ screen (lighter weights, numerals in the text font), wider spacing, fixed offer-entry table column widths (no clipped total / shifted numbers), compare layout no longer forces page-level horizontal scroll.
- frontend/rfq_ui.js: RFQ screen split into 4 tabs (request / send & offers / compare & decision / records); existing IDs and logic untouched; opening an offer or the comparison switches tab automatically.
- rfq_smart.js: per-item analysis details collapsible (open by default only for high/critical items).

## RFQ price comparison + PO creation fix (v39)
- Fixed: "تحليل سعر المنتج" compared the offer LINE TOTAL (incl. tax, whole quantity) with the item's per-unit pre-tax average. It now compares unit price vs unit price, pre-tax vs pre-tax, converting history from the base unit to the ordered unit (e.g. حبة -> كرتون) and also reads purchase-invoice history from the system.
- Fixed: "إنشاء أمر شراء" / "اعتماد ترشيح AI" / "اختيار مورد آخر" failed silently because script.js defined empty stubs for rfqDecisionScores() (returned undefined) and taxRateById() (returned 0). Real implementations now live in the RFQ module.

## PO approval + PO-linked goods receipt with exceptions (v40)
- Migration 039_po_approval_grn_exceptions.sql (run BEFORE deploying): approved_by/approved_at on purchase_orders; exception_notes/exceptions_approved_by on goods_receipts; is_extra/ordered_qty/over_qty on goods_receipt_lines.
- RFQ -> "إنشاء أمر شراء" now saves the PO on the server (base unit, pre-tax price). Status flow: draft -> approved -> partial -> received.
- POST /api/purchase-orders/{n}/approve (needs purchasing:approve). Receiving against a draft PO is rejected.
- GRN against a PO: over-receipt and items not on the PO are exceptions: need purchasing:approve + written reason; over-receipt capped by GRN_OVER_RECEIPT_MAX_PCT (default 10%). Enforced server-side on create and on full edit; GET /api/grn/policy feeds the UI.
- Frontend po_receipt_flow.js: PO status bar (approve / convert to receipt) and a locked-fields receipt screen showing ordered / previously received / remaining, live notes, extra-item rows.
- Tests: backend/tests/test_grn_rules.py, backend/tests/test_grn_po_flow.py (real SQLite integration).

## GRN PO dropdown refresh (v41)
- Fixed: the goods-receipt "طلب الشراء المرتبط" list was only built at page load, so a PO created/approved afterwards never appeared. It now refreshes from the server when the receipt screen opens and right after approval.
- Added a hint listing POs still awaiting approval (they are intentionally not receivable).

## Purchase invoice linked to PO (v42)
- frontend/pinv_from_po.js: "استلامات بانتظار الفوترة" panel on the invoices screen (one click opens the invoice pre-filled from the receipt); PO-aware invoice form (PO banner, supplier data, ordered vs received vs PO price vs invoice price in the ordering unit, flags for over-receipt / extra item / price variance > 0.5%, receipt exceptions shown). Direct/opening receipts keep the original behaviour.
- Goods-receipt success message now links to "إنشاء فاتورة لهذا الاستلام".

## PO tax in invoice + live document statuses (v43)
- Migration 040_po_tax.sql (run BEFORE deploying): purchase_orders.tax_type_code / tax_calc_method.
- RFQ -> PO now saves the offer's tax type on the PO; the purchase invoice from a receipt pre-selects it (calc method exclusive, since PO prices/costs are pre-tax). Older POs fall back to the tax recorded in the local PO.
- frontend/doc_status.js: PR / RFQ / PO lists show the real chain status (draft, sent, replies n/m, PO created, approved, partially received, received, invoiced) and each screen gets a bar with the saved-documents count and a jump-to-list button.

## Purchase cycle locks (v44)
- DELETE /api/purchase-orders/{n}: refused (409) once any receipt exists or status is partial/received. (+ test)
- frontend/doc_locks.js: PR locked when linked to an RFQ/PO; RFQ locked when linked to a PO (no delete, no save of the form or of supplier offers, no second PO); PO locked after any receipt. Locked rows show "🔒 مقفل" + "نسخ". Copy: PR (new draft), RFQ (new draft, replies/offers cleared), PO (new draft PO saved on the server).
- RFQ saved list now always visible at the bottom of the screen (tabs are now 3). PO list also shows server POs created from another browser. A PR whose RFQ/PO no longer exists reverts to draft.

## Reverse-order deletion + action buttons (v45)  — no new migration
- POST /api/grn/{n}/cancel (needs purchasing:delete): reverses stock, weighted-average cost, warehouse stock and the receipt journal; marks the GRN cancelled (kept for audit); PO falls back to approved/partial. Refused if invoiced (cancel the invoice first), opening balance, or a later stock movement hit the item (use a purchase return).
- Cancelled GRNs are ignored by PO received totals, the invoice picker and "pending invoicing"; PO delete detaches them. Cancelled GRNs can't be edited or invoiced.
- Full reverse chain now works: cancel invoice -> cancel receipt -> delete PO -> delete RFQ -> delete PR.
- Locked documents explain the order: "الفاتورة PI-… ← الاستلام GRN-… ← أمر الشراء … ← عرض السعر … ← ثم الطلب".
- New professional action buttons in the PR / RFQ / PO lists (view, send-to-RFQ, copy, delete / lock) and a "إجراءات" column with cancel in the receipts list.
- Tests: +4 backend (68 total).

## Purchase requests + RFQs stored in the database (v46)  — run migration 041 BEFORE deploying
- database/migrations/041_purchase_documents.sql: purchase_documents (JSON per document, version, client uid) + purchase_orders.source_pr / source_rfq.
- backend/app/routers/purchase_docs.py: GET/POST/DELETE /api/purchase-docs/{pr|rfq}. Server enforces the locks: a PR linked to an RFQ/PO, or an RFQ linked to a PO, can't be deleted or edited (status-only changes allowed). Edit needs purchasing:edit, delete needs purchasing:delete. Duplicate numbers between users are renumbered by the server. Optimistic version check.
- RFQ -> PO now records source_pr / source_rfq on the PO, so the chain is visible from any browser.
- frontend/doc_sync.js: keeps the existing screens unchanged but makes the server the source of truth (pull on load / tab open, push local changes, restore + explain on rejection, one-time import of legacy browser-only documents, counters raised above the server max).
- Tests: +6 backend (74 total).

## Cancelled documents: hidden by default + guarded permanent purge (v47) — no new migration
- Cancelled invoices and cancelled receipts are hidden from their lists by default ("إظهار الملغاة (N)" toggle, count shown).
- DELETE /api/purchase-invoices/{n}/purge and DELETE /api/grn/{n}/purge: permanently remove a *cancelled* document (and its cancelled journal entry). Off unless ALLOW_PURGE_CANCELLED=true; needs purchasing:delete; refused if payments/returns/active links exist; UI asks to type «حذف نهائي». GET /api/grn/policy reports purge_enabled.
- Tests: +3 backend (77 total).

## Document trace + PO details on the server (v48) — run migration 042 BEFORE deploying
- database/migrations/042_po_details.sql: purchase_orders.details (JSON). The full PO record (supplier data, per-line tax, terms, decision, attachments metadata, notes) is now saved with the PO, so every user/browser sees the same complete PO. Size-guarded (413 above 200 KB). RFQ->PO sends it; copying a PO keeps it.
- GET /api/purchase-docs/trace/{pr|rfq|po|grn|inv}/{number}: full chain built from the database (up to the root, then down to every branch), cancelled documents flagged, ordered/received/invoiced values per PO, and the reverse-order steps blocking deletion.
- frontend/doc_trace.js: "مسار المستند" dialog (5 columns, status badges, open buttons, deletion guidance, ordered->received->invoiced reconciliation). Buttons in PR / RFQ / PO / receipt lists, the invoice rows, the PO bar and the invoice form banner.
- Tests: +4 backend (81 total).

## Home "بانتظار إجرائك" + three-way match + payments in the trace (v49) — run migration 043 BEFORE deploying
- database/migrations/043_invoice_three_way_match.sql: purchase_invoices.supplier_total / match_status / match_diff / match_notes / match_approved_by.
- Invoice posting: optional "إجمالي فاتورة المورد الورقية". Within tolerance (INVOICE_MATCH_TOLERANCE_PCT, default 0.5%, min 0.05) -> matched. Otherwise the invoice needs purchasing:approve AND a written reason (403/400), and the variance is stored and logged. Not entered -> "unchecked" (shown on the home panel).
- GET /api/purchase-docs/pending/summary: PO draft / approved-not-received (late) / partial, receipts to invoice, overdue + due-soon invoices, unmatched invoices, RFQs without PO, PRs without RFQ.
- frontend/doc_pending.js: the home page (لوحة التحكم) now shows these as cards; each item opens its document, has a trace button, and draft POs can be approved in place.
- Trace: new "دفعة" column (supplier payments allocated to the chain's invoices), paid / outstanding / due date / match status per invoice, paid value per PO, payments block invoice deletion in the reverse-order hint; GET trace/pay/{n} supported.
- Tests: +4 backend (85 total).

## Text fix (v50) — no code/DB change
- Receipt screen hint wrongly said the accounting entry is posted at invoicing. It is posted at receipt (Dr Inventory / Cr GRNI 217); the invoice only clears GRNI against Accounts Payable (and books input VAT).

## Excel import: one consolidated opening-balance entry per file (v51) — no migration
- POST /api/items/import-batch: creates the valid items in one transaction; bad rows (duplicate code, unknown category/brand/supplier/template) are reported per row and skipped. All opening balances of the file are posted in ONE journal entry (Dr inventory 123 / Cr opening balances 34, total of the sheet) instead of one entry per item. One opening receipt is created per warehouse/location (the warehouse lives on the receipt header); all of them point to the same entry. If the accounts are missing, nothing is saved.
- Deleting an imported item removes only its line from the shared receipt and reduces the shared entry; the last item removes the receipt and the entry.
- items_import_ext.js: "استيراد" now makes one request and reports the consolidated entry total.
- Creating a single item manually is unchanged (its own opening receipt + entry).
- Tests: +5 backend (90 total).

## Opening-balance deletion fixes (v52) — no migration
- Bug: the per-row delete button (deleteItemSafe) refused any product with a stock movement — and the opening balance itself is a movement — so imported products with opening balances could not be deleted from the row. The server already decides precisely (delete preview); the client pre-check is removed.
- New: GET /api/items/opening-receipts/{grn}/delete-preview and DELETE /api/items/opening-receipts/{grn}?confirm=true: deletes an opening receipt WITH all its items (undo an import), their stock moves / warehouse stock, and their amount from the consolidated opening entry (entry removed when it reaches zero). All-or-nothing: if any item has other movements/documents nothing is deleted and the blockers are listed.
- Receipts list: opening receipts now show a "حذف الإذن وأصنافه" button.
- Tests: +2 backend (92 total).

## Orphan opening receipts (v53) — no migration
- Bug: "حذف الإذن وأصنافه" on an opening receipt that had no items left (left behind after products were deleted by older code) deleted nothing. It now deletes the empty receipt itself and removes its amount from the opening journal entry.
- GET /api/items/opening-orphans (report) and POST /api/items/opening-orphans/cleanup: lists/deletes opening receipts without items (with their entry impact). Opening entries without any receipt are only reported (review manually).
- Receipts screen: "🧹 فحص بقايا الأرصدة الافتتاحية" button.
- Tests: +2 backend (94 total).

## Open any screen in a new tab (v54) — no migration
- Cause: the sidebar/top-menu items were buttons switching panels with JavaScript; the URL never changed, so there was nothing to open in a new tab.
- frontend/deep_links.js: menu items become real links (index.html#/<screen>) with the same classes; Ctrl/Cmd+click, middle click and right-click "open in new tab" work; the URL and page title follow the current screen; back/forward work; opening a #/<screen> URL opens that screen directly. The login redirect keeps the screen (auth.js + login.html accept a "#/screen" suffix). Session is shared across tabs (token in localStorage).
