-- =========================================================
-- LEGEND D ERP — Migration 045: ترقيم قوالب الوحدات تسلسلياً (UT-0001)
-- ---------------------------------------------------------
-- القوالب التي أُنشئت من الواجهة القديمة كان كودها طابعاً زمنياً (مثل 1765432100000)،
-- وهو يظهر الآن في ملفات Excel وفي ورقة المراجع باستيراد المنتجات. هذه الهجرة تعيد ترقيمها
-- بترتيب الإنشاء إلى UT-0001, UT-0002, ... دون المساس بالقوالب ذات الأكواد المقروءة.
-- الأصناف مرتبطة بالقالب «بالاسم» (items.unit_template) فلا تتأثر.
-- Idempotent: safe to re-run (لا يُغيَّر إلا الكود الرقمي الطويل 9 خانات فأكثر).
-- =========================================================
DO $$
DECLARE
    r        RECORD;
    n        INTEGER;
    new_code VARCHAR(30);
BEGIN
    SELECT COALESCE(MAX(substring(code FROM '^UT-([0-9]+)$')::INTEGER), 0) INTO n
      FROM unit_templates WHERE code ~ '^UT-[0-9]+$';

    FOR r IN SELECT code FROM unit_templates WHERE code ~ '^[0-9]{9,}$' ORDER BY created_at, code LOOP
        n := n + 1;
        new_code := 'UT-' || lpad(n::text, 4, '0');
        INSERT INTO unit_templates (code, name, base_unit, higher_unit, factor, min_price, max_price, is_active, created_at)
            SELECT new_code, name, base_unit, higher_unit, factor, min_price, max_price, is_active, created_at
              FROM unit_templates WHERE code = r.code;
        INSERT INTO unit_template_levels (template_code, level_no, unit_name, per_parent, factor)
            SELECT new_code, level_no, unit_name, per_parent, factor
              FROM unit_template_levels WHERE template_code = r.code;
        DELETE FROM unit_templates WHERE code = r.code;      -- يحذف المستويات القديمة (ON DELETE CASCADE)
    END LOOP;
END $$;

INSERT INTO schema_migrations (version) VALUES ('045_unit_template_serial_codes')
ON CONFLICT (version) DO NOTHING;
