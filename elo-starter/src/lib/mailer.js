const nodemailer = require("nodemailer");

// Envio de e-mail do ELO.
//
// Preferência: API HTTPS do Brevo (BREVO_API_KEY). Motivo: o plano
// gratuito do Render BLOQUEIA as portas de SMTP (25, 465 e 587), então
// SMTP direto falha com "Connection timeout" mesmo com tudo certo.
// A API usa HTTPS (porta 443), que não é bloqueada.
//
// Sem BREVO_API_KEY, cai para SMTP (SMTP_HOST etc.), útil em servidor
// pago ou rodando localmente. Sem nenhum dos dois, em desenvolvimento
// o e-mail é só impresso no terminal.

let transporter = null;

function getTransporter() {
  if (transporter || !process.env.SMTP_HOST) return transporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined
  });
  return transporter;
}

// "ELO <contato@exemplo.com>" -> { name: "ELO", email: "contato@exemplo.com" }
function parseFrom(value) {
  const match = /^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/.exec(value || "");
  if (match) return { name: match[1] || "ELO", email: match[2] };
  return { name: "ELO", email: (value || "").trim() };
}

async function sendViaBrevoApi({ to, subject, text }) {
  const sender = parseFrom(process.env.MAIL_FROM);
  if (!sender.email) {
    throw new Error("MAIL_FROM não configurado para envio via Brevo.");
  }
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY,
      "content-type": "application/json",
      accept: "application/json"
    },
    body: JSON.stringify({
      sender,
      to: [{ email: to }],
      subject,
      textContent: text
    }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`Brevo recusou o e-mail (HTTP ${response.status}): ${detail}`);
  }
}

async function sendMail({ to, subject, text }) {
  if (process.env.BREVO_API_KEY) {
    await sendViaBrevoApi({ to, subject, text });
    return;
  }
  const t = getTransporter();
  if (!t) {
    if (process.env.NODE_ENV === "production") {
      console.warn("E-mail não configurado (defina BREVO_API_KEY): e-mail não enviado.");
    } else {
      console.log(`\n[e-mail simulado — sem BREVO_API_KEY/SMTP]\nPara: ${to}\nAssunto: ${subject}\n${text}\n`);
    }
    return;
  }
  await t.sendMail({
    from: process.env.MAIL_FROM || "ELO <nao-responda@elo.local>",
    to,
    subject,
    text
  });
}

module.exports = { sendMail, parseFrom };
