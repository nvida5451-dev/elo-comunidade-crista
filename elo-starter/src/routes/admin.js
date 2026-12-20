const express = require("express");
const pool = require("../db/pool");
const { requireAuth, attachUser, requireAdmin } = require("../middleware/auth");
const { wrap, parseId } = require("../lib/http");

const router = express.Router();
router.use("/admin", requireAuth, attachUser, requireAdmin);

router.get("/admin/reports", wrap(async (_req, res) => {
  const result = await pool.query(
    `SELECT r.id, r.reason, r.details, r.created_at,
            CASE
              WHEN r.post_id IS NOT NULL THEN 'post'
              WHEN r.comment_id IS NOT NULL THEN 'comment'
              WHEN r.reported_user_id IS NOT NULL THEN 'user'
              WHEN r.group_id IS NOT NULL THEN 'group'
              ELSE 'message'
            END AS type,
            COALESCE(r.post_id, r.comment_id, r.reported_user_id, r.group_id, r.message_id) AS target_id,
            COALESCE(p.body, c.body, m.body, g.description, tu.bio) AS content,
            g.name AS group_name,
            COALESCE(pu.username, cu.username, mu.username, gu.username, tu.username) AS content_author,
            COALESCE(p.author_id, c.author_id, m.sender_id, g.created_by, r.reported_user_id) AS content_author_id,
            COALESCE(pu.is_admin, cu.is_admin, mu.is_admin, gu.is_admin, tu.is_admin, FALSE) AS author_is_admin,
            (COALESCE(pu.suspended_until, cu.suspended_until, mu.suspended_until,
                      gu.suspended_until, tu.suspended_until) > NOW()) AS author_suspended,
            ru.username AS reporter
     FROM reports r
     JOIN users ru ON ru.id = r.reporter_id
     LEFT JOIN posts p ON p.id = r.post_id
     LEFT JOIN users pu ON pu.id = p.author_id
     LEFT JOIN comments c ON c.id = r.comment_id
     LEFT JOIN users cu ON cu.id = c.author_id
     LEFT JOIN messages m ON m.id = r.message_id
     LEFT JOIN users mu ON mu.id = m.sender_id
     LEFT JOIN groups g ON g.id = r.group_id
     LEFT JOIN users gu ON gu.id = g.created_by
     LEFT JOIN users tu ON tu.id = r.reported_user_id
     WHERE r.status = 'open'
     ORDER BY r.created_at ASC LIMIT 100`
  );
  res.json({ reports: result.rows });
}));

// Ações: "hide" esconde o conteúdo (ou apaga o grupo denunciado);
// "suspend" suspende o responsável por `days` dias e esconde o conteúdo;
// "dismiss" ignora a denúncia.
router.post("/admin/reports/:id", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  const action = req.body.action;
  if (!id || !["hide", "dismiss", "suspend"].includes(action)) {
    return res.status(400).json({ error: "Pedido inválido." });
  }

  const found = await pool.query(
    `SELECT r.post_id, r.comment_id, r.reported_user_id, r.group_id, r.message_id,
            COALESCE(p.author_id, c.author_id, m.sender_id, g.created_by, r.reported_user_id) AS author_id
     FROM reports r
     LEFT JOIN posts p ON p.id = r.post_id
     LEFT JOIN comments c ON c.id = r.comment_id
     LEFT JOIN messages m ON m.id = r.message_id
     LEFT JOIN groups g ON g.id = r.group_id
     WHERE r.id = $1 AND r.status = 'open'`,
    [id]
  );
  const report = found.rows[0];
  if (!report) return res.status(404).json({ error: "Denúncia não encontrada." });

  if (action === "dismiss") {
    await pool.query("UPDATE reports SET status = 'dismissed' WHERE id = $1", [id]);
    return res.json({ ok: true });
  }

  async function hideTarget() {
    if (report.post_id) {
      await pool.query("UPDATE posts SET hidden = TRUE WHERE id = $1", [report.post_id]);
      await pool.query("UPDATE reports SET status = 'actioned' WHERE post_id = $1 AND status = 'open'", [report.post_id]);
    } else if (report.comment_id) {
      await pool.query("UPDATE comments SET hidden = TRUE WHERE id = $1", [report.comment_id]);
      await pool.query("UPDATE reports SET status = 'actioned' WHERE comment_id = $1 AND status = 'open'", [report.comment_id]);
    } else if (report.message_id) {
      await pool.query("UPDATE messages SET hidden = TRUE WHERE id = $1", [report.message_id]);
      await pool.query("UPDATE reports SET status = 'actioned' WHERE message_id = $1 AND status = 'open'", [report.message_id]);
    } else if (report.group_id && action === "hide") {
      await pool.query("DELETE FROM groups WHERE id = $1", [report.group_id]);
    } else if (report.reported_user_id) {
      await pool.query("UPDATE reports SET status = 'actioned' WHERE reported_user_id = $1 AND status = 'open'", [report.reported_user_id]);
    } else if (report.group_id) {
      await pool.query("UPDATE reports SET status = 'actioned' WHERE group_id = $1 AND status = 'open'", [report.group_id]);
    }
  }

  if (action === "hide") {
    await hideTarget();
    return res.json({ ok: true });
  }

  const days = [7, 30, 90, 3650].includes(Number(req.body.days)) ? Number(req.body.days) : 30;
  if (!report.author_id) return res.status(400).json({ error: "Não foi possível identificar a conta responsável." });
  if (String(report.author_id) === String(req.user.id)) {
    return res.status(400).json({ error: "Você não pode suspender a si mesmo." });
  }
  const target = await pool.query("SELECT is_admin FROM users WHERE id = $1", [report.author_id]);
  if (!target.rows[0]) return res.status(404).json({ error: "Conta não encontrada." });
  if (target.rows[0].is_admin) {
    return res.status(403).json({ error: "Administradores não podem ser suspensos por aqui. Remova o acesso de admin no banco primeiro." });
  }

  await pool.query(
    `UPDATE users SET suspended_until = NOW() + ($2 || ' days')::interval,
            suspension_reason = $3, updated_at = NOW()
     WHERE id = $1`,
    [report.author_id, String(days), `Suspensão pela moderação (denúncia #${id})`]
  );
  await pool.query("DELETE FROM user_sessions WHERE (sess->>'userId') = $1", [String(report.author_id)]);
  await hideTarget();
  await pool.query("UPDATE reports SET status = 'actioned' WHERE id = $1 AND status = 'open'", [id]);
  return res.json({ ok: true, suspended_days: days });
}));

router.post("/admin/users/:id/unsuspend", wrap(async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: "Pedido inválido." });
  const updated = await pool.query(
    `UPDATE users SET suspended_until = NULL, suspension_reason = NULL, updated_at = NOW()
     WHERE id = $1 RETURNING id`,
    [id]
  );
  if (!updated.rows[0]) return res.status(404).json({ error: "Conta não encontrada." });
  res.json({ ok: true });
}));

module.exports = router;
