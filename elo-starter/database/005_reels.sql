-- ELO v0.4.9 — Reels, contas comerciais/verificadas.
-- Idempotente: pode rodar mais de uma vez sem problema.

-- Só conta comercial ou verificada pode postar Reels (o admin marca
-- essas opções na moderação). Usuário comum só assiste.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_commercial BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- Vídeos dos Reels guardados no próprio PostgreSQL (mesmo backend das
-- fotos de perfil, sem serviço novo pago). ATENÇÃO: vídeo ocupa muito
-- mais espaço que foto — no plano gratuito do banco isso é solução
-- inicial; quando a comunidade crescer, migrar para armazenamento de
-- objetos. Status: pending (aguardando aprovação), approved (no ar),
-- rejected (recusado). Denúncia devolve para pending.
CREATE TABLE IF NOT EXISTS reels (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(20) NOT NULL CHECK (category IN ('divulgacao', 'comercial', 'cristao')),
  caption VARCHAR(280) NOT NULL DEFAULT '',
  video_data BYTEA NOT NULL,
  mime_type VARCHAR(30) NOT NULL CHECK (mime_type IN ('video/mp4', 'video/webm')),
  size_bytes INTEGER NOT NULL,
  duration_seconds INTEGER,
  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_reels_status_created ON reels (status, id DESC);
CREATE INDEX IF NOT EXISTS idx_reels_author ON reels (author_id, id DESC);

CREATE TABLE IF NOT EXISTS reel_likes (
  reel_id BIGINT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (reel_id, user_id)
);

CREATE TABLE IF NOT EXISTS reel_reports (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reel_id BIGINT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(20) NOT NULL,
  details VARCHAR(500),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reel_reports_reel ON reel_reports (reel_id, status);
