-- ELO — etapa 3: Bíblia/categorias, notificações, mensagens diretas,
-- confirmação de e-mail, bloqueio de usuários e suspensão por moderação.
-- Pode ser executado mais de uma vez com segurança. Rode DEPOIS de
-- database/schema.sql e database/002_community.sql.

-- ---------- Publicações: categoria, referência bíblica e pedido respondido ----------
ALTER TABLE posts ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'reflexao';
ALTER TABLE posts ADD COLUMN IF NOT EXISTS bible_reference VARCHAR(80);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS prayer_answered BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'posts_category_check') THEN
    ALTER TABLE posts ADD CONSTRAINT posts_category_check
      CHECK (category IN ('reflexao', 'pergunta', 'testemunho', 'oracao', 'ajuda'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_posts_category_id ON posts (category, id DESC);

-- ---------- Conta: confirmação de e-mail e suspensão ----------
-- Contas que já existiam antes desta etapa são consideradas confirmadas
-- (não queremos trancar quem já usa o ELO). Contas novas precisam confirmar.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'email_verified_at'
  ) THEN
    ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;
    UPDATE users SET email_verified_at = created_at;
  END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS suspension_reason VARCHAR(500);

-- Confirmação de e-mail (guardamos só o hash do código, nunca o código).
CREATE TABLE IF NOT EXISTS email_verifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_verifications_user ON email_verifications (user_id);

-- ---------- Bloqueio de usuários ----------
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks (blocked_id);

-- ---------- Mensagens diretas ----------
CREATE TABLE IF NOT EXISTS messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body VARCHAR(2000) NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  read_at TIMESTAMPTZ,
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (sender_id <> recipient_id)
);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS hidden BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages (sender_id, recipient_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_recipient_unread
  ON messages (recipient_id, id DESC) WHERE read_at IS NULL;

-- ---------- Notificações ----------
CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL
    CHECK (type IN ('comment', 'amen', 'follow', 'message', 'prayer_answered', 'group_join')),
  post_id BIGINT REFERENCES posts(id) ON DELETE CASCADE,
  message_id BIGINT REFERENCES messages(id) ON DELETE CASCADE,
  group_id BIGINT REFERENCES groups(id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (actor_id IS NULL OR actor_id <> user_id)
);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS group_id BIGINT REFERENCES groups(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON notifications (user_id) WHERE read_at IS NULL;

-- ---------- Denúncias: perfil, grupo e mensagem (além de post/comentário) ----------
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reported_user_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS group_id BIGINT REFERENCES groups(id) ON DELETE CASCADE;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS message_id BIGINT REFERENCES messages(id) ON DELETE CASCADE;

DO $$
BEGIN
  -- A regra antiga (só post/comentário) sai; entra a regra com os 5 alvos.
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_check') THEN
    ALTER TABLE reports DROP CONSTRAINT reports_check;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_one_target_check') THEN
    ALTER TABLE reports ADD CONSTRAINT reports_one_target_check CHECK (
      (post_id IS NOT NULL)::int + (comment_id IS NOT NULL)::int
      + (reported_user_id IS NOT NULL)::int + (group_id IS NOT NULL)::int
      + (message_id IS NOT NULL)::int = 1
    );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_unique_user
  ON reports (reporter_id, reported_user_id) WHERE reported_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_unique_group
  ON reports (reporter_id, group_id) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_unique_message
  ON reports (reporter_id, message_id) WHERE message_id IS NOT NULL;
