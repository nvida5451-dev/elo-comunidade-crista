require("dotenv").config();

// SMTP é obrigatório em produção: sem e-mail não há confirmação de conta
// nem recuperação de senha, e contas novas ficariam trancadas.
const requiredInProduction = ["DATABASE_URL", "SESSION_SECRET", "APP_URL", "SMTP_HOST", "MAIL_FROM"];

function validateEnv() {
  if (process.env.NODE_ENV === "production") {
    const missing = requiredInProduction.filter((key) => !process.env[key]);
    if (missing.length) {
      throw new Error(`Variáveis obrigatórias ausentes: ${missing.join(", ")}`);
    }
    if (process.env.SESSION_SECRET.length < 32) {
      throw new Error("SESSION_SECRET precisa ter pelo menos 32 caracteres.");
    }
  }
}

module.exports = { validateEnv };
