const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");
const { clean } = require("../lib/validation");
const { notify } = require("../lib/notify");
const moderation = require("../lib/moderation");
const views = require("../lib/views");

const CATEGORIES = ["reflexao", "pergunta", "testemunho", "oracao", "ajuda"];

const router = express.Router();
const guard = [requireAuth, attachUser];
router.use("/posts", guard);
router.use("/comments", guard);
router.use("/reports", guard);

const writeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Você está publicando rápido demais. Aguarde alguns minutos." }
});

const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas denúncias em pouco tempo. Tente mais tarde." }
});

// $1 = id de quem está vendo, $2 = se é administrador.
const POST_COLUMNS = `
  p.id, p.body, p.created_at, p.updated_at, p.group_id, p.author_id, p.category,
  p.bible_reference, p.prayer_answered, p.status, p.pending_reason, p.rejection_reason,
  g.name AS group_name,
  (p.author_id = $1) AS is_author,
  u.name AS author_name, u.username AS author_username,
  (u.avatar_data IS NOT NULL) AS author_has_avatar,
  (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND NOT c.hidden)::int AS comment_count,
  (SELECT COUNT(*) FROM post_amens a WHERE a.post_id = p.id)::int AS amen_count,
  EXISTS (SELECT 1 FROM post_amens a WHERE a.post_id = p.id AND a.user_id = $1) AS amened,
  EXISTS (SELECT 1 FROM saved_items s WHERE s.user_id = $1 AND s.kind = 'post' AND s.target_id = p.id) AS saved,
  EXISTS (SELECT 1 FROM shares s WHERE s.user_id = $1 AND s.kind = 'post' AND s.target_id = p.id) AS shared,
  (SELECT COUNT(*) FROM shares s WHERE s.kind = 'post' AND s.target_id = p.id)::int AS share_count,
  ${views.viewCountSelect("post", "p.id")},
  (p.author_id = $1 OR $2::boolean OR EXISTS (
     SELECT 1 FROM group_members gm
     WHERE gm.group_id = p.group_id AND gm.user_id = $1 AND gm.role IN ('owner', 'moderator')
  )) AS can_delete`;

const POST_FROM = `FROM posts p JOIN users u ON u.id = p.author_id LEFT JOIN groups g ON g.id = p.group_id`;

const VISIBLE = `NOT p.hidden AND (p.status = 'approved' OR p.author_id = $1 OR $2::boolean) AND (
  p.group_id IS NULL OR g.visibility = 'public' OR
  EXISTS (SELECT 1 FROM group_members gv WHERE gv.group_id = p.group_id AND gv.user_id = $1)
) AND NOT EXISTS (
  SELECT 1 FROM blocks b
  WHERE (b.blocker_id = $1 AND b.blocked_id = p.author_id)
     OR (b.blocker_id = p.author_id AND b.blocked_id = $1)
) AND (p.author_id = $1 OR NOT EXISTS (
  SELECT 1 FROM mutes m WHERE m.muter_id = $1 AND m.muted_id = p.author_id
))`;

async function fetchPost(user, postId) {
  const result = await pool.query(
    `SELECT ${POST_COLUMNS} ${POST_FROM} WHERE ${VISIBLE} AND p.id = $3`,
    [user.id, user.is_admin, postId]
  );
  return views.stripViews(user, result.rows[0] || null);
}

const PAGE_SIZE = 20;

router.get("/posts", wrap(async (req, res) => {
  const params = [req.user.id, req.user.is_admin];
  const where = [VISIBLE];
  const { before, group_id: groupId, author, scope, category } = req.query;

  if (category !== undefined) {
    if (!CATEGORIES.includes(category)) return res.status(400).json({ error: "Categoria inválida." });
    params.push(category);
    where.push(`p.category = $${params.length}`);
  }

  if (before !== undefined) {
    const id = parseId(before);
    if (!id) return res.status(400).json({ error: "Cursor inválido." });
    params.push(id);
    where.push(`p.id < $${params.length}`);
  }

  if (groupId !== undefined) {
    const id = parseId(groupId);
    if (!id) return res.status(400).json({ error: "Grupo inválido." });
    params.push(id);
    where.push(`p.group_id = $${params.length}`);
  } else if (author !== undefined) {
    if (typeof author !== "string" || !/^[a-z0-9_]{3,30}$/.test(author)) {
      return res.status(400).json({ error: "Usuário inválido." });
    }
    params.push(author);
    where.push(`u.username = $${params.length}`);
  } else {
    // Feed geral: publicações abertas + as dos grupos de que a pessoa participa.
    where.push(`(p.group_id IS NULL OR EXISTS (
      SELECT 1 FROM group_members gm2 WHERE gm2.group_id = p.group_id AND gm2.user_id = $1))`);
    if (scope === "following") {
      where.push(`(p.author_id = $1 OR p.author_id IN (SELECT followed_id FROM follows WHERE follower_id = $1))`);
    }
  }

  const result = await pool.query(
    `SELECT ${POST_COLUMNS} ${POST_FROM}
     WHERE ${where.join(" AND ")}
     ORDER BY p.id DESC LIMIT ${PAGE_SIZE + 1}`,
    params
  );
  res.json({ posts: result.rows.slice(0, PAGE_SIZE).map((r) => views.stripViews(req.user, r)), has_more: result.rows.length > PAGE_SIZE });
}));

router.get("/posts/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const post = id && await fetchPost(req.user, id);
  if (!post) return res.status(404).json({ error: "Publicação não encontrada." });
  res.json({ post });
}));

router.post("/posts", writeLimiter, wrap(async (req, res) => {
  const body = typeof req.body.body === "string" ? req.body.body.trim() : "";
  if (!body || body.length > 5000) {
    return res.status(400).json({ error: "Escreva entre 1 e 5000 caracteres." });
  }

  const category = req.body.category === undefined ? "reflexao" : req.body.category;
  if (!CATEGORIES.includes(category)) {
    return res.status(400).json({ error: "Escolha uma categoria válida." });
  }
  const bibleReference = clean(req.body.bible_reference);
  if (bibleReference.length > 80 || (bibleReference && !/^[\p{L}\p{N} .,:;\-–—()]+$/u.test(bibleReference))) {
    return res.status(400).json({ error: "Referência bíblica inválida (ex.: Romanos 8:28)." });
  }

  let groupId = null;
  if (req.body.group_id !== undefined && req.body.group_id !== null && req.body.group_id !== "") {
    groupId = parseId(req.body.group_id);
    if (!groupId) return res.status(400).json({ error: "Grupo inválido." });
    const member = await pool.query(
      "SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2",
      [groupId, req.user.id]
    );
    if (!member.rows[0]) return res.status(403).json({ error: "Entre no grupo para publicar nele." });
  }

  const trust = await moderation.getTrust(req.user.id);
  if (trust && trust.posting_blocked) {
    return res.status(403).json({
      error: "Sua conta está bloqueada de postar pela moderação. Você continua podendo assistir e comentar."
    });
  }
  const trusted = !!(trust && trust.trusted); // admin já nasce confiável
  const inserted = await pool.query(
    `INSERT INTO posts (author_id, body, group_id, category, bible_reference, status, pending_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [req.user.id, body, groupId, category, bibleReference || null,
     trusted ? "approved" : "pending", trusted ? null : "initial"]
  );
  const post = await fetchPost(req.user, inserted.rows[0].id);
  res.status(201).json({ post, trust });
}));

// Editar o próprio post (texto, categoria e referência).
router.patch("/posts/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Publicação não encontrada." });
  const found = await pool.query("SELECT author_id FROM posts WHERE id = $1", [id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Publicação não encontrada." });
  if (String(found.rows[0].author_id) !== String(req.user.id)) {
    return res.status(403).json({ error: "Você só pode editar a sua própria publicação." });
  }
  const body = typeof req.body.body === "string" ? req.body.body.trim() : "";
  if (!body || body.length > 5000) {
    return res.status(400).json({ error: "Escreva entre 1 e 5000 caracteres." });
  }
  const category = req.body.category === undefined ? "reflexao" : req.body.category;
  if (!CATEGORIES.includes(category)) {
    return res.status(400).json({ error: "Escolha uma categoria válida." });
  }
  const bibleReference = clean(req.body.bible_reference);
  if (bibleReference.length > 80 || (bibleReference && !/^[\p{L}\p{N} .,:;\-–—()]+$/u.test(bibleReference))) {
    return res.status(400).json({ error: "Referência bíblica inválida (ex.: Romanos 8:28)." });
  }
  await pool.query(
    `UPDATE posts SET body = $2, category = $3, bible_reference = $4, updated_at = NOW()
     WHERE id = $1`,
    [id, body, category, bibleReference || null]);
  res.json({ post: await fetchPost(req.user, id) });
}));

// Excluir de verdade: autor, admin ou moderador do grupo. Some do
// feed/perfil e apaga comentários, curtidas, denúncias, salvos e
// compartilhamentos junto (cascata + limpeza dos itens polimórficos).
router.delete("/posts/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Publicação não encontrada." });
  const found = await pool.query(
    `SELECT p.author_id,
            EXISTS (SELECT 1 FROM group_members gm
                     WHERE gm.group_id = p.group_id AND gm.user_id = $2
                       AND gm.role IN ('owner', 'moderator')) AS group_mod
     FROM posts p WHERE p.id = $1`, [id, req.user.id]);
  const post = found.rows[0];
  if (!post) return res.status(404).json({ error: "Publicação não encontrada." });
  const canDelete = String(post.author_id) === String(req.user.id)
    || req.user.is_admin || post.group_mod;
  if (!canDelete) return res.status(403).json({ error: "Você só pode apagar as suas próprias publicações." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM saved_items WHERE kind = 'post' AND target_id = $1", [id]);
    await client.query("DELETE FROM shares WHERE kind = 'post' AND target_id = $1", [id]);
    await views.deleteViews(client, "post", id);
    await client.query("DELETE FROM posts WHERE id = $1", [id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  res.json({ ok: true });
}));

// Denunciar post de texto: mesma regra de foto/vídeo (1 denúncia
// derruba conta não confiável; confiável precisa de 3).
router.post("/posts/:id/report", reportLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Publicação não encontrada." });
  const details = typeof req.body.details === "string"
    ? req.body.details.trim().slice(0, 500) : null;
  const result = await moderation.reportPost("post", id, req.user.id, req.body.reason, details);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
}));

router.post("/posts/:id/amen", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const post = id && await fetchPost(req.user, id);
  if (!post) return res.status(404).json({ error: "Publicação não encontrada." });

  const removed = await pool.query("DELETE FROM post_amens WHERE post_id = $1 AND user_id = $2", [id, req.user.id]);
  if (removed.rowCount === 0) {
    const inserted = await pool.query(
      `INSERT INTO post_amens (post_id, user_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING post_id`,
      [id, req.user.id]
    );
    if (inserted.rows[0]) {
      await notify({ userId: post.author_id, actorId: req.user.id, type: "amen", postId: id });
    }
  } else {
    await pool.query(
      `DELETE FROM notifications
       WHERE user_id = $1 AND actor_id = $2 AND type = 'amen' AND post_id = $3 AND read_at IS NULL`,
      [post.author_id, req.user.id, id]
    );
  }
  const count = await pool.query("SELECT COUNT(*)::int AS n FROM post_amens WHERE post_id = $1", [id]);
  res.json({ amened: removed.rowCount === 0, count: count.rows[0].n });
}));

// Quem pediu oração pode marcar o pedido como respondido (e desmarcar).
router.post("/posts/:id/answered", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const post = id && await fetchPost(req.user, id);
  if (!post) return res.status(404).json({ error: "Publicação não encontrada." });
  if (!post.is_author) return res.status(403).json({ error: "Só quem publicou pode marcar o pedido como respondido." });
  if (post.category !== "oracao") return res.status(400).json({ error: "Só pedidos de oração podem ser marcados como respondidos." });

  const updated = await pool.query(
    "UPDATE posts SET prayer_answered = NOT prayer_answered, updated_at = NOW() WHERE id = $1 RETURNING prayer_answered",
    [id]
  );
  const answered = updated.rows[0].prayer_answered;
  if (answered) {
    // Avisa quem estava orando junto.
    await pool.query(
      `INSERT INTO notifications (user_id, actor_id, type, post_id)
       SELECT a.user_id, $2, 'prayer_answered', $1 FROM post_amens a
       WHERE a.post_id = $1 AND a.user_id <> $2`,
      [id, req.user.id]
    );
  }
  res.json({ prayer_answered: answered });
}));

// ---------- Comentários ----------

const COMMENT_COLUMNS = `
  c.id, c.body, c.created_at, c.post_id, c.parent_id, c.author_id,
  u.name AS author_name, u.username AS author_username,
  (u.avatar_data IS NOT NULL) AS author_has_avatar,
  (c.author_id = $1 OR $2::boolean OR EXISTS (
     SELECT 1 FROM group_members gm
     WHERE gm.group_id = p.group_id AND gm.user_id = $1 AND gm.role IN ('owner', 'moderator')
  )) AS can_delete`;
const COMMENT_FROM = `FROM comments c JOIN users u ON u.id = c.author_id JOIN posts p ON p.id = c.post_id`;

router.get("/posts/:id/comments", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const post = id && await fetchPost(req.user, id);
  if (!post) return res.status(404).json({ error: "Publicação não encontrada." });
  const result = await pool.query(
    `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM}
     WHERE c.post_id = $3 AND NOT c.hidden
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = c.author_id)
                           OR (b.blocker_id = c.author_id AND b.blocked_id = $1))
     ORDER BY c.id ASC LIMIT 200`,
    [req.user.id, req.user.is_admin, id]
  );
  res.json({ comments: result.rows });
}));

router.post("/posts/:id/comments", writeLimiter, wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const post = id && await fetchPost(req.user, id);
  if (!post) return res.status(404).json({ error: "Publicação não encontrada." });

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
      "SELECT author_id FROM comments WHERE id = $1 AND post_id = $2 AND NOT hidden",
      [parentId, id]);
    if (!parent.rows[0]) return res.status(404).json({ error: "Comentário não encontrado." });
    parentAuthor = parent.rows[0].author_id;
  }
  const inserted = await pool.query(
    "INSERT INTO comments (post_id, author_id, body, parent_id) VALUES ($1, $2, $3, $4) RETURNING id",
    [id, req.user.id, body, parentId]
  );
  const result = await pool.query(
    `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE c.id = $3`,
    [req.user.id, req.user.is_admin, inserted.rows[0].id]
  );
  await notify({ userId: post.author_id, actorId: req.user.id, type: "comment", postId: id });
  if (parentAuthor && String(parentAuthor) !== String(post.author_id)) {
    await notify({ userId: parentAuthor, actorId: req.user.id, type: "comment_reply", postId: id });
  }
  res.status(201).json({ comment: result.rows[0] });
}));

router.delete("/comments/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const result = id && await pool.query(
    `SELECT ${COMMENT_COLUMNS} ${COMMENT_FROM} WHERE c.id = $3`,
    [req.user.id, req.user.is_admin, id]
  );
  const comment = result && result.rows[0];
  if (!comment) return res.status(404).json({ error: "Comentário não encontrado." });
  if (!comment.can_delete) return res.status(403).json({ error: "Você não pode apagar este comentário." });
  await pool.query("DELETE FROM comments WHERE id = $1", [id]);
  res.json({ ok: true });
}));

// ---------- Denúncias ----------

const REASONS = ["spam", "ofensivo", "assedio", "inapropriado", "outro"];

router.post("/reports", reportLimiter, wrap(async (req, res) => {
  const { type, reason } = req.body;
  const targetId = parseId(req.body.id);
  if (!["post", "comment", "user", "group", "message"].includes(type) || !targetId) {
    return res.status(400).json({ error: "Conteúdo inválido." });
  }
  if (!REASONS.includes(reason)) return res.status(400).json({ error: "Escolha um motivo." });
  const details = typeof req.body.details === "string" ? req.body.details.trim().slice(0, 500) : "";

  if (type === "post") {
    if (!(await fetchPost(req.user, targetId))) return res.status(404).json({ error: "Conteúdo não encontrado." });
    await pool.query(
      `INSERT INTO reports (reporter_id, post_id, reason, details) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [req.user.id, targetId, reason, details || null]
    );
  } else if (type === "comment") {
    const found = await pool.query("SELECT 1 FROM comments WHERE id = $1 AND NOT hidden", [targetId]);
    if (!found.rows[0]) return res.status(404).json({ error: "Conteúdo não encontrado." });
    await pool.query(
      `INSERT INTO reports (reporter_id, comment_id, reason, details) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [req.user.id, targetId, reason, details || null]
    );
  } else if (type === "user") {
    if (String(targetId) === String(req.user.id)) {
      return res.status(400).json({ error: "Você não pode denunciar a si mesmo." });
    }
    const found = await pool.query("SELECT 1 FROM users WHERE id = $1", [targetId]);
    if (!found.rows[0]) return res.status(404).json({ error: "Pessoa não encontrada." });
    await pool.query(
      `INSERT INTO reports (reporter_id, reported_user_id, reason, details) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [req.user.id, targetId, reason, details || null]
    );
  } else if (type === "group") {
    const found = await pool.query(
      `SELECT 1 FROM groups WHERE id = $1 AND (visibility = 'public'
         OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = groups.id AND m.user_id = $2))`,
      [targetId, req.user.id]
    );
    if (!found.rows[0]) return res.status(404).json({ error: "Grupo não encontrado." });
    await pool.query(
      `INSERT INTO reports (reporter_id, group_id, reason, details) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [req.user.id, targetId, reason, details || null]
    );
  } else {
    // Mensagem: só quem participou da conversa pode denunciar.
    const found = await pool.query(
      `SELECT 1 FROM messages WHERE id = $1 AND NOT hidden
         AND (sender_id = $2 OR recipient_id = $2)`,
      [targetId, req.user.id]
    );
    if (!found.rows[0]) return res.status(404).json({ error: "Mensagem não encontrada." });
    await pool.query(
      `INSERT INTO reports (reporter_id, message_id, reason, details) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [req.user.id, targetId, reason, details || null]
    );
  }
  res.status(201).json({ ok: true });
}));

module.exports = router;
