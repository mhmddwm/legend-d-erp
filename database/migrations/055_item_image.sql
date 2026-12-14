-- صورة المنتج (مصغَّرة من المتصفح، تُحفظ كـ data URL داخل القاعدة لتبقى بعد إعادة نشر Render)
ALTER TABLE items ADD COLUMN IF NOT EXISTS image_data TEXT;

INSERT INTO schema_migrations (version) VALUES ('055_item_image')
ON CONFLICT DO NOTHING;
