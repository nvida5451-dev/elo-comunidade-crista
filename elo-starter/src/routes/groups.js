const express = require("express");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const { requireAuth, attachUser } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");
const { clean } = require("../lib/validation");
const { notify } = require("../lib/notify");

const router = express.Router();
router.use("/groups", requireAuth, attachUser);

const createLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: "Limite diário de criação de grupos atingido." }
});

function escapeLike(text) {
  return text.replace(/[\\%_]/g, "\\$&");
}

const GROUP_COLUMNS = `
  g.id, g.name, g.description, g.created_at,
  (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id)::int AS member_count,
  (SELECT m.role FROM group_members m WHERE m.group_id = g.id AND m.user_id = $1) AS my_role`;

// Por enquanto todos os grupos são públicos (grupos privados ficam para uma etapa futura).
router.get("/groups", wrap(async (req, res) => {
  const params = [req.user.id];
  const where = [`g.visibility = 'public'`];
  if (req.query.mine === "1") {
    where.push(`EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = $1)`);
  }
  const q = typeof req.query.q === "string" ? clean(req.query.q).slice(0, 60) : "";
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    where.push(`(g.name ILIKE $${params.length} OR g.description ILIKE $${params.length})`);
  }
  const result = await pool.query(
    `SELECT ${GROUP_COLUMNS} FROM groups g WHERE ${where.join(" AND ")}
     ORDER BY member_count DESC, g.id DESC LIMIT 50`,
    params
  );
  res.json({ groups: result.rows });
}));

router.post("/groups", createLimiter, wrap(async (req, res) => {
  const name = clean(req.body.name);
  const description = typeof req.body.description === "string" ? req.body.description.trim() : "";
  if (name.length < 3 || name.length > 100) {
    return res.status(400).json({ error: "O nome do grupo precisa ter de 3 a 100 caracteres." });
  }
  if (description.length > 1000) {
    return res.status(400).json({ error: "A descrição pode ter até 1000 caracteres." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const created = await client.query(
      `INSERT INTO groups (name, description, created_by, visibility)
       VALUES ($1, $2, $3, 'public') RETURNING id`,
      [name, description || null, req.user.id]
    );
    await client.query(
      "INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'owner')",
      [created.rows[0].id, req.user.id]
    );
    await client.query("COMMIT");
    res.status(201).json({ id: created.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

router.get("/groups/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const result = id && await pool.query(
    `SELECT ${GROUP_COLUMNS} FROM groups g WHERE g.id = $2 AND g.visibility = 'public'`,
    [req.user.id, id]
  );
  const group = result && result.rows[0];
  if (!group) return res.status(404).json({ error: "Grupo não encontrado." });
  res.json({ group, can_delete: group.my_role === "owner" || req.user.is_admin });
}));

router.post("/groups/:id/join", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const found = id && await pool.query("SELECT created_by FROM groups WHERE id = $1 AND visibility = 'public'", [id]);
  if (!found || !found.rows[0]) return res.status(404).json({ error: "Grupo não encontrado." });
  const inserted = await pool.query(
    `INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING RETURNING user_id`,
    [id, req.user.id]
  );
  if (inserted.rows[0]) {
    await notify({ userId: found.rows[0].created_by, actorId: req.user.id, type: "group_join", groupId: id });
  }
  res.json({ ok: true });
}));

router.delete("/groups/:id/join", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(404).json({ error: "Grupo não encontrado." });
  const role = await pool.query(
    "SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2",
    [id, req.user.id]
  );
  if (role.rows[0] && role.rows[0].role === "owner") {
    return res.status(400).json({ error: "Quem criou o grupo não pode sair. Você pode apagar o grupo." });
  }
  await pool.query("DELETE FROM group_members WHERE group_id = $1 AND user_id = $2", [id, req.user.id]);
  res.json({ ok: true });
}));

router.delete("/groups/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const result = id && await pool.query(
    `SELECT (SELECT m.role FROM group_members m WHERE m.group_id = g.id AND m.user_id = $1) AS my_role
     FROM groups g WHERE g.id = $2`,
    [req.user.id, id]
  );
  if (!result || !result.rows[0]) return res.status(404).json({ error: "Grupo não encontrado." });
  if (result.rows[0].my_role !== "owner" && !req.user.is_admin) {
    return res.status(403).json({ error: "Só quem criou o grupo pode apagá-lo." });
  }
  await pool.query("DELETE FROM groups WHERE id = $1", [id]);
  res.json({ ok: true });
}));

module.exports = router;
