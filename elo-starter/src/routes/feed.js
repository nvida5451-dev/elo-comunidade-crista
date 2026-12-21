const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");
const { notify } = require("../lib/notify");
const views = require("../lib/views");

// Feed unificado do ELO (v0.5.0): post de texto, foto e vídeo na mesma
// linha do tempo, em ordem cronológica, com compartilhamentos (repost),
// salvar post e busca de posts. Paginação por cursor
// (created_at + kind + id): rolar carrega mais sem repetir.
const router = express.Router();
router.use("/feed", requireAuth, attachUser);
router.use("/saved", requireAuth, attachUser);
router.use("/items", requireAuth, attachUser);
router.use("/search", requireAuth, attachUser);

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas ações seguidas. Aguarde um pouco." }
});

const KINDS = ["post", "photo", "reel"];
const TABLES = { post: "posts", photo: "photo_posts", reel: "reels" };

// Quem eu bloqueei / me bloqueou / silenciei não aparece no meu feed
// (post meu sempre aparece para mim).
const HIDDEN_AUTHOR = (authorExpr) => `
  NOT EXISTS (SELECT 1 FROM blocks b
               WHERE (b.blocker_id = $1 AND b.blocked_id = ${authorExpr})
                  OR (b.blocker_id = ${authorExpr} AND b.blocked_id = $1))
  AND (${authorExpr} = $1 OR NOT EXISTS (
    SELECT 1 FROM mutes m WHERE m.muter_id = $1 AND m.muted_id = ${authorExpr}))`;

function escapeLike(text) {
  return text.replace(/[\\%_]/g, "\\$&");
}

// ---------- detalhes de cada tipo (para montar os cartões) ----------

async function fetchDetails(user, refs) {
  const byKind = { post: [], photo: [], reel: [] };
  refs.forEach((r) => byKind[r.kind].push(r.id));
  const details = new Map();
  const key = (kind, id) => kind + ":" + id;

  if (byKind.post.length) {
    const r = await pool.query(
      `SELECT p.id, p.body, p.created_at, p.group_id, p.author_id, p.category,
              p.bible_reference, p.prayer_answered, p.status, p.rejection_reason,
              g.name AS group_name, (p.author_id = $1) AS mine,
              u.name AS author_name, u.username AS author_username,
              u.is_verified AS author_is_verified,
              (u.avatar_data IS NOT NULL) AS author_has_avatar,
              (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id AND NOT c.hidden)::int AS comment_count,
              (SELECT COUNT(*) FROM post_amens a WHERE a.post_id = p.id)::int AS amen_count,
              EXISTS (SELECT 1 FROM post_amens a WHERE a.post_id = p.id AND a.user_id = $1) AS amened,
              EXISTS (SELECT 1 FROM saved_items s WHERE s.user_id = $1 AND s.kind = 'post' AND s.target_id = p.id) AS saved,
              EXISTS (SELECT 1 FROM shares s WHERE s.user_id = $1 AND s.kind = 'post' AND s.target_id = p.id) AS shared,
              (SELECT COUNT(*) FROM shares s WHERE s.kind = 'post' AND s.target_id = p.id)::int AS share_count,
              ${views.viewCountSelect("post", "p.id")},
              (p.author_id = $1 OR $2::boolean) AS can_delete
       FROM posts p JOIN users u ON u.id = p.author_id
       LEFT JOIN groups g ON g.id = p.group_id
       WHERE p.id = ANY($3::bigint[])`,
      [user.id, user.is_admin, byKind.post]);
    r.rows.forEach((row) => details.set(key("post", row.id), row));
  }
  if (byKind.photo.length) {
    const r = await pool.query(
      `SELECT p.id, p.author_id, p.caption, p.status, p.created_at, p.rejection_reason,
              p.pending_reason, p.report_count, (p.author_id = $1) AS mine,
              u.name AS author_name, u.username AS author_username,
              u.is_verified AS author_is_verified, u.is_commercial AS author_is_commercial,
              (u.avatar_data IS NOT NULL) AS author_has_avatar,
              (SELECT COUNT(*) FROM photo_likes l WHERE l.photo_id = p.id)::int AS likes,
              EXISTS (SELECT 1 FROM photo_likes l WHERE l.photo_id = p.id AND l.user_id = $1) AS liked,
              (SELECT COUNT(*) FROM photo_comments c WHERE c.photo_id = p.id)::int AS comments,
              EXISTS (SELECT 1 FROM saved_items s WHERE s.user_id = $1 AND s.kind = 'photo' AND s.target_id = p.id) AS saved,
              EXISTS (SELECT 1 FROM shares s WHERE s.user_id = $1 AND s.kind = 'photo' AND s.target_id = p.id) AS shared,
              (SELECT COUNT(*) FROM shares s WHERE s.kind = 'photo' AND s.target_id = p.id)::int AS share_count,
              ${views.viewCountSelect("photo", "p.id")}
       FROM photo_posts p JOIN users u ON u.id = p.author_id
       WHERE p.id = ANY($2::bigint[])`,
      [user.id, byKind.photo]);
    r.rows.forEach((row) => details.set(key("photo", row.id), row));
  }
  if (byKind.reel.length) {
    const r = await pool.query(
      `SELECT r.id, r.author_id, r.category, r.caption, r.status, r.created_at,
              r.duration_seconds, r.rejection_reason, r.pending_reason, r.report_count,
              (r.author_id = $1) AS mine,
              u.name AS author_name, u.username AS author_username,
              u.is_verified AS author_is_verified, u.is_commercial AS author_is_commercial,
              (u.avatar_data IS NOT NULL) AS author_has_avatar,
              (SELECT COUNT(*) FROM reel_likes l WHERE l.reel_id = r.id)::int AS likes,
              EXISTS (SELECT 1 FROM reel_likes l WHERE l.reel_id = r.id AND l.user_id = $1) AS liked,
              (SELECT COUNT(*) FROM reel_comments c WHERE c.reel_id = r.id)::int AS comments,
              EXISTS (SELECT 1 FROM saved_items s WHERE s.user_id = $1 AND s.kind = 'reel' AND s.target_id = r.id) AS saved,
              EXISTS (SELECT 1 FROM shares s WHERE s.user_id = $1 AND s.kind = 'reel' AND s.target_id = r.id) AS shared,
              (SELECT COUNT(*) FROM shares s WHERE s.kind = 'reel' AND s.target_id = r.id)::int AS share_count,
              ${views.viewCountSelect("reel", "r.id")}
       FROM reels r JOIN users u ON u.id = r.author_id
       WHERE r.id = ANY($2::bigint[])`,
      [user.id, byKind.reel]);
    r.rows.forEach((row) => details.set(key("reel", row.id), row));
  }
  return refs
    .map((ref) => {
      const detail = details.get(key(ref.kind, ref.id));
      if (!detail) return null;
      // Views: só o autor e o admin veem o número (nem vai na API
      // para os outros usuários).
      views.stripViews(user, detail);
      return {
        kind: ref.kind,
        feed_created_at: ref.created_at,
        share_id: ref.share_id || null,
        shared_by: ref.shared_by_name ? {
          name: ref.shared_by_name, username: ref.shared_by_username,
          has_avatar: !!ref.shared_by_has_avatar, mine: !!ref.shared_by_me
        } : null,
        ...detail
      };
    })
    .filter(Boolean);
}

// ---------- feed cronológico com cursor ----------

const PAGE = 15;

function parseCursor(raw) {
  if (!raw) return null;
  try {
    const c = JSON.parse(Buffer.from(String(raw), "base64url").toString("utf8"));
    if (!c.t || !KINDS.concat(["share"]).includes(c.k) || !parseId(c.i)) return undefined;
    return c;
  } catch { return undefined; }
}
function makeCursor(ref) {
  return Buffer.from(JSON.stringify({
    t: new Date(ref.created_at).toISOString(), k: ref.cursor_kind, i: String(ref.cursor_id)
  })).toString("base64url");
}

router.get("/feed", wrap(async (req, res) => {
  const cursor = parseCursor(req.query.before);
  if (cursor === undefined) return res.status(400).json({ error: "Cursor inválido." });
  const author = typeof req.query.author === "string" ? req.query.author.toLowerCase() : "";
  const category = typeof req.query.category === "string" ? req.query.category : "";
  const scope = req.query.scope === "following" ? "following" : "all";
  if (author && !/^[a-z0-9_]{3,30}$/.test(author)) {
    return res.status(400).json({ error: "Usuário inválido." });
  }
  // Cada consulta tem seus próprios parâmetros (não compartilhar o
  // array entre consultas: os placeholders mudam de uma para outra).
  function run(build) {
    const params = [req.user.id];
    const p = (v) => { params.push(v); return "$" + params.length; };
    const ctx = {
      p,
      cursorCond: (tsExpr, kind, idExpr) => cursor
        ? `AND (${tsExpr}, '${kind}', ${idExpr}) < (${p(cursor.t)}::timestamptz, ${p(cursor.k)}::text, ${p(cursor.i)}::bigint)`
        : "",
      authorCond: (authorExpr) => author
        ? `AND u.username = ${p(author)}`
        : scope === "following"
          ? `AND (${authorExpr} = $1 OR ${authorExpr} IN (SELECT followed_id FROM follows WHERE follower_id = $1))`
          : "",
      muteBlock: (authorExpr) => author
        ? `AND NOT EXISTS (SELECT 1 FROM blocks b
                            WHERE (b.blocker_id = $1 AND b.blocked_id = ${authorExpr})
                               OR (b.blocker_id = ${authorExpr} AND b.blocked_id = $1))`
        : "AND " + HIDDEN_AUTHOR(authorExpr)
    };
    return pool.query(build(ctx), params);
  }

  const queries = [];
  // Posts de texto aprovados (grupo privado só para membros).
  queries.push(run((c) => `
    SELECT 'post' AS kind, p.id, p.created_at, NULL::bigint AS share_id,
           NULL::text AS shared_by_name, NULL::text AS shared_by_username,
           FALSE AS shared_by_has_avatar, FALSE AS shared_by_me,
           'post' AS cursor_kind, p.id AS cursor_id
    FROM posts p JOIN users u ON u.id = p.author_id
    LEFT JOIN groups g ON g.id = p.group_id
    WHERE p.status = 'approved' AND NOT p.hidden
      AND (p.group_id IS NULL OR g.visibility = 'public' OR EXISTS (
        SELECT 1 FROM group_members gm WHERE gm.group_id = p.group_id AND gm.user_id = $1))
      ${author ? "" : "AND (p.group_id IS NULL OR EXISTS (SELECT 1 FROM group_members gm2 WHERE gm2.group_id = p.group_id AND gm2.user_id = $1))"}
      ${category ? `AND p.category = ${c.p(category)}` : ""}
      ${c.authorCond("p.author_id")} ${c.muteBlock("p.author_id")}
      ${c.cursorCond("p.created_at", "post", "p.id")}
    ORDER BY p.created_at DESC, p.id DESC LIMIT ${PAGE + 1}`));
  if (!category) {
    queries.push(run((c) => `
      SELECT 'photo' AS kind, p.id, p.created_at, NULL::bigint AS share_id,
             NULL::text AS shared_by_name, NULL::text AS shared_by_username,
             FALSE AS shared_by_has_avatar, FALSE AS shared_by_me,
             'photo' AS cursor_kind, p.id AS cursor_id
      FROM photo_posts p JOIN users u ON u.id = p.author_id
      WHERE p.status = 'approved'
        ${c.authorCond("p.author_id")} ${c.muteBlock("p.author_id")}
        ${c.cursorCond("p.created_at", "photo", "p.id")}
      ORDER BY p.created_at DESC, p.id DESC LIMIT ${PAGE + 1}`));
    queries.push(run((c) => `
      SELECT 'reel' AS kind, r.id, r.created_at, NULL::bigint AS share_id,
             NULL::text AS shared_by_name, NULL::text AS shared_by_username,
             FALSE AS shared_by_has_avatar, FALSE AS shared_by_me,
             'reel' AS cursor_kind, r.id AS cursor_id
      FROM reels r JOIN users u ON u.id = r.author_id
      WHERE r.status = 'approved'
        ${c.authorCond("r.author_id")} ${c.muteBlock("r.author_id")}
        ${c.cursorCond("r.created_at", "reel", "r.id")}
      ORDER BY r.created_at DESC, r.id DESC LIMIT ${PAGE + 1}`));
    // Compartilhamentos (não no perfil: lá ficam os posts da pessoa).
    if (!author) {
      queries.push(run((c) => `
        SELECT s.kind, s.target_id AS id, s.created_at, s.id AS share_id,
               su.name AS shared_by_name, su.username AS shared_by_username,
               (su.avatar_data IS NOT NULL) AS shared_by_has_avatar,
               (s.user_id = $1) AS shared_by_me,
               'share' AS cursor_kind, s.id AS cursor_id
        FROM shares s JOIN users su ON su.id = s.user_id
        WHERE (
            (s.kind = 'post' AND EXISTS (SELECT 1 FROM posts x WHERE x.id = s.target_id AND x.status = 'approved' AND NOT x.hidden AND x.group_id IS NULL))
         OR (s.kind = 'photo' AND EXISTS (SELECT 1 FROM photo_posts x WHERE x.id = s.target_id AND x.status = 'approved'))
         OR (s.kind = 'reel' AND EXISTS (SELECT 1 FROM reels x WHERE x.id = s.target_id AND x.status = 'approved'))
          )
          ${scope === "following"
            ? "AND (s.user_id = $1 OR s.user_id IN (SELECT followed_id FROM follows WHERE follower_id = $1))"
            : ""}
          AND ${HIDDEN_AUTHOR("s.user_id")}
          ${c.cursorCond("s.created_at", "share", "s.id")}
        ORDER BY s.created_at DESC, s.id DESC LIMIT ${PAGE + 1}`));
    }
  }

  const results = await Promise.all(queries);
  const refs = results.flatMap((r) => r.rows)
    .sort((a, b) => (new Date(b.created_at) - new Date(a.created_at))
      || String(b.cursor_kind).localeCompare(String(a.cursor_kind))
      || (BigInt(b.cursor_id) > BigInt(a.cursor_id) ? 1 : -1));
  const page = refs.slice(0, PAGE);
  const items = await fetchDetails(req.user, page);
  res.json({
    items,
    has_more: refs.length > PAGE,
    next_cursor: refs.length > PAGE && page.length ? makeCursor(page[page.length - 1]) : null
  });
}));

// ---------- visualizações (views) ----------

const viewLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 600, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Muitas ações seguidas. Aguarde um pouco." }
});

// O app manda em lote os posts que apareceram na tela (visíveis por
// um instante). Conta pessoa única; a view do próprio autor não
// conta; post não aprovado/bloqueado é ignorado em silêncio.
router.post("/items/views", viewLimiter, wrap(async (req, res) => {
  const recorded = await views.recordViews(req.user, req.body && req.body.items);
  res.json({ ok: true, recorded });
}));

// ---------- salvar / compartilhar ----------

async function visibleTarget(user, kind, id) {
  const table = TABLES[kind];
  const extra = kind === "post" ? "AND NOT hidden AND group_id IS NULL" : "";
  const r = await pool.query(
    `SELECT author_id FROM ${table} WHERE id = $1 AND status = 'approved' ${extra}`, [id]);
  const row = r.rows[0];
  if (!row) return null;
  if (String(row.author_id) !== String(user.id)) {
    const blocked = await pool.query(
      `SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2)
                                  OR (blocker_id = $2 AND blocked_id = $1)`,
      [user.id, row.author_id]);
    if (blocked.rows[0]) return null;
  }
  return row;
}

router.post("/items/:kind/:id/save", limiter, wrap(async (req, res) => {
  const kind = req.params.kind;
  const id = parseId(req.params.id);
  if (!KINDS.includes(kind) || !id) return res.status(400).json({ error: "Post inválido." });
  if (!(await visibleTarget(req.user, kind, id))) {
    return res.status(404).json({ error: "Post não encontrado." });
  }
  const deleted = await pool.query(
    "DELETE FROM saved_items WHERE user_id = $1 AND kind = $2 AND target_id = $3 RETURNING target_id",
    [req.user.id, kind, id]);
  let saved = false;
  if (!deleted.rows[0]) {
    await pool.query(
      "INSERT INTO saved_items (user_id, kind, target_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [req.user.id, kind, id]);
    saved = true;
  }
  res.json({ saved });
}));

router.post("/items/:kind/:id/share", limiter, wrap(async (req, res) => {
  const kind = req.params.kind;
  const id = parseId(req.params.id);
  if (!KINDS.includes(kind) || !id) return res.status(400).json({ error: "Post inválido." });
  const target = await visibleTarget(req.user, kind, id);
  if (!target) return res.status(404).json({ error: "Post não encontrado." });
  const deleted = await pool.query(
    "DELETE FROM shares WHERE user_id = $1 AND kind = $2 AND target_id = $3 RETURNING id",
    [req.user.id, kind, id]);
  let shared = false;
  if (!deleted.rows[0]) {
    await pool.query(
      "INSERT INTO shares (user_id, kind, target_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
      [req.user.id, kind, id]);
    shared = true;
    await notify({
      userId: target.author_id, actorId: req.user.id, type: "share",
      postId: kind === "post" ? id : null,
      photoId: kind === "photo" ? id : null,
      reelId: kind === "reel" ? id : null
    });
  }
  const count = await pool.query(
    "SELECT COUNT(*)::int AS n FROM shares WHERE kind = $1 AND target_id = $2", [kind, id]);
  res.json({ shared, share_count: count.rows[0].n });
}));

// Meus salvos (só os que ainda existem e estão aprovados).
router.get("/saved", wrap(async (req, res) => {
  const r = await pool.query(
    `SELECT s.kind, s.target_id AS id, s.created_at, NULL::bigint AS share_id,
            NULL::text AS shared_by_name, NULL::text AS shared_by_username,
            FALSE AS shared_by_has_avatar, FALSE AS shared_by_me
     FROM saved_items s
     WHERE s.user_id = $1 AND (
         (s.kind = 'post' AND EXISTS (SELECT 1 FROM posts x WHERE x.id = s.target_id AND x.status = 'approved' AND NOT x.hidden))
      OR (s.kind = 'photo' AND EXISTS (SELECT 1 FROM photo_posts x WHERE x.id = s.target_id AND x.status = 'approved'))
      OR (s.kind = 'reel' AND EXISTS (SELECT 1 FROM reels x WHERE x.id = s.target_id AND x.status = 'approved'))
       )
     ORDER BY s.created_at DESC LIMIT 50`, [req.user.id]);
  res.json({ items: await fetchDetails(req.user, r.rows) });
}));

// ---------- busca de posts ----------

router.get("/search/posts", wrap(async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  if (q.length < 2) return res.json({ items: [] });
  const like = "%" + escapeLike(q.replace(/^#/, "")) + "%";
  const [posts, photos, reels] = await Promise.all([
    pool.query(
      `SELECT 'post' AS kind, p.id, p.created_at FROM posts p
       WHERE p.status = 'approved' AND NOT p.hidden AND p.group_id IS NULL
         AND (p.body ILIKE $2 OR p.bible_reference ILIKE $2)
         AND ${HIDDEN_AUTHOR("p.author_id")}
       ORDER BY p.id DESC LIMIT 20`, [req.user.id, like]),
    pool.query(
      `SELECT 'photo' AS kind, p.id, p.created_at FROM photo_posts p
       WHERE p.status = 'approved' AND p.caption ILIKE $2
         AND ${HIDDEN_AUTHOR("p.author_id")}
       ORDER BY p.id DESC LIMIT 20`, [req.user.id, like]),
    pool.query(
      `SELECT 'reel' AS kind, r.id, r.created_at FROM reels r
       WHERE r.status = 'approved' AND r.caption ILIKE $2
         AND ${HIDDEN_AUTHOR("r.author_id")}
       ORDER BY r.id DESC LIMIT 20`, [req.user.id, like])
  ]);
  const refs = [...posts.rows, ...photos.rows, ...reels.rows]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 30)
    .map((r) => ({ ...r, share_id: null }));
  res.json({ items: await fetchDetails(req.user, refs) });
}));

module.exports = router;
module.exports.fetchDetails = fetchDetails;
