-- ELO v0.4.9 — Reels: conta confiável.
-- Regra: os 3 primeiros vídeos de uma conta comercial/verificada
-- ficam pendentes; depois de 3 aprovados, a conta vira confiável e
-- publica direto. Vídeo com 3 denúncias volta para a fila; se o admin
-- reprovar um vídeo denunciado, a conta perde a confiança e volta
-- para os 3 vídeos de aprovação.
-- Idempotente: pode rodar mais de uma vez sem problema.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'users' AND column_name = 'reels_trusted'
  ) THEN
    ALTER TABLE users ADD COLUMN reels_trusted BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN reels_approval_count INTEGER NOT NULL DEFAULT 0;
    -- Quem já tinha 3+ vídeos aprovados antes desta regra já entra
    -- confiável (só neste primeiro momento; depois, a contagem é
    -- controlada pelo backend e não é refeita).
    UPDATE users u SET
      reels_approval_count = LEAST(3, (
        SELECT COUNT(*) FROM reels r
        WHERE r.author_id = u.id AND r.status = 'approved')),
      reels_trusted = (
        SELECT COUNT(*) FROM reels r
        WHERE r.author_id = u.id AND r.status = 'approved') >= 3;
  END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS reels_trusted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reels_approval_count INTEGER NOT NULL DEFAULT 0;

-- Por que o vídeo está na fila: 'initial' (um dos 3 primeiros) ou
-- 'reports' (voltou por denúncias).
ALTER TABLE reels ADD COLUMN IF NOT EXISTS pending_reason VARCHAR(12)
  CHECK (pending_reason IN ('initial', 'reports'));
UPDATE reels SET pending_reason = 'initial'
WHERE status = 'pending' AND pending_reason IS NULL;

-- Uma denúncia aberta por pessoa por vídeo: denúncia repetida da
-- mesma pessoa não conta duas vezes no ciclo atual.
CREATE UNIQUE INDEX IF NOT EXISTS idx_reel_reports_open_unique
  ON reel_reports (reel_id, reporter_id) WHERE status = 'open';
