const nodemailer = require("nodemailer");

let transporter = null;

function getTransporter() {
  if (transporter || !process.env.SMTP_HOST) return transporter;
  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
  });
  return transporter;
}

async function sendMail({ to, subject, text }) {
  const t = getTransporter();
  if (!t) {
    if (process.env.NODE_ENV === "production") {
      console.warn("SMTP não configurado: e-mail não enviado.");
    } else {
      console.log(`\n[e-mail simulado — SMTP não configurado]\nPara: ${to}\nAssunto: ${subject}\n${text}\n`);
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

module.exports = { sendMail };
