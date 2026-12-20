require("dotenv").config();

// E-mail é obrigatório em produção: sem ele não há confirmação de conta
// nem recuperação de senha, e contas novas ficariam trancadas.
// Aceita API do Brevo (BREVO_API_KEY, recomendado no Render gratuito,
// que bloqueia portas SMTP) ou SMTP tradicional (SMTP_HOST).
const requiredInProduction = ["DATABASE_URL", "SESSION_SECRET", "APP_URL", "MAIL_FROM"];

function validateEnv() {
  if (process.env.NODE_ENV === "production") {
    const missing = requiredInProduction.filter((key) => !process.env[key]);
    if (missing.length) {
      throw new Error(`Variáveis obrigatórias ausentes: ${missing.join(", ")}`);
    }
    if (!process.env.BREVO_API_KEY && !process.env.SMTP_HOST) {
      throw new Error("Defina BREVO_API_KEY (recomendado) ou SMTP_HOST para enviar e-mails.");
    }
    if (process.env.SESSION_SECRET.length < 32) {
      throw new Error("SESSION_SECRET precisa ter pelo menos 32 caracteres.");
    }
  }
}

module.exports = { validateEnv };
