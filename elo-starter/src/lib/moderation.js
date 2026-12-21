// Moderação unificada de foto e vídeo (Reels).
//
// Regra do ELO:
// - O selo de confiável é ÚNICO por conta (colunas físicas
//   users.reels_trusted / users.reels_approval_count, criadas na
//   migração 006) e vale para foto e vídeo somados.
// - Conta nova: os 3 primeiros posts (foto ou vídeo) ficam pendentes.
//   Depois de 3 aprovados, a conta é confiável e publica direto.
// - Denúncia: post de conta NÃO confiável sai do feed com 1 denúncia;
//   post de conta confiável precisa de 3 denúncias de pessoas
//   diferentes. Sair do feed não apaga: volta para a fila do admin.
// - Aprovar/devolver um denunciado arquiva as denúncias daquele ciclo.
// - Reprovar (ou excluir definitivo) um post denunciado tira a
//   confiança e zera a contagem: volta aos 3 posts de aprovação.
// - Rejeitar/excluir um post dos 3 primeiros só afeta aquele post.
// - Conta ADMINISTRADORA já nasce confiável: publica direto, sem a
//   regra dos 3, e denúncia em post dela segue o limiar de confiável
//   (3). Isso vale no backend mesmo se as colunas de confiança
//   estiverem zeradas, e reprovar denunciado não tira isso do admin.
const pool = require("../db/pool");
const { notify } = require("./notify");

const TRUST_TARGET = 3;
const REASONS = ["spam", "ofensivo", "assedio", "inapropriado", "outro"];

// Tabelas permitidas (whitelist interna; nunca vem do usuário).
const KINDS = {
  reel: { table: "reels", reports: "reel_reports", fk: "reel_id", label: "Vídeo" },
  photo: { table: "photo_posts", reports: "photo_reports", fk: "photo_id", label: "Foto" },
  post: { table: "posts", reports: "post_reports", fk: "post_id", label: "Publicação" }
};

function isTrusted(user) {
  return !!user && (!!user.reels_trusted || !!user.is_admin);
}

function trustInfo(user) {
  const trusted = isTrusted(user);
  const approvals = trusted
    ? TRUST_TARGET
    : Math.min(TRUST_TARGET, Number(user.reels_approval_count || 0));
  return {
    trusted,
    approvals,
    missing: trusted ? 0 : TRUST_TARGET - approvals,
    posting_blocked: !!user.posting_blocked
  };
}

function reportThreshold(authorTrusted) {
  return authorTrusted ? 3 : 1;
}

async function getTrust(userId) {
  const result = await pool.query(
    "SELECT is_admin, reels_trusted, reels_approval_count, posting_blocked FROM users WHERE id = $1",
    [userId]);
  return result.rows[0] ? trustInfo(result.rows[0]) : null;
}

// Registra denúncia e derruba o post se atingir o limiar da conta.
// Retorna { ok, already_reported, reports, removed, threshold } ou
// { error, status } para o chamador responder.
async function reportPost(kind, id, reporterId, reason, details) {
  const cfg = KINDS[kind];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT p.author_id, u.reels_trusted, u.is_admin
       FROM ${cfg.table} p JOIN users u ON u.id = p.author_id
       WHERE p.id = $1 AND p.status = 'approved' FOR UPDATE OF p`, [id]);
    const post = found.rows[0];
    if (!post) {
      await client.query("ROLLBACK");
      return { error: `${cfg.label} não encontrado.`, status: 404 };
    }
    if (String(post.author_id) === String(reporterId)) {
      await client.query("ROLLBACK");
      return { error: "Você não pode denunciar o próprio post.", status: 400 };
    }
    const inserted = await client.query(
      `INSERT INTO ${cfg.reports} (${cfg.fk}, reporter_id, reason, details)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (${cfg.fk}, reporter_id) WHERE status = 'open' DO NOTHING
       RETURNING id`,
      [id, reporterId, REASONS.includes(reason) ? reason : "outro", details || null]);
    const counted = await client.query(
      `SELECT COUNT(DISTINCT reporter_id)::int AS n FROM ${cfg.reports}
       WHERE ${cfg.fk} = $1 AND status = 'open'`, [id]);
    const reports = counted.rows[0].n;
    const threshold = reportThreshold(isTrusted(post));
    let removed = false;
    if (reports >= threshold) {
      const upd = await client.query(
        `UPDATE ${cfg.table} SET status = 'pending', pending_reason = 'reports',
                report_count = $2, reviewed_at = NULL, reviewed_by = NULL
         WHERE id = $1 AND status = 'approved' RETURNING id`,
        [id, reports]);
      removed = !!upd.rows[0];
    } else {
      await client.query(
        `UPDATE ${cfg.table} SET report_count = $2 WHERE id = $1`, [id, reports]);
    }
    await client.query("COMMIT");
    return { ok: true, already_reported: !inserted.rows[0], reports, removed, threshold };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Revisão do admin na fila: approve (aprovar/devolver), reject
// (reprovar, mantém registro) ou delete (excluir definitivo).
async function reviewPost(kind, id, action, adminId, reason) {
  const cfg = KINDS[kind];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT p.author_id, p.status, p.pending_reason,
              u.is_admin, u.reels_trusted, u.reels_approval_count, u.posting_blocked
       FROM ${cfg.table} p JOIN users u ON u.id = p.author_id
       WHERE p.id = $1 FOR UPDATE OF p`, [id]);
    const post = found.rows[0];
    if (!post) {
      await client.query("ROLLBACK");
      return { error: `${cfg.label} não encontrado.`, status: 404 };
    }
    if (post.status !== "pending") {
      await client.query("ROLLBACK");
      return { error: "Este post não está aguardando aprovação.", status: 409 };
    }
    const wasReported = post.pending_reason === "reports";
    let result;
    if (action === "delete") {
      // Excluir definitivo apaga o post e o arquivo (cascata limpa
      // curtidas/comentários/denúncias). Se era denunciado, equivale a
      // reprovar denunciado para fins de confiança.
      await client.query("DELETE FROM saved_items WHERE kind = $1 AND target_id = $2", [kind, id]);
      await client.query("DELETE FROM shares WHERE kind = $1 AND target_id = $2", [kind, id]);
      await client.query("DELETE FROM post_views WHERE kind = $1 AND target_id = $2", [kind, id]);
      await client.query(`DELETE FROM ${cfg.table} WHERE id = $1`, [id]);
      result = { id, status: "deleted" };
    } else {
      const updated = await client.query(
        `UPDATE ${cfg.table} SET status = $2, pending_reason = NULL, report_count = 0,
                rejection_reason = $4,
                reviewed_at = NOW(), reviewed_by = $3
         WHERE id = $1 RETURNING id, status`,
        [id, action === "approve" ? "approved" : "rejected", adminId,
         action === "reject" ? (String(reason || "").trim().slice(0, 500) || null) : null]);
      result = updated.rows[0];
      // Denúncias do ciclo são arquivadas: se voltar ao feed, só
      // denúncias novas contam para derrubar de novo.
      await client.query(
        `UPDATE ${cfg.reports} SET status = 'actioned'
         WHERE ${cfg.fk} = $1 AND status = 'open'`, [id]);
    }

    let trust = trustInfo(post);
    if (action === "approve" && !wasReported && !isTrusted(post)) {
      const approvals = Math.min(TRUST_TARGET, Number(post.reels_approval_count || 0) + 1);
      const trusted = approvals >= TRUST_TARGET;
      await client.query(
        "UPDATE users SET reels_approval_count = $2, reels_trusted = $3 WHERE id = $1",
        [post.author_id, approvals, trusted]);
      trust = { trusted, approvals, missing: trusted ? 0 : TRUST_TARGET - approvals,
                posting_blocked: !!post.posting_blocked };
    }
    if ((action === "reject" || action === "delete") && wasReported && !post.is_admin) {
      await client.query(
        "UPDATE users SET reels_trusted = FALSE, reels_approval_count = 0 WHERE id = $1",
        [post.author_id]);
      trust = { trusted: false, approvals: 0, missing: TRUST_TARGET,
                posting_blocked: !!post.posting_blocked };
    }
    await client.query("COMMIT");
    // Avisa o autor: aprovado/devolvido ou recusado (com o motivo).
    if (action === "approve" || action === "reject") {
      await notify({
        userId: post.author_id, actorId: adminId,
        type: action === "approve" ? "post_approved" : "post_rejected",
        postId: kind === "post" ? id : null,
        photoId: kind === "photo" ? id : null,
        reelId: kind === "reel" ? id : null
      });
    }
    return { post: result, author_trust: trust };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { TRUST_TARGET, REASONS, KINDS, isTrusted, trustInfo, reportThreshold, getTrust, reportPost, reviewPost };
