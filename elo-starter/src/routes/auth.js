const express = require("express");
const bcrypt = require("bcryptjs");
const { rateLimit } = require("express-rate-limit");
const pool = require("../db/pool");
const crypto = require("crypto");
const { validateRegistration, validatePassword } = require("../lib/validation");
const { requireAuth } = require("../middleware/auth");
const { sendMail } = require("../lib/mailer");
const views = require("../lib/views");

const router = express.Router();
const BCRYPT_COST = 12;
// Hash falso usado para gastar o mesmo tempo quando o usuário não existe (evita revelar quais contas existem).
const DUMMY_HASH = bcrypt.hashSync("senha-falsa-para-igualar-tempo", BCRYPT_COST);

const limiterMessage = { error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." };

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: limiterMessage
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: limiterMessage
});

function publicUser(row) {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    city: row.city,
    state: row.state,
    church_name: row.church_name,
    bio: row.bio,
    is_admin: row.is_admin,
    has_avatar: !!row.has_avatar,
    has_cover: !!row.has_cover,
    is_commercial: !!row.is_commercial,
    is_verified: !!row.is_verified,
    posting_blocked: !!row.posting_blocked,
    // Admin já nasce confiável (publica foto/vídeo direto).
    trusted: !!row.reels_trusted || !!row.is_admin,
    approvals: row.is_admin ? 3 : Math.min(3, Number(row.reels_approval_count || 0))
  };
}

// Troca o ID da sessão ao entrar (impede "session fixation") e grava o usuário.
function startSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = String(userId);
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

function baseUrl() {
  return process.env.APP_URL
    || (process.env.NODE_ENV !== "production" ? `http://localhost:${process.env.PORT || 3000}` : null);
}

// Envia (ou simula no terminal, em desenvolvimento) o link de confirmação.
async function sendVerificationEmail(user, email) {
  const base = baseUrl();
  if (!base) {
    console.error("APP_URL não configurada: e-mail de confirmação não enviado.");
    return;
  }
  const token = crypto.randomBytes(32).toString("hex");
  await pool.query("DELETE FROM email_verifications WHERE user_id = $1 AND used_at IS NULL", [user.id]);
  await pool.query(
    "INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '24 hours')",
    [user.id, sha256(token)]
  );
  const link = `${base.replace(/\/$/, "")}/confirmar-email.html?token=${token}`;
  await sendMail({
    to: email,
    subject: "ELO — confirme seu e-mail",
    text: `Olá, ${user.name.split(" ")[0]}!\n\nFalta um passo para entrar no ELO: confirme seu e-mail pelo link abaixo (vale por 24 horas):\n\n${link}\n\nSe não foi você que criou esta conta, ignore este e-mail.`
  });
}

router.post("/register", registerLimiter, async (req, res, next) => {
  try {
    const { errors, values } = validateRegistration(req.body);
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: "Revise os campos destacados.", fields: errors });
    }

    const passwordHash = await bcrypt.hash(values.password, BCRYPT_COST);

    let row;
    try {
      const result = await pool.query(
        `INSERT INTO users (name, username, email, password_hash, city, state, church_name, terms_accepted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         RETURNING id, name, username, city, state, church_name, bio, is_admin`,
        [values.name, values.username, values.email, passwordHash, values.city, values.state, values.church_name]
      );
      row = result.rows[0];
    } catch (error) {
      if (error.code === "23505") {
        const field = String(error.constraint || "").includes("email") ? "email" : "username";
        const message = field === "email"
          ? "Este e-mail já está cadastrado."
          : "Este nome de usuário já está em uso.";
        return res.status(409).json({ error: message, fields: { [field]: message } });
      }
      throw error;
    }

    // A conta só entra depois de confirmar o e-mail (evita contas falsas
    // e garante que a recuperação de senha funcione para todo mundo).
    try {
      await sendVerificationEmail(row, values.email);
    } catch (error) {
      console.error("Falha ao enviar confirmação de e-mail:", error.message);
    }
    return res.status(201).json({
      ok: true,
      needs_verification: true,
      message: "Conta criada! Enviamos um link de confirmação para o seu e-mail. Confira também a caixa de spam."
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/login", loginLimiter, async (req, res, next) => {
  try {
    const identifier = typeof req.body.identifier === "string"
      ? req.body.identifier.trim().toLowerCase().replace(/^@/, "")
      : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";

    const genericError = { error: "E-mail, usuário ou senha incorretos." };
    if (!identifier || !password || identifier.length > 254 || password.length > 200) {
      return res.status(401).json(genericError);
    }

    const result = await pool.query(
      `SELECT id, name, username, city, state, church_name, bio, is_admin, password_hash,
              email_verified_at,
              (suspended_until IS NOT NULL AND suspended_until > NOW()) AS suspended
       FROM users WHERE email = $1 OR username = $1 LIMIT 1`,
      [identifier]
    );
    const row = result.rows[0];

    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) return res.status(401).json(genericError);
    if (row.suspended) {
      return res.status(403).json({
        error: "Sua conta está suspensa pela moderação. Fale com a equipe pelo e-mail de contato dos Termos."
      });
    }
    if (!row.email_verified_at) {
      return res.status(403).json({
        error: "Confirme seu e-mail antes de entrar. Se o link não chegou, peça um novo na página de confirmação.",
        code: "email_not_verified"
      });
    }

    await startSession(req, row.id);
    return res.json({ user: publicUser(row) });
  } catch (error) {
    return next(error);
  }
});

router.post("/logout", (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie("elo.sid");
    return res.json({ ok: true });
  });
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT id, name, username, city, state, church_name, bio, is_admin, is_commercial, is_verified, posting_blocked, reels_trusted, reels_approval_count, (avatar_data IS NOT NULL) AS has_avatar, (cover_data IS NOT NULL) AS has_cover FROM users WHERE id = $1",
      [req.session.userId]
    );
    if (!result.rows[0]) {
      return req.session.destroy(() => res.status(401).json({ error: "Sessão inválida." }));
    }
    const user = publicUser(result.rows[0]);
    // Total de visualizações dos próprios posts (só o dono vê).
    user.total_views = await views.authorTotalViews(result.rows[0].id);
    return res.json({ user });
  } catch (error) {
    return next(error);
  }
});

// ---------- Recuperação de senha ----------

const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: limiterMessage
});

const resetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: limiterMessage
});

// Responde sempre a mesma coisa, exista ou não o e-mail (não revela quem tem conta).
router.post("/forgot", forgotLimiter, async (req, res) => {
  res.json({ ok: true });
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254) return;
    const found = await pool.query("SELECT id, name FROM users WHERE email = $1", [email]);
    const user = found.rows[0];
    if (!user) return;

    const base = baseUrl();
    if (!base) {
      console.error("APP_URL não configurada: link de recuperação não enviado.");
      return;
    }

    const token = crypto.randomBytes(32).toString("hex");
    await pool.query("DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL", [user.id]);
    await pool.query(
      "INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')",
      [user.id, sha256(token)]
    );
    const link = `${base.replace(/\/$/, "")}/redefinir-senha.html?token=${token}`;
    await sendMail({
      to: email,
      subject: "ELO — redefinição de senha",
      text: `Olá, ${user.name.split(" ")[0]}!\n\nRecebemos um pedido para redefinir a senha da sua conta no ELO. Use o link abaixo (vale por 1 hora):\n\n${link}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma.`
    });
  } catch (error) {
    console.error("Falha ao processar recuperação de senha:", error.message);
  }
});

router.post("/reset", resetLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body.token === "string" ? req.body.token : "";
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const invalid = { error: "Este link é inválido ou expirou. Peça um novo." };
    if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json(invalid);

    const passwordError = validatePassword(password);
    if (passwordError) return res.status(400).json({ error: passwordError, fields: { password: passwordError } });

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query(
        `SELECT id, user_id FROM password_resets
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`,
        [sha256(token)]
      );
      if (!found.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(400).json(invalid);
      }
      const { id, user_id: userId } = found.rows[0];
      await client.query("UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1", [userId, passwordHash]);
      await client.query("UPDATE password_resets SET used_at = NOW() WHERE id = $1", [id]);
      // Encerra todos os logins abertos dessa conta.
      await client.query("DELETE FROM user_sessions WHERE (sess->>'userId') = $1", [String(userId)]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

// ---------- Confirmação de e-mail ----------

const verifyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: limiterMessage
});

router.post("/verify-email", verifyLimiter, async (req, res, next) => {
  try {
    const token = typeof req.body.token === "string" ? req.body.token : "";
    const invalid = { error: "Este link é inválido ou expirou. Peça um novo link de confirmação." };
    if (!/^[a-f0-9]{64}$/.test(token)) return res.status(400).json(invalid);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query(
        `SELECT id, user_id FROM email_verifications
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`,
        [sha256(token)]
      );
      if (!found.rows[0]) {
        await client.query("ROLLBACK");
        return res.status(400).json(invalid);
      }
      await client.query(
        "UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW() WHERE id = $1",
        [found.rows[0].user_id]
      );
      await client.query("UPDATE email_verifications SET used_at = NOW() WHERE id = $1", [found.rows[0].id]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true, message: "E-mail confirmado! Agora você já pode entrar." });
  } catch (error) {
    return next(error);
  }
});

// Responde sempre a mesma coisa, exista ou não a conta.
router.post("/resend-verification", forgotLimiter, async (req, res) => {
  res.json({ ok: true });
  try {
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254) return;
    const found = await pool.query(
      "SELECT id, name FROM users WHERE email = $1 AND email_verified_at IS NULL",
      [email]
    );
    if (found.rows[0]) await sendVerificationEmail(found.rows[0], email);
  } catch (error) {
    console.error("Falha ao reenviar confirmação de e-mail:", error.message);
  }
});

module.exports = router;
