const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap } = require("../lib/http");
const { validateProfile, validatePassword, clean } = require("../lib/validation");
const { notify } = require("../lib/notify");
const views = require("../lib/views");

const NOT_BLOCKED = `NOT EXISTS (SELECT 1 FROM blocks b
  WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
     OR (b.blocker_id = u.id AND b.blocked_id = $1))`;
const NOT_SUSPENDED = `(u.suspended_until IS NULL OR u.suspended_until <= NOW())`;

const router = express.Router();
router.use("/users", requireAuth, attachUser);
router.use("/me", requireAuth, attachUser);

function escapeLike(text) {
  return text.replace(/[\\%_]/g, "\\$&");
}

const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

// Busca de pessoas. Sem texto, mostra quem entrou por último.
router.get("/users", wrap(async (req, res) => {
  const params = [req.user.id];
  let filter = "";
  const q = typeof req.query.q === "string" ? clean(req.query.q).slice(0, 60) : "";
  if (q) {
    if (q.length < 2) return res.json({ users: [] });
    params.push(`%${escapeLike(q.replace(/^@/, ""))}%`);
    filter = `AND (u.username ILIKE $2 OR u.name ILIKE $2 OR u.city ILIKE $2 OR u.church_name ILIKE $2)`;
  }
  const result = await pool.query(
    `SELECT u.id, u.name, u.username, u.city, u.state, u.church_name,
            (u.avatar_data IS NOT NULL) AS has_avatar,
            EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = $1 AND f.followed_id = u.id) AS is_following,
            EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.followed_id = $1) AS follows_me
     FROM users u WHERE u.id <> $1 AND ${NOT_BLOCKED} AND ${NOT_SUSPENDED} ${filter}
     ORDER BY ${q ? "u.name" : "u.id DESC"} LIMIT 30`,
    params
  );
  res.json({ users: result.rows });
}));

router.get("/users/:username", wrap(async (req, res) => {
  const username = String(req.params.username).toLowerCase();
  if (!USERNAME_RE.test(username)) return res.status(404).json({ error: "Pessoa não encontrada." });
  const result = await pool.query(
    `SELECT u.id, u.name, u.username, u.bio, u.city, u.state, u.church_name, u.created_at,
       (u.avatar_data IS NOT NULL) AS has_avatar,
       (u.cover_data IS NOT NULL) AS has_cover,
       u.is_verified, u.is_commercial,
       EXISTS (SELECT 1 FROM mutes WHERE muter_id = $2 AND muted_id = u.id) AS is_muted,
       (SELECT COUNT(*) FROM follows WHERE followed_id = u.id)::int AS followers,
       (SELECT COUNT(*) FROM follows WHERE follower_id = u.id)::int AS following,
       ((SELECT COUNT(*) FROM posts WHERE author_id = u.id AND NOT hidden AND status = 'approved')
        + (SELECT COUNT(*) FROM photo_posts WHERE author_id = u.id AND status = 'approved')
        + (SELECT COUNT(*) FROM reels WHERE author_id = u.id AND status = 'approved'))::int AS posts,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = $2 AND followed_id = u.id) AS is_following,
       EXISTS (SELECT 1 FROM follows WHERE follower_id = u.id AND followed_id = $2) AS follows_me,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = $2 AND blocked_id = u.id) AS is_blocked,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = u.id AND blocked_id = $2) AS blocked_me,
       (u.suspended_until IS NOT NULL AND u.suspended_until > NOW()) AS suspended
     FROM users u WHERE u.username = $1`,
    [username, req.user.id]
  );
  const user = result.rows[0];
  if (!user) return res.status(404).json({ error: "Pessoa não encontrada." });
  user.is_me = String(user.id) === String(req.user.id);
  // Quem bloqueou (ou foi bloqueado) não vê o perfil do outro.
  if (!user.is_me && (user.is_blocked || user.blocked_me)) {
    // ...exceto para poder desbloquear: devolvemos só o básico nesse caso.
    if (!user.is_blocked) return res.status(404).json({ error: "Pessoa não encontrada." });
    return res.json({ user: {
      id: user.id, name: user.name, username: user.username, is_me: false,
      is_blocked: true, is_following: false, follows_me: false, can_message: false,
      followers: 0, following: 0, posts: 0
    } });
  }
  user.can_message = !user.is_me && !user.suspended; // DM liberada entre usuários (bloqueio continua valendo)
  delete user.blocked_me;
  // Total de visualizações dos posts: só o dono do perfil e o admin.
  if (user.is_me || req.user.is_admin) {
    user.total_views = await views.authorTotalViews(user.id);
  }
  res.json({ user });
}));

// Seguidores / seguindo de uma pessoa. Mesmas regras do perfil:
// bloqueado não vê nem aparece; conta suspensa fica fora da lista.
async function listFollows(req, res, kind) {
  const username = String(req.params.username).toLowerCase();
  if (!USERNAME_RE.test(username)) return res.status(404).json({ error: "Pessoa não encontrada." });
  const target = await pool.query(
    `SELECT u.id,
            (u.suspended_until IS NOT NULL AND u.suspended_until > NOW()) AS suspended,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = u.id)
                        OR (b.blocker_id = u.id AND b.blocked_id = $2)) AS blocked
     FROM users u WHERE u.username = $1`,
    [username, req.user.id]
  );
  const person = target.rows[0];
  const isMe = person && String(person.id) === String(req.user.id);
  if (!person || (!isMe && (person.blocked || person.suspended))) {
    return res.status(404).json({ error: "Pessoa não encontrada." });
  }
  const join = kind === "followers"
    ? "f.follower_id = u.id AND f.followed_id = $2"
    : "f.followed_id = u.id AND f.follower_id = $2";
  const result = await pool.query(
    `SELECT u.id, u.name, u.username, u.city, u.state, u.church_name,
            (u.avatar_data IS NOT NULL) AS has_avatar,
            (u.id = $1) AS is_me,
            EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = $1 AND x.followed_id = u.id) AS is_following,
            EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = u.id AND x.followed_id = $1) AS follows_me
     FROM follows f
     JOIN users u ON ${join}
     WHERE ${NOT_BLOCKED} AND ${NOT_SUSPENDED}
     ORDER BY f.created_at DESC, u.name ASC
     LIMIT 100`,
    [req.user.id, person.id]
  );
  res.json({ users: result.rows });
}
router.get("/users/:username/followers", wrap((req, res) => listFollows(req, res, "followers")));
router.get("/users/:username/following", wrap((req, res) => listFollows(req, res, "following")));

router.post("/users/:username/follow", wrap(async (req, res) => {
  const target = await pool.query(
    `SELECT id, (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
     FROM users WHERE username = $1`,
    [String(req.params.username).toLowerCase()]
  );
  if (!target.rows[0]) return res.status(404).json({ error: "Pessoa não encontrada." });
  if (String(target.rows[0].id) === String(req.user.id)) {
    return res.status(400).json({ error: "Você não pode seguir a si mesmo." });
  }
  if (target.rows[0].suspended) return res.status(403).json({ error: "Esta conta está suspensa no momento." });
  const blocked = await pool.query(
    `SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2)
                                OR (blocker_id = $2 AND blocked_id = $1)`,
    [req.user.id, target.rows[0].id]
  );
  if (blocked.rows[0]) return res.status(403).json({ error: "Não é possível seguir esta pessoa." });
  const inserted = await pool.query(
    `INSERT INTO follows (follower_id, followed_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING RETURNING follower_id`,
    [req.user.id, target.rows[0].id]
  );
  if (inserted.rows[0]) {
    await notify({ userId: target.rows[0].id, actorId: req.user.id, type: "follow" });
  }
  res.json({ ok: true });
}));

// Bloquear: some com a pessoa da sua vista (e você da dela), desfaz os
// follows dos dois lados e impede mensagens diretas.
router.post("/users/:username/block", wrap(async (req, res) => {
  const target = await pool.query("SELECT id FROM users WHERE username = $1", [String(req.params.username).toLowerCase()]);
  if (!target.rows[0]) return res.status(404).json({ error: "Pessoa não encontrada." });
  if (String(target.rows[0].id) === String(req.user.id)) {
    return res.status(400).json({ error: "Você não pode bloquear a si mesmo." });
  }
  await pool.query(
    "INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [req.user.id, target.rows[0].id]
  );
  await pool.query(
    `DELETE FROM follows WHERE (follower_id = $1 AND followed_id = $2)
                              OR (follower_id = $2 AND followed_id = $1)`,
    [req.user.id, target.rows[0].id]
  );
  res.json({ ok: true });
}));

router.delete("/users/:username/block", wrap(async (req, res) => {
  await pool.query(
    `DELETE FROM blocks WHERE blocker_id = $1
     AND blocked_id = (SELECT id FROM users WHERE username = $2)`,
    [req.user.id, String(req.params.username).toLowerCase()]
  );
  res.json({ ok: true });
}));

// Silenciar: paro de ver posts/stories da pessoa, sem bloquear.
router.post("/users/:username/mute", wrap(async (req, res) => {
  const target = await pool.query("SELECT id FROM users WHERE username = $1", [String(req.params.username).toLowerCase()]);
  if (!target.rows[0]) return res.status(404).json({ error: "Pessoa não encontrada." });
  if (String(target.rows[0].id) === String(req.user.id)) {
    return res.status(400).json({ error: "Você não pode silenciar a si mesmo." });
  }
  await pool.query(
    "INSERT INTO mutes (muter_id, muted_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [req.user.id, target.rows[0].id]);
  res.json({ ok: true, is_muted: true });
}));

router.delete("/users/:username/mute", wrap(async (req, res) => {
  await pool.query(
    `DELETE FROM mutes WHERE muter_id = $1
     AND muted_id = (SELECT id FROM users WHERE username = $2)`,
    [req.user.id, String(req.params.username).toLowerCase()]);
  res.json({ ok: true, is_muted: false });
}));

router.get("/me/mutes", wrap(async (req, res) => {
  const result = await pool.query(
    `SELECT u.id, u.name, u.username, (u.avatar_data IS NOT NULL) AS has_avatar
     FROM mutes m JOIN users u ON u.id = m.muted_id
     WHERE m.muter_id = $1 ORDER BY m.created_at DESC LIMIT 100`, [req.user.id]);
  res.json({ users: result.rows });
}));

router.delete("/users/:username/follow", wrap(async (req, res) => {
  await pool.query(
    `DELETE FROM follows WHERE follower_id = $1
     AND followed_id = (SELECT id FROM users WHERE username = $2)`,
    [req.user.id, String(req.params.username).toLowerCase()]
  );
  res.json({ ok: true });
}));


// ---------- Foto de perfil ----------
// A imagem chega já reduzida pelo navegador (máx. 512x512 JPEG) como
// data URL e fica guardada no banco. Servida por rota própria para
// não inchar as listagens.

const AVATAR_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const AVATAR_MAX_CHARS = 400000; // ~300 KB de imagem

async function saveAvatar(req, res) {
  const data = typeof req.body.avatar === "string" ? req.body.avatar : "";
  const match = AVATAR_RE.exec(data);
  if (!match || data.length > AVATAR_MAX_CHARS) {
    return res.status(400).json({
      error: "Foto inválida ou grande demais. Escolha uma imagem JPG, PNG ou WebP menor."
    });
  }
  // Confere que o base64 decodifica de verdade e não é gigante.
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 300000) {
    return res.status(400).json({ error: "Foto inválida ou grande demais." });
  }
  await pool.query(
    "UPDATE users SET avatar_data = $2, updated_at = NOW() WHERE id = $1",
    [req.user.id, data]
  );
  res.json({ ok: true, has_avatar: true });
}
router.put("/me/avatar", wrap(saveAvatar));
router.patch("/me/avatar", wrap(saveAvatar));

router.delete("/me/avatar", wrap(async (req, res) => {
  await pool.query(
    "UPDATE users SET avatar_data = NULL, updated_at = NOW() WHERE id = $1",
    [req.user.id]
  );
  res.json({ ok: true, has_avatar: false });
}));

router.get("/users/:username/avatar", wrap(async (req, res) => {
  const username = String(req.params.username).toLowerCase();
  if (!USERNAME_RE.test(username)) return res.status(404).json({ error: "Sem foto." });
  const result = await pool.query(
    `SELECT u.id, u.avatar_data,
            (u.suspended_until IS NOT NULL AND u.suspended_until > NOW()) AS suspended,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = u.id)
                        OR (b.blocker_id = u.id AND b.blocked_id = $2)) AS blocked
     FROM users u WHERE u.username = $1`,
    [username, req.user.id]
  );
  const row = result.rows[0];
  const isMe = row && String(row.id) === String(req.user.id);
  if (!row || !row.avatar_data || (!isMe && (row.blocked || row.suspended))) {
    return res.status(404).json({ error: "Sem foto." });
  }
  const match = AVATAR_RE.exec(row.avatar_data);
  if (!match) return res.status(404).json({ error: "Sem foto." });
  const etag = '"' + crypto.createHash("sha1").update(row.avatar_data).digest("hex") + '"';
  res.set("Cache-Control", "private, max-age=300");
  res.set("ETag", etag);
  if (req.get("if-none-match") === etag) return res.status(304).end();
  res.set("Content-Type", "image/" + match[1]);
  res.send(Buffer.from(match[2], "base64"));
}));

// ---------- Foto de capa ----------
// Mesmo esquema do avatar: data URL reduzida no navegador
// (recorte largo, máx. ~1600x600 JPEG), guardada no banco.
const COVER_MAX_CHARS = 900000;

async function saveCover(req, res) {
  const data = typeof req.body.cover === "string" ? req.body.cover : "";
  const match = AVATAR_RE.exec(data);
  if (!match || data.length > COVER_MAX_CHARS) {
    return res.status(400).json({
      error: "Capa inválida ou grande demais. Escolha uma imagem JPG, PNG ou WebP menor."
    });
  }
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 700000) {
    return res.status(400).json({ error: "Capa inválida ou grande demais." });
  }
  await pool.query(
    "UPDATE users SET cover_data = $2, updated_at = NOW() WHERE id = $1",
    [req.user.id, data]);
  res.json({ ok: true, has_cover: true });
}
router.put("/me/cover", wrap(saveCover));
router.patch("/me/cover", wrap(saveCover));

router.delete("/me/cover", wrap(async (req, res) => {
  await pool.query(
    "UPDATE users SET cover_data = NULL, updated_at = NOW() WHERE id = $1", [req.user.id]);
  res.json({ ok: true, has_cover: false });
}));

router.get("/users/:username/cover", wrap(async (req, res) => {
  const username = String(req.params.username).toLowerCase();
  if (!USERNAME_RE.test(username)) return res.status(404).json({ error: "Sem capa." });
  const result = await pool.query(
    `SELECT u.id, u.cover_data,
            (u.suspended_until IS NOT NULL AND u.suspended_until > NOW()) AS suspended,
            EXISTS (SELECT 1 FROM blocks b
                     WHERE (b.blocker_id = $2 AND b.blocked_id = u.id)
                        OR (b.blocker_id = u.id AND b.blocked_id = $2)) AS blocked
     FROM users u WHERE u.username = $1`, [username, req.user.id]);
  const row = result.rows[0];
  const isMe = row && String(row.id) === String(req.user.id);
  if (!row || !row.cover_data || (!isMe && (row.blocked || row.suspended))) {
    return res.status(404).json({ error: "Sem capa." });
  }
  const match = AVATAR_RE.exec(row.cover_data);
  if (!match) return res.status(404).json({ error: "Sem capa." });
  const etag = '"' + crypto.createHash("sha1").update(row.cover_data).digest("hex") + '"';
  res.set("Cache-Control", "private, max-age=300");
  res.set("ETag", etag);
  if (req.get("if-none-match") === etag) return res.status(304).end();
  res.set("Content-Type", "image/" + match[1]);
  res.send(Buffer.from(match[2], "base64"));
}));

// Trocar a senha (exige a senha atual).
router.post("/me/password", wrap(async (req, res) => {
  const current = typeof req.body.current_password === "string" ? req.body.current_password : "";
  const next = typeof req.body.new_password === "string" ? req.body.new_password : "";
  const passwordError = validatePassword(next);
  if (passwordError) {
    return res.status(400).json({ error: passwordError, fields: { new_password: passwordError } });
  }
  const found = await pool.query("SELECT password_hash FROM users WHERE id = $1", [req.user.id]);
  const ok = current && await bcrypt.compare(current, found.rows[0].password_hash);
  if (!ok) {
    return res.status(401).json({
      error: "Senha atual incorreta.", fields: { current_password: "Senha atual incorreta." }
    });
  }
  const hash = await bcrypt.hash(next, 12);
  await pool.query(
    "UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1",
    [req.user.id, hash]);
  res.json({ ok: true });
}));

router.patch("/me", wrap(async (req, res) => {
  const { errors, values } = validateProfile(req.body);
  if (Object.keys(errors).length) {
    return res.status(400).json({ error: "Revise os campos destacados.", fields: errors });
  }
  const result = await pool.query(
    `UPDATE users SET name = $2, bio = $3, city = $4, state = $5, church_name = $6, updated_at = NOW()
     WHERE id = $1
     RETURNING id, name, username, bio, city, state, church_name, is_admin,
                is_commercial, is_verified, posting_blocked, reels_trusted,
                reels_approval_count,
                (avatar_data IS NOT NULL) AS has_avatar,
                (cover_data IS NOT NULL) AS has_cover`,
    [req.user.id, values.name, values.bio, values.city, values.state, values.church_name]
  );
  res.json({ user: result.rows[0] });
}));

// Exclusão da conta (direito do titular na LGPD). Exige a senha.
router.delete("/me", wrap(async (req, res) => {
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const found = await pool.query("SELECT password_hash FROM users WHERE id = $1", [req.user.id]);
  const ok = password && await bcrypt.compare(password, found.rows[0].password_hash);
  if (!ok) return res.status(401).json({ error: "Senha incorreta.", fields: { password: "Senha incorreta." } });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Grupos criados por esta pessoa: passam para outro membro; se não houver, o grupo é apagado.
    const owned = await client.query("SELECT id FROM groups WHERE created_by = $1", [req.user.id]);
    for (const group of owned.rows) {
      const next = await client.query(
        `SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2
         ORDER BY (role = 'moderator') DESC, joined_at ASC LIMIT 1`,
        [group.id, req.user.id]
      );
      if (next.rows[0]) {
        await client.query("UPDATE groups SET created_by = $2 WHERE id = $1", [group.id, next.rows[0].user_id]);
        await client.query(
          "UPDATE group_members SET role = 'owner' WHERE group_id = $1 AND user_id = $2",
          [group.id, next.rows[0].user_id]
        );
      } else {
        await client.query("DELETE FROM groups WHERE id = $1", [group.id]);
      }
    }
    await client.query("DELETE FROM user_sessions WHERE (sess->>'userId') = $1", [String(req.user.id)]);
    await client.query("DELETE FROM users WHERE id = $1", [req.user.id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  res.clearCookie("elo.sid");
  res.json({ ok: true });
}));

module.exports = router;
