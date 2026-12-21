const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser, requireAdmin } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");
const moderation = require("../lib/moderation");
const { notify } = require("../lib/notify");
const views = require("../lib/views");

// Posts de foto (estilo Instagram) + fila única de moderação foto+vídeo.
// Qualquer usuário logado posta foto; a confiança é a mesma dos Reels
// (selo único): 3 primeiros posts pendentes, depois publica direto.
// A foto fica no PostgreSQL (BYTEA), sem serviço novo pago.
const router = express.Router();
router.use("/photos", requireAuth, attachUser);
router.use("/admin/moderation", requireAuth, attachUser, requireAdmin);
router.use("/admin/users", requireAuth, attachUser, requireAdmin);

const MAX_BYTES = 5 * 1024 * 1024;
const MIMES = ["image/jpeg", "image/png", "image/webp"];

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Você postou muitas fotos seguidas. Aguarde um pouco." }
});
const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas denúncias seguidas. Aguarde alguns minutos." }
});
const commentLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitos comentários seguidos. Aguarde alguns minutos." }
});

function publicPhoto(row, viewer) {
  return {
    id: row.id, author_id: row.author_id, caption: row.caption, status: row.status,
    created_at: row.created_at, author_name: row.author_name,
    author_username: row.author_username,
    author_has_avatar: !!row.author_has_avatar,
    author_is_verified: !!row.author_is_verified,
    author_is_commercial: !!row.author_is_commercial,
    likes: Number(row.likes || 0), liked: !!row.liked,
    comments: Number(row.comments || 0),
    report_count: Number(row.report_count || 0), mine: !!row.mine,
    rejection_reason: row.rejection_reason || null,
    saved: !!row.saved, shared: !!row.shared,
    share_count: Number(row.share_count || 0),
    pending_reason: row.pending_reason || null,
    author_trusted: !!row.author_trusted,
    author_approvals: Number(row.author_approvals || 0),
    author_posting_blocked: !!row.author_posting_blocked,
    // Views: só autor/admin recebem o número; para os outros o
    // campo nem existe na resposta.
    ...(views.canSeeViews(viewer, row.author_id)
      ? { views: Number(row.views || 0) } : {})
  };
}

const PHOTO_SELECT = `
  SELECT p.id, p.author_id, p.caption, p.status, p.created_at, p.report_count, p.pending_reason,
         p.rejection_reason,
         EXISTS (SELECT 1 FROM saved_items s WHERE s.user_id = $1 AND s.kind = 'photo' AND s.target_id = p.id) AS saved,
         EXISTS (SELECT 1 FROM shares s WHERE s.user_id = $1 AND s.kind = 'photo' AND s.target_id = p.id) AS shared,
         (SELECT COUNT(*) FROM shares s WHERE s.kind = 'photo' AND s.target_id = p.id) AS share_count,
         ${views.viewCountSelect("photo", "p.id")},
         (u.reels_trusted OR u.is_admin) AS author_trusted,
         u.reels_approval_count AS author_approvals,
         u.posting_blocked AS author_posting_blocked,
         u.name AS author_name, u.username AS author_username,
         (u.avatar_data IS NOT NULL) AS author_has_avatar,
         u.is_verified AS author_is_verified,
         u.is_commercial AS author_is_commercial,
         (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id) AS likes,
         EXISTS (SELECT 1 FROM photo_likes l WHERE l.photo_id = p.id AND l.user_id = $1) AS liked,
         (SELECT COUNT(*) FROM photo_comments c WHERE c.photo_id = p.id) AS comments,
         (p.author_id = $1) AS mine
  FROM photo_posts p JOIN users u ON u.id = p.author_id`;

const BLOCK_FILTER = `
  AND NOT EXISTS (SELECT 1 FROM blocks b
                   WHERE (b.blocker_id = $1 AND b.blocked_id = p.author_id)
                      OR (b.blocker_id = p.author_id AND b.blocked_id = $1))
  AND (p.author_id = $1 OR NOT EXISTS (
    SELECT 1 FROM mutes m WHERE m.muter_id = $1 AND m.muted_id = p.author_id))`;

async function meInfo(userId) {
  const me = await pool.query(
    `SELECT is_admin, is_commercial, is_verified, reels_trusted,
            reels_approval_count, posting_blocked
     FROM users WHERE id = $1`, [userId]);
  return me.rows[0] || null;
}

// Feed de fotos: só aprovadas, sem quem bloqueou/foi bloqueado.
router.get("/photos", wrap(async (req, res) => {
  const result = await pool.query(
    `${PHOTO_SELECT} WHERE p.status = 'approved' ${BLOCK_FILTER}
     ORDER BY p.id DESC LIMIT 50`, [req.user.id]);
  const me = await meInfo(req.user.id);
  res.json({
    photos: result.rows.map((r) => publicPhoto(r, { id: req.user.id, is_admin: !!(me && me.is_admin) })),
    is_admin: !!(me && me.is_admin),
    posting_blocked: !!(me && me.posting_blocked),
    trust: me ? moderation.trustInfo(me) : null
  });
}));

router.get("/photos/mine", wrap(async (req, res) => {
  const result = await pool.query(
    `${PHOTO_SELECT} WHERE p.author_id = $1 ORDER BY p.id DESC LIMIT 50`, [req.user.id]);
  const me = await meInfo(req.user.id);
  res.json({
    photos: result.rows.map((r) => publicPhoto(r, req.user)),
    posting_blocked: !!(me && me.posting_blocked),
    trust: me ? moderation.trustInfo(me) : null
  });
}));

// Postar foto: corpo binário; legenda na query. Qualquer usuário pode,
// respeitando bloqueio de postagem e a regra de confiança.
router.post("/photos", uploadLimiter,
  express.raw({ type: MIMES, limit: MAX_BYTES }),
  wrap(async (req, res) => {
    const me = await meInfo(req.user.id);
    if (!me) return res.status(401).json({ error: "Você precisa entrar para continuar." });
    if (me.posting_blocked) {
      return res.status(403).json({
        error: "Sua conta está bloqueada de postar fotos e vídeos pela moderação. Você continua podendo assistir e comentar."
      });
    }
    const caption = String(req.query.caption || "").trim().slice(0, 500);
    const mime = String(req.get("content-type") || "").split(";")[0].trim();
    if (!MIMES.includes(mime)) {
      return res.status(400).json({ error: "Envie uma foto JPG, PNG ou WebP." });
    }
    const data = req.body;
    if (!Buffer.isBuffer(data) || data.length === 0) {
      return res.status(400).json({ error: "Não recebi o arquivo da foto. Tente de novo." });
    }
    if (data.length > MAX_BYTES) {
      return res.status(413).json({ error: "Foto grande demais (máximo 5 MB)." });
    }
    const trusted = moderation.isTrusted(me); // admin já nasce confiável
    const inserted = await pool.query(
      `INSERT INTO photo_posts (author_id, caption, image_data, mime_type,
                                size_bytes, status, pending_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, status, created_at`,
      [req.user.id, caption, data, mime, data.length,
       trusted ? "approved" : "pending", trusted ? null : "initial"]);
    res.status(201).json({ photo: inserted.rows[0], trust: moderation.trustInfo(me) });
  }));

// A foto em si. Aprovada: qualquer pessoa logada (respeitando bloqueio).
// Pendente/rejeitada: só o autor e o admin.
router.get("/photos/:id/image", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Foto não encontrada." });
  const result = await pool.query(
    `SELECT p.author_id, p.status, p.mime_type, p.size_bytes,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = p.author_id)
                        OR (b.blocker_id = p.author_id AND b.blocked_id = $2)) AS blocked
     FROM photo_posts p WHERE p.id = $1`, [id, req.user.id]);
  const photo = result.rows[0];
  if (!photo) return res.status(404).json({ error: "Foto não encontrada." });
  const mine = String(photo.author_id) === String(req.user.id);
  if (photo.blocked && !mine) return res.status(404).json({ error: "Foto não encontrada." });
  if (photo.status !== "approved" && !mine && !req.user.is_admin) {
    return res.status(404).json({ error: "Foto não encontrada." });
  }
  const full = await pool.query("SELECT image_data FROM photo_posts WHERE id = $1", [id]);
  res.set("Content-Type", photo.mime_type);
  res.set("Content-Length", String(Number(photo.size_bytes)));
  res.set("Cache-Control", "private, max-age=3600");
  return res.status(200).send(full.rows[0].image_data);
}));

async function visiblePhoto(req, id) {
  const result = await pool.query(
    `SELECT p.id, p.author_id, p.status,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = p.author_id)
                        OR (b.blocker_id = p.author_id AND b.blocked_id = $2)) AS blocked
     FROM photo_posts p WHERE p.id = $1`, [id, req.user.id]);
  const photo = result.rows[0];
  if (!photo) return null;
  const mine = String(photo.author_id) === String(req.user.id);
  if (photo.blocked && !mine) return null;
  if (photo.status !== "approved" && !mine && !req.user.is_admin) return null;
  return photo;
}

router.post("/photos/:id/like", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const photo = id && await visiblePhoto(req, id);
  if (!photo || photo.status !== "approved") {
    return res.status(404).json({ error: "Foto não encontrada." });
  }
  const deleted = await pool.query(
    "DELETE FROM photo_likes WHERE photo_id = $1 AND user_id = $2 RETURNING photo_id",
    [id, req.user.id]);
  let liked = false;
  if (!deleted.rows[0]) {
    await pool.query(
      "INSERT INTO photo_likes (photo_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
      [id, req.user.id]);
    liked = true;
    await notify({ userId: photo.author_id, actorId: req.user.id, type: "like", photoId: id });
  }
  const count = await pool.query(
    "SELECT COUNT(*)::int AS n FROM photo_likes WHERE photo_id = $1", [id]);
  res.json({ liked, likes: count.rows[0].n });
}));

const COMMENT_SELECT = `
  SELECT c.id, c.body, c.created_at, c.parent_id, c.author_id,
         u.name AS author_name, u.username AS author_username,
         (u.avatar_data IS NOT NULL) AS author_has_avatar,
         (c.author_id = $1 OR $2::boolean) AS can_delete
  FROM photo_comments c JOIN users u ON u.id = c.author_id`;

router.get("/photos/:id/comments", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const photo = id && await visiblePhoto(req, id);
  if (!photo) return res.status(404).json({ error: "Foto não encontrada." });
  const result = await pool.query(
    `${COMMENT_SELECT}
     WHERE c.photo_id = $3
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = c.author_id)
                           OR (b.blocker_id = c.author_id AND b.blocked_id = $1))
     ORDER BY c.id ASC LIMIT 200`,
    [req.user.id, req.user.is_admin, id]);
  res.json({ comments: result.rows });
}));

router.post("/photos/:id/comments", commentLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const photo = id && await visiblePhoto(req, id);
  if (!photo || photo.status !== "approved") {
    return res.status(404).json({ error: "Foto não encontrada." });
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
      "SELECT author_id FROM photo_comments WHERE id = $1 AND photo_id = $2", [parentId, id]);
    if (!parent.rows[0]) return res.status(404).json({ error: "Comentário não encontrado." });
    parentAuthor = parent.rows[0].author_id;
  }
  const inserted = await pool.query(
    "INSERT INTO photo_comments (photo_id, author_id, body, parent_id) VALUES ($1, $2, $3, $4) RETURNING id",
    [id, req.user.id, body, parentId]);
  const result = await pool.query(
    `${COMMENT_SELECT} WHERE c.id = $3`, [req.user.id, req.user.is_admin, inserted.rows[0].id]);
  await notify({ userId: photo.author_id, actorId: req.user.id, type: "comment", photoId: id });
  if (parentAuthor && String(parentAuthor) !== String(photo.author_id)) {
    await notify({ userId: parentAuthor, actorId: req.user.id, type: "comment_reply", photoId: id });
  }
  res.status(201).json({ comment: result.rows[0] });
}));

router.delete("/photos/comments/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Comentário não encontrado." });
  const result = await pool.query(
    "SELECT author_id FROM photo_comments WHERE id = $1", [id]);
  const comment = result.rows[0];
  if (!comment) return res.status(404).json({ error: "Comentário não encontrado." });
  if (String(comment.author_id) !== String(req.user.id) && !req.user.is_admin) {
    return res.status(403).json({ error: "Você não pode apagar este comentário." });
  }
  await pool.query("DELETE FROM photo_comments WHERE id = $1", [id]);
  res.json({ ok: true });
}));

router.post("/photos/comments/:id/report", reportLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Comentário não encontrado." });
  const found = await pool.query(
    "SELECT author_id FROM photo_comments WHERE id = $1", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Comentário não encontrado." });
  if (String(found.rows[0].author_id) === String(req.user.id)) {
    return res.status(400).json({ error: "Você não pode denunciar o próprio comentário." });
  }
  const reason = moderation.REASONS.includes(req.body.reason) ? req.body.reason : "outro";
  const details = typeof req.body.details === "string"
    ? req.body.details.trim().slice(0, 500) : null;
  const inserted = await pool.query(
    `INSERT INTO photo_comment_reports (comment_id, reporter_id, reason, details)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (comment_id, reporter_id) WHERE status = 'open' DO NOTHING
     RETURNING id`, [id, req.user.id, reason, details]);
  res.json({ ok: true, already_reported: !inserted.rows[0] });
}));

// Editar a legenda da própria foto.
router.patch("/photos/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Foto não encontrada." });
  const found = await pool.query("SELECT author_id FROM photo_posts WHERE id = $1", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Foto não encontrada." });
  if (String(found.rows[0].author_id) !== String(req.user.id)) {
    return res.status(403).json({ error: "Você só pode editar a sua própria foto." });
  }
  const caption = typeof req.body.caption === "string" ? req.body.caption.trim().slice(0, 500) : "";
  await pool.query("UPDATE photo_posts SET caption = $2 WHERE id = $1", [id, caption]);
  res.json({ ok: true, caption });
}));

// Excluir a foto de verdade (autor ou admin): some de feed, perfil e
// Fotos, e apaga arquivo, comentários, curtidas, denúncias, salvos e
// compartilhamentos junto.
router.delete("/photos/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Essa foto já não existe mais." });
  // Exclusão atômica (vale para foto antiga ou nova, qualquer status):
  // só apaga se for do autor ou se quem pede é admin. Arquivo,
  // comentários, curtidas e denúncias somem pela cascata do banco.
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM saved_items WHERE kind = 'photo' AND target_id = $1", [id]);
    await client.query("DELETE FROM shares WHERE kind = 'photo' AND target_id = $1", [id]);
    await views.deleteViews(client, "photo", id);
    const deleted = await client.query(
      `DELETE FROM photo_posts WHERE id = $1 AND (author_id = $2 OR $3::boolean)
       RETURNING id`, [id, req.user.id, !!req.user.is_admin]);
    if (!deleted.rows[0]) {
      await client.query("ROLLBACK");
      const found = await pool.query("SELECT author_id FROM photo_posts WHERE id = $1", [id]);
      if (!found.rows[0]) {
        console.warn(`Excluir foto: id=${id} não existe (usuário ${req.user.id}).`);
        return res.status(404).json({ error: "Essa foto já não existe mais. Atualize a tela para ver a lista certa." });
      }
      return res.status(403).json({ error: "Você só pode apagar as suas próprias fotos." });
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

// Denunciar foto: limiar depende da confiança da conta (1 ou 3).
router.post("/photos/:id/report", reportLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Foto não encontrada." });
  const details = typeof req.body.details === "string"
    ? req.body.details.trim().slice(0, 500) : null;
  const result = await moderation.reportPost("photo", id, req.user.id, req.body.reason, details);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
}));

// ---------- Fila única de moderação (foto + vídeo) ----------

// Contagem de pendentes para o selo do botão Moderação em Minha conta.
router.get("/admin/moderation/count", wrap(async (req, res) => {
  const result = await pool.query(
    `SELECT
       (SELECT COUNT(*)::int FROM photo_posts WHERE status = 'pending') AS photos,
       (SELECT COUNT(*)::int FROM reels WHERE status = 'pending') AS reels,
       (SELECT COUNT(*)::int FROM posts WHERE status = 'pending') AS posts`);
  const row = result.rows[0] || { photos: 0, reels: 0, posts: 0 };
  res.json({ pending: row.photos + row.reels + row.posts,
             photos: row.photos, reels: row.reels, posts: row.posts });
}));

router.get("/admin/moderation/queue", wrap(async (req, res) => {
  const photos = await pool.query(
    `${PHOTO_SELECT} WHERE p.status = 'pending' ORDER BY p.id ASC LIMIT 50`, [req.user.id]);
  const reels = await pool.query(
    `SELECT r.id, r.category, r.caption, r.status, r.created_at, r.report_count,
            r.pending_reason, (u.reels_trusted OR u.is_admin) AS author_trusted,
            u.reels_approval_count AS author_approvals,
            u.posting_blocked AS author_posting_blocked,
            u.name AS author_name, u.username AS author_username,
            (u.avatar_data IS NOT NULL) AS author_has_avatar,
            u.is_verified AS author_is_verified, u.is_commercial AS author_is_commercial,
            ${views.viewCountSelect("reel", "r.id")},
            0 AS likes, FALSE AS liked, FALSE AS mine, r.author_id
     FROM reels r JOIN users u ON u.id = r.author_id
     WHERE r.status = 'pending' ORDER BY r.id ASC LIMIT 50`);
  const texts = await pool.query(
    `SELECT p.id, p.body, p.category, p.bible_reference, p.status, p.created_at,
            p.report_count, p.pending_reason, p.author_id,
            (u.reels_trusted OR u.is_admin) AS author_trusted,
            u.reels_approval_count AS author_approvals,
            u.posting_blocked AS author_posting_blocked,
            u.name AS author_name, u.username AS author_username,
            (u.avatar_data IS NOT NULL) AS author_has_avatar,
            u.is_verified AS author_is_verified, u.is_commercial AS author_is_commercial,
            ${views.viewCountSelect("post", "p.id")}
     FROM posts p JOIN users u ON u.id = p.author_id
     WHERE p.status = 'pending' ORDER BY p.id ASC LIMIT 50`);
  const totals = await views.authorTotalViewsMap(
    [...texts.rows, ...photos.rows, ...reels.rows].map((r) => r.author_id));
  const items = [
    ...texts.rows.map((r) => ({
      type: "post", id: r.id, author_id: r.author_id, body: r.body,
      category: r.category, bible_reference: r.bible_reference,
      caption: r.body, status: r.status, created_at: r.created_at,
      report_count: Number(r.report_count || 0),
      pending_reason: r.pending_reason || null,
      author_name: r.author_name, author_username: r.author_username,
      author_has_avatar: !!r.author_has_avatar,
      author_is_verified: !!r.author_is_verified,
      author_is_commercial: !!r.author_is_commercial,
      author_trusted: !!r.author_trusted,
      author_approvals: Number(r.author_approvals || 0),
      author_posting_blocked: !!r.author_posting_blocked,
      views: Number(r.views || 0),
      author_total_views: totals.get(String(r.author_id)) || 0
    })),
    ...photos.rows.map((r) => ({ type: "photo", ...publicPhoto(r, req.user),
      author_total_views: totals.get(String(r.author_id)) || 0 })),
    ...reels.rows.map((r) => ({
      type: "reel", id: r.id, author_id: r.author_id, category: r.category, caption: r.caption,
      status: r.status, created_at: r.created_at,
      report_count: Number(r.report_count || 0),
      pending_reason: r.pending_reason || null,
      author_name: r.author_name, author_username: r.author_username,
      author_has_avatar: !!r.author_has_avatar,
      author_is_verified: !!r.author_is_verified,
      author_is_commercial: !!r.author_is_commercial,
      author_trusted: !!r.author_trusted,
      author_approvals: Number(r.author_approvals || 0),
      author_posting_blocked: !!r.author_posting_blocked,
      views: Number(r.views || 0),
      author_total_views: totals.get(String(r.author_id)) || 0
    }))
  ].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  res.json({ items });
}));

// approve = aprovar/devolver pro feed; reject = reprovar;
// delete = excluir definitivo (apaga de vez).
router.post("/admin/moderation/:type/:id/review", wrap(async (req, res) => {
  const kind = ["photo", "reel", "post"].includes(req.params.type)
    ? req.params.type : null;
  const id = parseId(req.params.id);
  const action = req.body.action;
  if (!kind || !id || !["approve", "reject", "delete"].includes(action)) {
    return res.status(400).json({ error: "Pedido inválido." });
  }
  const result = await moderation.reviewPost(kind, id, action, req.user.id, req.body.reason);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
}));

// Bloquear/desbloquear a conta de postar foto e vídeo.
router.post("/admin/users/:id/posting-block", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Pessoa não encontrada." });
  const updated = await pool.query(
    `UPDATE users SET posting_blocked = $2 WHERE id = $1
     RETURNING id, username, posting_blocked`,
    [id, !!req.body.blocked]);
  if (!updated.rows[0]) return res.status(404).json({ error: "Pessoa não encontrada." });
  res.json({ user: updated.rows[0] });
}));

module.exports = router;
