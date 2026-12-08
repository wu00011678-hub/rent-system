-- 管理員 LINE 綁定（20:00 摘要、緊急報修即時通知；規格 §11）
alter table admins add column if not exists line_user_id text unique;
alter table admins add column if not exists line_bind_code text;
alter table admins add column if not exists line_bind_expires timestamptz;
