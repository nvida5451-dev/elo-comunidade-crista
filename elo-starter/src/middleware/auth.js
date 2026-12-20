const pool = require("../db/pool");

function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.status(401).json({ error: "Você precisa entrar para continuar." });
}

function requireAuthPage(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.redirect("/entrar.html");
}

// Carrega o usuário logado (id e se é administrador) e garante que a conta ainda existe.
async function attachUser(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT id, is_admin, email_verified_at,
              (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
       FROM users WHERE id = $1`,
      [req.session.userId]
    );
    if (!result.rows[0]) {
      return req.session.destroy(() => res.status(401).json({ error: "Sessão inválida." }));
    }
    if (result.rows[0].suspended) {
      return req.session.destroy(() => res.status(403).json({
        error: "Sua conta está suspensa pela moderação. Fale com a equipe pelo e-mail de contato dos Termos."
      }));
    }
    if (!result.rows[0].email_verified_at) {
      return req.session.destroy(() => res.status(403).json({
        error: "Confirme seu e-mail para usar o ELO. Confira sua caixa de entrada."
      }));
    }
    req.user = { id: result.rows[0].id, is_admin: result.rows[0].is_admin };
    return next();
  } catch (error) {
    return next(error);
  }
}

function requireAdmin(req, res, next) {
  if (req.user && req.user.is_admin) return next();
  return res.status(403).json({ error: "Acesso restrito a administradores." });
}

async function requireAdminPage(req, res, next) {
  try {
    if (!req.session || !req.session.userId) return res.redirect("/entrar.html");
    const result = await pool.query(
      `SELECT is_admin FROM users WHERE id = $1
        AND (suspended_until IS NULL OR suspended_until <= NOW())`,
      [req.session.userId]
    );
    if (result.rows[0] && result.rows[0].is_admin) return next();
    return res.redirect("/comunidade");
  } catch (error) {
    return next(error);
  }
}

// Defesa extra contra CSRF: requisições que alteram dados só valem se vierem do próprio site.
function sameOriginOnly(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin");
  if (origin) {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      return res.status(403).json({ error: "Origem inválida." });
    }
    if (originHost !== req.get("host")) {
      return res.status(403).json({ error: "Origem não permitida." });
    }
  }
  return next();
}

module.exports = { requireAuth, requireAuthPage, attachUser, requireAdmin, requireAdminPage, sameOriginOnly };
