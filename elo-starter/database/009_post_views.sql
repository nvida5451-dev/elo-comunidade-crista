-- ELO v0.5.2 — visualizações (views) dos posts de texto, foto e vídeo.
-- SÓ ADITIVA e idempotente: nenhum usuário/post existente é apagado.
--
-- Cada linha é UMA pessoa que viu UM post (a chave primária impede
-- contar a mesma pessoa duas vezes). A view do próprio autor não é
-- registrada pelo backend. A contagem só é mostrada para o autor do
-- post e para o administrador; os outros usuários não veem o número
-- (nem na API).
CREATE TABLE IF NOT EXISTS post_views (
  kind VARCHAR(8) NOT NULL CHECK (kind IN ('post', 'photo', 'reel')),
  target_id BIGINT NOT NULL,
  viewer_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (kind, target_id, viewer_id)
);
CREATE INDEX IF NOT EXISTS idx_post_views_target ON post_views (kind, target_id);
CREATE INDEX IF NOT EXISTS idx_post_views_viewer ON post_views (viewer_id);
