require("dotenv").config();

const requiredInProduction = ["DATABASE_URL"];

function validateEnv() {
  if (process.env.NODE_ENV === "production") {
    const missing = requiredInProduction.filter((key) => !process.env[key]);
    if (missing.length) {
      throw new Error(`Variáveis obrigatórias ausentes: ${missing.join(", ")}`);
    }
  }
}

module.exports = { validateEnv };
