-- ELO v0.5.0 — rede social completa: capa, stories, salvar,
-- compartilhar, silenciar, respostas em comentários, busca de posts,
-- recusa com motivo e moderação também para post de texto.
-- SÓ ADITIVA e idempotente: nenhum usuário/post existente é apagado
-- nem alterado de forma destrutiva. Posts de texto que já existem
-- entram como 'approved' (continuam no ar).

-- Foto de capa do perfil (data URL reduzida no navegador, como o avatar).
ALTER TABLE users ADD COLUMN IF NOT EXISTS cover_data TEXT;

-- Post de texto entra na mesma regra de confiança de foto/vídeo:
-- 3 primeiros posts pendentes; depois de 3 aprovados, publica direto.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS status VARCHAR(12) NOT NULL DEFAULT 'approved'
  CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE posts ADD COLUMN IF NOT EXISTS pending_reason VARCHAR(12)
  CHECK (pending_reason IN ('initial', 'reports'));
ALTER TABLE posts ADD COLUMN IF NOT EXISTS report_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS rejection_reason VARCHAR(500);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_posts_status_id ON posts (status, id DESC);

-- Motivo da recusa (o autor vê) também em foto e vídeo.
ALTER TABLE photo_posts ADD COLUMN IF NOT EXISTS rejection_reason VARCHAR(500);
ALTER TABLE reels ADD COLUMN IF NOT EXISTS rejection_reason VARCHAR(500);

-- Denúncias de post de texto no mesmo formato de foto/vídeo
-- (a tabela antiga "reports" continua para perfil/grupo/mensagem).
CREATE TABLE IF NOT EXISTS post_reports (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(20) NOT NULL,
  details VARCHAR(500),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_post_reports_post ON post_reports (post_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_post_reports_open_unique
  ON post_reports (post_id, reporter_id) WHERE status = 'open';

-- Responder comentário (threading simples, um nível de resposta
-- visual; a resposta pode responder outra resposta).
ALTER TABLE comments ADD COLUMN IF NOT EXISTS parent_id BIGINT
  REFERENCES comments(id) ON DELETE CASCADE;
ALTER TABLE photo_comments ADD COLUMN IF NOT EXISTS parent_id BIGINT
  REFERENCES photo_comments(id) ON DELETE CASCADE;

-- Comentários em Reels (com resposta).
CREATE TABLE IF NOT EXISTS reel_comments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reel_id BIGINT NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id BIGINT REFERENCES reel_comments(id) ON DELETE CASCADE,
  body VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_reel_comments_reel ON reel_comments (reel_id, id ASC);

-- Salvar post (texto/foto/vídeo) e compartilhar (repost no feed).
-- kind: 'post' | 'photo' | 'reel'; target_id é o id na tabela do kind.
-- A limpeza ao excluir o original é feita pelo backend (e as listagens
-- só mostram itens cujo original ainda existe e está aprovado).
CREATE TABLE IF NOT EXISTS saved_items (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('post', 'photo', 'reel')),
  target_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, kind, target_id)
);
CREATE TABLE IF NOT EXISTS shares (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('post', 'photo', 'reel')),
  target_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, kind, target_id)
);
CREATE INDEX IF NOT EXISTS idx_shares_created ON shares (id DESC);
CREATE INDEX IF NOT EXISTS idx_shares_target ON shares (kind, target_id);

-- Silenciar usuário: você para de ver os posts/stories dele, sem
-- bloquear (ele não é avisado e vocês continuam podendo conversar).
CREATE TABLE IF NOT EXISTS mutes (
  muter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (muter_id, muted_id),
  CHECK (muter_id <> muted_id)
);

-- Stories de foto/vídeo que somem em 24 horas. Só conta confiável ou
-- administradora publica story (story não espera fila de aprovação,
-- porque expiraria antes); quem não é confiável recebe aviso claro.
-- Denúncia tira o story do ar na hora e registra para a moderação.
CREATE TABLE IF NOT EXISTS stories (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('photo', 'video')),
  media_data BYTEA NOT NULL,
  mime_type VARCHAR(30) NOT NULL
    CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm')),
  size_bytes INTEGER NOT NULL,
  duration_seconds INTEGER,
  caption VARCHAR(280) NOT NULL DEFAULT '',
  status VARCHAR(12) NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);
CREATE INDEX IF NOT EXISTS idx_stories_author_expires ON stories (author_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories (expires_at);

CREATE TABLE IF NOT EXISTS story_views (
  story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (story_id, user_id)
);

CREATE TABLE IF NOT EXISTS story_reports (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  story_id BIGINT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  reporter_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason VARCHAR(20) NOT NULL,
  details VARCHAR(500),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_story_reports_open_unique
  ON story_reports (story_id, reporter_id) WHERE status = 'open';

-- Notificações novas: curtida em foto/vídeo, comentário em foto/vídeo,
-- resposta a comentário, compartilhamento, aprovação e recusa de post.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS photo_id BIGINT
  REFERENCES photo_posts(id) ON DELETE CASCADE;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reel_id BIGINT
  REFERENCES reels(id) ON DELETE CASCADE;

DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'notifications'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%type%'
  LOOP
    EXECUTE 'ALTER TABLE notifications DROP CONSTRAINT ' || quote_ident(c.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_type_check_v2') THEN
    ALTER TABLE notifications ADD CONSTRAINT notifications_type_check_v2 CHECK (type IN (
      'comment', 'amen', 'follow', 'message', 'prayer_answered', 'group_join',
      'like', 'comment_reply', 'share', 'post_approved', 'post_rejected'
    ));
  END IF;
END $$;
