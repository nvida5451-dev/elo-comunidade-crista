const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser, requireAdmin } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");
const moderation = require("../lib/moderation");
const { notify } = require("../lib/notify");
const views = require("../lib/views");

// Reels do ELO: vídeos curtos (até 60s) em tela cheia.
// - Conta comercial, verificada, administradora ou confiável posta
//   (admin/confiável publica direto); usuário comum assiste.
// - Confiança ÚNICA por conta (foto + vídeo somados): os 3 primeiros
//   posts ficam "pending"; depois de 3 aprovados, publica direto.
// - Denúncia: conta não confiável sai do feed com 1 denúncia; conta
//   confiável precisa de 3 denúncias de pessoas diferentes. Reprovar
//   ou excluir um post denunciado tira a confiança.
// - O vídeo fica no PostgreSQL (BYTEA), mesmo backend das fotos,
//   sem serviço novo pago. Limite de 20 MB por vídeo.
const router = express.Router();
router.use("/reels", requireAuth, attachUser);
router.use("/admin/reels", requireAuth, attachUser, requireAdmin);
router.use("/admin/users", requireAuth, attachUser, requireAdmin);

const CATEGORIES = ["divulgacao", "comercial", "cristao"];
const MAX_BYTES = 20 * 1024 * 1024;

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Você postou muitos vídeos seguidos. Aguarde um pouco." }
});
const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas denúncias seguidas. Aguarde alguns minutos." }
});

function publicReel(row, viewer) {
  return {
    id: row.id, author_id: row.author_id, category: row.category, caption: row.caption,
    status: row.status, duration_seconds: row.duration_seconds,
    created_at: row.created_at, author_name: row.author_name,
    author_username: row.author_username, author_has_avatar: !!row.author_has_avatar,
    author_is_verified: !!row.author_is_verified,
    author_is_commercial: !!row.author_is_commercial,
    likes: Number(row.likes || 0), liked: !!row.liked,
    report_count: Number(row.report_count || 0), mine: !!row.mine,
    rejection_reason: row.rejection_reason || null,
    comments: Number(row.comments || 0),
    saved: !!row.saved, shared: !!row.shared,
    share_count: Number(row.share_count || 0),
    pending_reason: row.pending_reason || null,
    author_trusted: !!row.author_trusted,
    author_approvals: Number(row.author_approvals || 0),
    author_posting_blocked: !!row.author_posting_blocked,
    ...(views.canSeeViews(viewer, row.author_id)
      ? { views: Number(row.views || 0) } : {})
  };
}

const REEL_SELECT = `
  SELECT r.id, r.author_id, r.category, r.caption, r.status, r.duration_seconds,
         r.created_at, r.report_count, r.pending_reason, r.rejection_reason,
         (SELECT COUNT(*) FROM reel_comments c WHERE c.reel_id = r.id) AS comments,
         EXISTS (SELECT 1 FROM saved_items s WHERE s.user_id = $1 AND s.kind = 'reel' AND s.target_id = r.id) AS saved,
         EXISTS (SELECT 1 FROM shares s WHERE s.user_id = $1 AND s.kind = 'reel' AND s.target_id = r.id) AS shared,
         (SELECT COUNT(*) FROM shares s WHERE s.kind = 'reel' AND s.target_id = r.id) AS share_count,
         ${views.viewCountSelect("reel", "r.id")},
         (u.reels_trusted OR u.is_admin) AS author_trusted,
         u.reels_approval_count AS author_approvals,
         u.posting_blocked AS author_posting_blocked,
         u.name AS author_name, u.username AS author_username,
         (u.avatar_data IS NOT NULL) AS author_has_avatar,
         u.is_verified AS author_is_verified,
         u.is_commercial AS author_is_commercial,
         (SELECT COUNT(*) FROM reel_likes l WHERE l.reel_id = r.id) AS likes,
         EXISTS (SELECT 1 FROM reel_likes l WHERE l.reel_id = r.id AND l.user_id = $1) AS liked,
         (r.author_id = $1) AS mine
  FROM reels r JOIN users u ON u.id = r.author_id`;

const trustInfo = moderation.trustInfo;

// Feed público: só aprovados, sem quem bloqueou/foi bloqueado.
router.get("/reels", wrap(async (req, res) => {
  const category = CATEGORIES.includes(req.query.category) ? req.query.category : null;
  const result = await pool.query(
    `${REEL_SELECT}
     WHERE r.status = 'approved'
       AND ($2::text IS NULL OR r.category = $2)
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = r.author_id)
                           OR (b.blocker_id = r.author_id AND b.blocked_id = $1))
       AND (r.author_id = $1 OR NOT EXISTS (
         SELECT 1 FROM mutes m WHERE m.muter_id = $1 AND m.muted_id = r.author_id))
     ORDER BY r.id DESC LIMIT 50`,
    [req.user.id, category]
  );
  const me = await pool.query(
    "SELECT is_commercial, is_verified, is_admin, reels_trusted, reels_approval_count, posting_blocked FROM users WHERE id = $1", [req.user.id]);
  res.json({
    reels: result.rows.map((r) => publicReel(r, req.user)),
    can_post: !!(me.rows[0] && (me.rows[0].is_commercial || me.rows[0].is_verified ||
      moderation.isTrusted(me.rows[0])) && !me.rows[0].posting_blocked),
    posting_blocked: !!(me.rows[0] && me.rows[0].posting_blocked),
    is_admin: !!(me.rows[0] && me.rows[0].is_admin),
    trust: me.rows[0] ? trustInfo(me.rows[0]) : null
  });
}));

// Meus vídeos, com status (pendente/aprovado/rejeitado).
router.get("/reels/mine", wrap(async (req, res) => {
  const result = await pool.query(
    `${REEL_SELECT} WHERE r.author_id = $1 ORDER BY r.id DESC LIMIT 50`, [req.user.id]);
  const me = await pool.query(
    "SELECT is_admin, reels_trusted, reels_approval_count, posting_blocked FROM users WHERE id = $1", [req.user.id]);
  res.json({
    reels: result.rows.map((r) => publicReel(r, req.user)),
    posting_blocked: !!(me.rows[0] && me.rows[0].posting_blocked),
    trust: me.rows[0] ? trustInfo(me.rows[0]) : null
  });
}));

// Postar: corpo binário do vídeo; categoria/legenda/duração na query.
router.post("/reels", uploadLimiter,
  express.raw({ type: ["video/mp4", "video/webm"], limit: MAX_BYTES }),
  wrap(async (req, res) => {
    const me = await pool.query(
      `SELECT is_commercial, is_verified, is_admin, reels_trusted, reels_approval_count, posting_blocked,
              (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
       FROM users WHERE id = $1`, [req.user.id]);
    const user = me.rows[0];
    if (!user || (!user.is_commercial && !user.is_verified && !moderation.isTrusted(user))) {
      return res.status(403).json({
        error: "Por enquanto, só contas comerciais, verificadas ou confiáveis podem postar Reels."
      });
    }
    if (user.suspended) return res.status(403).json({ error: "Sua conta está suspensa no momento." });
    if (user.posting_blocked) {
      return res.status(403).json({
        error: "Sua conta está bloqueada de postar fotos e vídeos pela moderação. Você continua podendo assistir e comentar."
      });
    }
    const category = String(req.query.category || "");
    if (!CATEGORIES.includes(category)) {
      return res.status(400).json({ error: "Escolha uma categoria válida para o vídeo." });
    }
    const caption = String(req.query.caption || "").trim().slice(0, 280);
    const duration = Number(req.query.duration);
    if (Number.isFinite(duration) && duration > 61) {
      return res.status(400).json({ error: "O vídeo precisa ter no máximo 60 segundos." });
    }
    const mime = String(req.get("content-type") || "").split(";")[0].trim();
    if (!["video/mp4", "video/webm"].includes(mime)) {
      return res.status(400).json({ error: "Envie um vídeo MP4 ou WebM." });
    }
    const data = req.body;
    if (!Buffer.isBuffer(data) || data.length === 0) {
      return res.status(400).json({ error: "Não recebi o arquivo do vídeo. Tente de novo." });
    }
    if (data.length > MAX_BYTES) {
      return res.status(413).json({ error: "Vídeo grande demais (máximo 20 MB)." });
    }
    const trusted = moderation.isTrusted(user); // admin já nasce confiável
    const inserted = await pool.query(
      `INSERT INTO reels (author_id, category, caption, video_data, mime_type,
                          size_bytes, duration_seconds, status, pending_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, status, created_at`,
      [req.user.id, category, caption, data, mime, data.length,
       Number.isFinite(duration) ? Math.round(duration) : null,
       trusted ? "approved" : "pending",
       trusted ? null : "initial"]
    );
    res.status(201).json({ reel: inserted.rows[0], trust: trustInfo(user) });
  }));

// Vídeo em si, com suporte a Range para o player funcionar bem.
// Aprovado: qualquer pessoa logada (respeitando bloqueio).
// Pendente/rejeitado: só o autor e o admin.
router.get("/reels/:id/video", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Vídeo não encontrado." });
  const result = await pool.query(
    `SELECT r.author_id, r.status, r.mime_type, r.size_bytes,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = r.author_id)
                        OR (b.blocker_id = r.author_id AND b.blocked_id = $2)) AS blocked
     FROM reels r WHERE r.id = $1`,
    [id, req.user.id]
  );
  const reel = result.rows[0];
  if (!reel) return res.status(404).json({ error: "Vídeo não encontrado." });
  const mine = String(reel.author_id) === String(req.user.id);
  if (reel.blocked && !mine) return res.status(404).json({ error: "Vídeo não encontrado." });
  if (reel.status !== "approved" && !mine && !req.user.is_admin) {
    return res.status(404).json({ error: "Vídeo não encontrado." });
  }
  const total = Number(reel.size_bytes);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") || "");
  res.set("Content-Type", reel.mime_type);
  res.set("Accept-Ranges", "bytes");
  res.set("Cache-Control", "private, max-age=3600");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
    let end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      res.set("Content-Range", `bytes */${total}`);
      return res.status(416).end();
    }
    const chunk = await pool.query(
      "SELECT substring(video_data FROM $2 FOR $3) AS data FROM reels WHERE id = $1",
      [id, start + 1, end - start + 1]);
    res.set("Content-Range", `bytes ${start}-${end}/${total}`);
    res.set("Content-Length", String(end - start + 1));
    return res.status(206).send(chunk.rows[0].data);
  }
  const full = await pool.query("SELECT video_data FROM reels WHERE id = $1", [id]);
  res.set("Content-Length", String(total));
  return res.status(200).send(full.rows[0].video_data);
}));

// Curtir/descurtir.
router.post("/reels/:id/like", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Vídeo não encontrado." });
  const found = await pool.query(
    "SELECT id, author_id FROM reels WHERE id = $1 AND status = 'approved'", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Vídeo não encontrado." });
  const deleted = await pool.query(
    "DELETE FROM reel_likes WHERE reel_id = $1 AND user_id = $2 RETURNING reel_id",
    [id, req.user.id]);
  let liked = false;
  if (!deleted.rows[0]) {
    await pool.query(
      "INSERT INTO reel_likes (reel_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [id, req.user.id]);
    liked = true;
    await notify({ userId: found.rows[0].author_id, actorId: req.user.id, type: "like", reelId: id });
  }
  const count = await pool.query(
    "SELECT COUNT(*)::int AS n FROM reel_likes WHERE reel_id = $1", [id]);
  res.json({ liked, likes: count.rows[0].n });
}));

// Editar legenda/categoria do próprio vídeo.
router.patch("/reels/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Vídeo não encontrado." });
  const found = await pool.query("SELECT author_id, category FROM reels WHERE id = $1", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Vídeo não encontrado." });
  if (String(found.rows[0].author_id) !== String(req.user.id)) {
    return res.status(403).json({ error: "Você só pode editar o seu próprio vídeo." });
  }
  const caption = typeof req.body.caption === "string" ? req.body.caption.trim().slice(0, 280) : "";
  const category = CATEGORIES.includes(req.body.category) ? req.body.category : found.rows[0].category;
  await pool.query("UPDATE reels SET caption = $2, category = $3 WHERE id = $1",
    [id, caption, category]);
  res.json({ ok: true, caption, category });
}));

// Excluir o vídeo de verdade (autor ou admin).
router.delete("/reels/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Esse vídeo já não existe mais." });
  // Exclusão atômica (vídeo antigo ou novo, qualquer status): só o
  // autor ou o admin apaga; comentários/curtidas/denúncias somem
  // pela cascata do banco.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM saved_items WHERE kind = 'reel' AND target_id = $1", [id]);
    await client.query("DELETE FROM shares WHERE kind = 'reel' AND target_id = $1", [id]);
    await views.deleteViews(client, "reel", id);
    const deleted = await client.query(
      `DELETE FROM reels WHERE id = $1 AND (author_id = $2 OR $3::boolean)
       RETURNING id`, [id, req.user.id, !!req.user.is_admin]);
    if (!deleted.rows[0]) {
      await client.query("ROLLBACK");
      const found = await pool.query("SELECT author_id FROM reels WHERE id = $1", [id]);
      if (!found.rows[0]) {
        console.warn(`Excluir vídeo: id=${id} não existe (usuário ${req.user.id}).`);
        return res.status(404).json({ error: "Esse vídeo já não existe mais. Atualize a tela para ver a lista certa." });
      }
      return res.status(403).json({ error: "Você só pode apagar os seus próprios vídeos." });
    }
    await client.query("COMMIT");
    res.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}));

// ---------- Comentários em Reels (com resposta) ----------

const REEL_COMMENT_SELECT = `
  SELECT c.id, c.body, c.created_at, c.parent_id, c.author_id,
         u.name AS author_name, u.username AS author_username,
         (u.avatar_data IS NOT NULL) AS author_has_avatar,
         (c.author_id = $1 OR $2::boolean) AS can_delete
  FROM reel_comments c JOIN users u ON u.id = c.author_id`;

async function visibleReel(req, id) {
  const result = await pool.query(
    `SELECT r.id, r.author_id, r.status,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = r.author_id)
                        OR (b.blocker_id = r.author_id AND b.blocked_id = $2)) AS blocked
     FROM reels r WHERE r.id = $1`, [id, req.user.id]);
  const reel = result.rows[0];
  if (!reel) return null;
  const mine = String(reel.author_id) === String(req.user.id);
  if (reel.blocked && !mine) return null;
  if (reel.status !== "approved" && !mine && !req.user.is_admin) return null;
  return reel;
}

router.get("/reels/:id/comments", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const reel = id && await visibleReel(req, id);
  if (!reel) return res.status(404).json({ error: "Vídeo não encontrado." });
  const result = await pool.query(
    `${REEL_COMMENT_SELECT}
     WHERE c.reel_id = $3
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = c.author_id)
                           OR (b.blocker_id = c.author_id AND b.blocked_id = $1))
     ORDER BY c.id ASC LIMIT 200`,
    [req.user.id, req.user.is_admin, id]);
  res.json({ comments: result.rows });
}));

router.post("/reels/:id/comments", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const reel = id && await visibleReel(req, id);
  if (!reel || reel.status !== "approved") {
    return res.status(404).json({ error: "Vídeo não encontrado." });
  }
  const body = typeof req.body.body === "string" ? req.body.body.trim() : "";
  if (!body || body.length > 2000) {
    return res.status(400).json({ error: "Escreva entre 1 e 2000 caracteres." });
  }
  let parentId = null;
  let parentAuthor = null;
  if (req.body.parent_id !== undefined && req.body.parent_id !== null && req.body.parent_id !== "") {
    parentId = parseId(req.body.parent_id);
    if (!parentId) return res.status(400).json({ error: "Comentário inválido." });
    const parent = await pool.query(
      "SELECT author_id FROM reel_comments WHERE id = $1 AND reel_id = $2", [parentId, id]);
    if (!parent.rows[0]) return res.status(404).json({ error: "Comentário não encontrado." });
    parentAuthor = parent.rows[0].author_id;
  }
  const inserted = await pool.query(
    "INSERT INTO reel_comments (reel_id, author_id, body, parent_id) VALUES ($1, $2, $3, $4) RETURNING id",
    [id, req.user.id, body, parentId]);
  const result = await pool.query(
    `${REEL_COMMENT_SELECT} WHERE c.id = $3`, [req.user.id, req.user.is_admin, inserted.rows[0].id]);
  await notify({ userId: reel.author_id, actorId: req.user.id, type: "comment", reelId: id });
  if (parentAuthor && String(parentAuthor) !== String(reel.author_id)) {
    await notify({ userId: parentAuthor, actorId: req.user.id, type: "comment_reply", reelId: id });
  }
  res.status(201).json({ comment: result.rows[0] });
}));

router.delete("/reels/comments/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Comentário não encontrado." });
  const found = await pool.query("SELECT author_id FROM reel_comments WHERE id = $1", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Comentário não encontrado." });
  if (String(found.rows[0].author_id) !== String(req.user.id) && !req.user.is_admin) {
    return res.status(403).json({ error: "Você não pode apagar este comentário." });
  }
  await pool.query("DELETE FROM reel_comments WHERE id = $1", [id]);
  res.json({ ok: true });
}));

// Denunciar: limiar depende da confiança da conta (1 ou 3 denúncias
// de pessoas diferentes), regra unificada com as fotos.
router.post("/reels/:id/report", reportLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Vídeo não encontrado." });
  const details = typeof req.body.details === "string"
    ? req.body.details.trim().slice(0, 500) : null;
  const result = await moderation.reportPost("reel", id, req.user.id, req.body.reason, details);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
}));

// ---------- Moderação (admin) ----------

router.get("/admin/reels/queue", wrap(async (req, res) => {
  const result = await pool.query(
    `${REEL_SELECT} WHERE r.status = 'pending' ORDER BY r.id ASC LIMIT 50`, [req.user.id]);
  res.json({ reels: result.rows.map((r) => publicReel(r, req.user)) });
}));

router.post("/admin/reels/:id/review", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const action = req.body.action;
  if (!id || !["approve", "reject", "delete"].includes(action)) {
    return res.status(400).json({ error: "Pedido inválido." });
  }
  const result = await moderation.reviewPost("reel", id, action, req.user.id, req.body.reason);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json({ reel: result.post, author_trust: result.author_trust });
}));

// Marcar conta comercial/verificada (busca simples + alternar flags).
router.get("/admin/users/search", wrap(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 80);
  const result = await pool.query(
    `SELECT id, name, username, is_commercial, is_verified, is_admin,
            posting_blocked, reels_trusted, reels_approval_count,
            (avatar_data IS NOT NULL) AS has_avatar
     FROM users
     WHERE ($1 = '' OR name ILIKE '%' || $1 || '%' OR username ILIKE '%' || $1 || '%')
     ORDER BY id DESC LIMIT 30`, [q]);
  const totals = await views.authorTotalViewsMap(result.rows.map((u) => u.id));
  res.json({ users: result.rows.map((u) => ({
    ...u, total_views: totals.get(String(u.id)) || 0
  })) });
}));

router.post("/admin/users/:id/flags", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Pessoa não encontrada." });
  const updated = await pool.query(
    `UPDATE users SET is_commercial = $2, is_verified = $3,
            posting_blocked = COALESCE($4, posting_blocked)
     WHERE id = $1
     RETURNING id, username, is_commercial, is_verified, posting_blocked`,
    [id, !!req.body.is_commercial, !!req.body.is_verified,
     typeof req.body.posting_blocked === "boolean" ? req.body.posting_blocked : null]);
  if (!updated.rows[0]) return res.status(404).json({ error: "Pessoa não encontrada." });
  res.json({ user: updated.rows[0] });
}));

module.exports = router;
