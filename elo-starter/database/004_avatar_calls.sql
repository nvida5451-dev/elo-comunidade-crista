-- ELO v0.3.0 — foto de perfil e videochamada 1:1.
-- Idempotente: pode rodar mais de uma vez sem problema.

-- Foto de perfil guardada como data URL (imagem já reduzida no
-- navegador para no máximo 512x512 JPEG). NULL = sem foto, mostra
-- a inicial colorida.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_data TEXT;

-- Sinalização das videochamadas (WebRTC): oferta, resposta, ICE,
-- desligar/recusar. O áudio/vídeo vai direto de um aparelho para o
-- outro; aqui só passam os recados de conexão, que são apagados
-- depois de 2 minutos. Nada da conversa é gravado.
CREATE TABLE IF NOT EXISTS call_signals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('offer', 'answer', 'ice', 'hangup', 'reject')),
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_signals_to_id ON call_signals (to_id, id);
CREATE INDEX IF NOT EXISTS idx_call_signals_created ON call_signals (created_at);
