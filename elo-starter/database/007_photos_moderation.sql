-- ELO v0.4.9 — posts de foto + moderação unificada (foto e vídeo).
-- O selo de confiável é ÚNICO por conta e continua nas colunas físicas
-- users.reels_trusted / users.reels_approval_count (criadas na 006):
-- elas agora contam aprovações de foto + vídeo somadas. Manter os nomes
-- evita quebrar quem já rodou a 006.
-- Idempotente: pode rodar mais de uma vez sem problema.

-- Bloqueio de postagem aplicado pelo admin na fila de moderação:
-- a conta continua assistindo/comentando, mas não posta foto nem vídeo.
ALTER TABLE users ADD COLUMN IF NOT EXISTS posting_blocked BOOLEAN NOT NULL DEFAULT FALSE;

-- Fotos guardadas no PostgreSQL (BYTEA), mesmo backend das fotos de
-- perfil e dos Reels, sem serviço novo pago. Status igual ao dos
-- Reels: pending / approved / rejected; pending_reason: initial/reports.
CREATE TABLE IF NOT EXISTS photo_posts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  caption VARCHAR(500) NOT NULL DEFAULT '',
  image_data BYTEA NOT NULL,
  mime_type VARCHAR(30) NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  pending_reason VARCHAR(12) CHECK (pending_reason IN ('initial', 'reports')),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_photo_posts_status_created ON photo_posts (status, id DESC);
CREATE INDEX IF NOT EXISTS idx_photo_posts_author ON photo_posts (author_id, id DESC);

CREATE TABLE IF NOT EXISTS photo_likes (
  photo_id BIGINT NOT NULL REFERENCES photo_posts(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (photo_id, user_id)
);

CREATE TABLE IF NOT EXISTS photo_comments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  photo_id BIGINT NOT NULL REFERENCES photo_posts(id) ON DELETE CASCADE,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_photo_comments_photo ON photo_comments (photo_id, id ASC);

CREATE TABLE IF NOT EXISTS photo_reports (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  photo_id BIGINT NOT NULL REFERENCES photo_posts(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(20) NOT NULL,
  details VARCHAR(500),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_photo_reports_photo ON photo_reports (photo_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_photo_reports_open_unique
  ON photo_reports (photo_id, reporter_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS photo_comment_reports (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comment_id BIGINT NOT NULL REFERENCES photo_comments(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(20) NOT NULL,
  details VARCHAR(500),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_photo_comment_reports_open_unique
  ON photo_comment_reports (comment_id, reporter_id) WHERE status = 'open';
