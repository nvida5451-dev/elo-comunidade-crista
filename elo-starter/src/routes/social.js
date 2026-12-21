const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap } = require("../lib/http");
const { notify } = require("../lib/notify");

const router = express.Router();
router.use("/notifications", requireAuth, attachUser);
router.use("/conversations", requireAuth, attachUser);

const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

const messageLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Você está enviando mensagens rápido demais. Aguarde alguns minutos." }
});

// ---------- Notificações ----------

router.get("/notifications", wrap(async (req, res) => {
  const result = await pool.query(
    `SELECT n.id, n.type, n.post_id, n.photo_id, n.reel_id, n.group_id,
            n.read_at, n.created_at,
            a.name AS actor_name, a.username AS actor_username,
            (a.avatar_data IS NOT NULL) AS actor_has_avatar,
            p.category AS post_category, LEFT(p.body, 120) AS post_snippet,
            COALESCE(p.rejection_reason, ph.rejection_reason, r.rejection_reason) AS rejection_reason,
            g.name AS group_name
     FROM notifications n
     LEFT JOIN users a ON a.id = n.actor_id
     LEFT JOIN posts p ON p.id = n.post_id
     LEFT JOIN photo_posts ph ON ph.id = n.photo_id
     LEFT JOIN reels r ON r.id = n.reel_id
     LEFT JOIN groups g ON g.id = n.group_id
     WHERE n.user_id = $1
     ORDER BY n.id DESC LIMIT 50`,
    [req.user.id]
  );
  const unread = await pool.query(
    "SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL",
    [req.user.id]
  );
  const unreadMessages = await pool.query(
    "SELECT COUNT(*)::int AS n FROM messages WHERE recipient_id = $1 AND read_at IS NULL AND NOT hidden",
    [req.user.id]
  );
  res.json({
    notifications: result.rows,
    unread: unread.rows[0].n,
    unread_messages: unreadMessages.rows[0].n
  });
}));

router.post("/notifications/read", wrap(async (req, res) => {
  await pool.query(
    "UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL",
    [req.user.id]
  );
  res.json({ ok: true });
}));

// ---------- Mensagens diretas ----------
// Qualquer usuário pode iniciar conversa (v0.5.0). Proteções que
// continuam: bloqueio impede mensagem, denúncia de mensagem existe,
// conta suspensa não recebe, e a videochamada segue só com follow
// mútuo (regra da rota de chamadas).

async function findOther(username) {
  if (!USERNAME_RE.test(username)) return null;
  const result = await pool.query(
    `SELECT id, name, username, city, state, church_name, (avatar_data IS NOT NULL) AS has_avatar,
            (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
     FROM users WHERE username = $1`,
    [username]
  );
  return result.rows[0] || null;
}

async function relationship(meId, otherId) {
  const result = await pool.query(
    `SELECT
       EXISTS (SELECT 1 FROM follows WHERE follower_id = $1 AND followed_id = $2) AS i_follow,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = $2 AND followed_id = $1) AS follows_me,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $1 AND blocked_id = $2) AS i_blocked,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $2 AND blocked_id = $1) AS blocked_me`,
    [meId, otherId]
  );
  const r = result.rows[0];
  r.mutual = r.i_follow && r.follows_me;
  r.can_send = !r.i_blocked && !r.blocked_me;
  return r;
}

router.get("/conversations", wrap(async (req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.name, u.username, (u.avatar_data IS NOT NULL) AS has_avatar,
            last.body AS last_body, last.created_at AS last_at,
            (last.sender_id = $1) AS last_mine,
            (SELECT COUNT(*) FROM messages m
              WHERE m.sender_id = u.id AND m.recipient_id = $1
                AND m.read_at IS NULL AND NOT m.hidden)::int AS unread
     FROM users u
     JOIN LATERAL (
       SELECT body, created_at, sender_id FROM messages
       WHERE NOT hidden AND ((sender_id = $1 AND recipient_id = u.id)
                          OR (sender_id = u.id AND recipient_id = $1))
       ORDER BY id DESC LIMIT 1
     ) last ON TRUE
     WHERE u.id <> $1
       AND NOT EXISTS (SELECT 1 FROM blocks b
                        WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                           OR (b.blocker_id = u.id AND b.blocked_id = $1))
     ORDER BY last.created_at DESC LIMIT 50`,
    [req.user.id]
  );
  res.json({ conversations: result.rows });
}));

router.get("/conversations/:username", wrap(async (req, res) => {
  const other = await findOther(String(req.params.username).toLowerCase());
  if (!other || String(other.id) === String(req.user.id)) {
    return res.status(404).json({ error: "Pessoa não encontrada." });
  }
  const rel = await relationship(req.user.id, other.id);
  if (rel.i_blocked || rel.blocked_me) {
    return res.status(404).json({ error: "Pessoa não encontrada." });
  }

  const result = await pool.query(
    `SELECT id, body, created_at, read_at, (sender_id = $1) AS mine
     FROM messages
     WHERE NOT hidden AND ((sender_id = $1 AND recipient_id = $2)
                        OR (sender_id = $2 AND recipient_id = $1))
     ORDER BY id DESC LIMIT 100`,
    [req.user.id, other.id]
  );

  // Abrir a conversa marca como lidas as mensagens recebidas dela.
  await pool.query(
    `UPDATE messages SET read_at = NOW()
     WHERE sender_id = $2 AND recipient_id = $1 AND read_at IS NULL`,
    [req.user.id, other.id]
  );
  await pool.query(
    `UPDATE notifications SET read_at = NOW()
     WHERE user_id = $1 AND actor_id = $2 AND type = 'message' AND read_at IS NULL`,
    [req.user.id, other.id]
  );

  res.json({
    user: { id: other.id, name: other.name, username: other.username, has_avatar: other.has_avatar },
    mutual: rel.mutual,
    can_send: rel.can_send && !other.suspended,
    messages: result.rows.reverse()
  });
}));

router.post("/conversations/:username/messages", messageLimiter, wrap(async (req, res) => {
  const other = await findOther(String(req.params.username).toLowerCase());
  if (!other || String(other.id) === String(req.user.id)) {
    return res.status(404).json({ error: "Pessoa não encontrada." });
  }
  const body = typeof req.body.body === "string" ? req.body.body.trim() : "";
  if (!body || body.length > 2000) {
    return res.status(400).json({ error: "Escreva entre 1 e 2000 caracteres." });
  }
  const rel = await relationship(req.user.id, other.id);
  if (rel.i_blocked || rel.blocked_me) {
    return res.status(403).json({ error: "Não é possível enviar mensagem para esta pessoa." });
  }
  if (other.suspended) {
    return res.status(403).json({ error: "Esta conta está suspensa no momento." });
  }

  const inserted = await pool.query(
    `INSERT INTO messages (sender_id, recipient_id, body) VALUES ($1, $2, $3)
     RETURNING id, body, created_at`,
    [req.user.id, other.id, body]
  );
  await notify({
    userId: other.id,
    actorId: req.user.id,
    type: "message",
    messageId: inserted.rows[0].id
  });
  res.status(201).json({ message: { ...inserted.rows[0], mine: true } });
}));

module.exports = router;
