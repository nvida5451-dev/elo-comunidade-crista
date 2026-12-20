// Prepara o banco na subida do servidor: roda schema + migrações
// (todas idempotentes) e tenta o seed inicial. O seed só cria os
// grupos quando já existe um administrador; sem admin, ele apenas
// avisa e o servidor sobe normalmente.
//
// Uso no Render (Start Command):
//   node src/db/setup.js && npm start
const fs = require("fs");
const path = require("path");
require("dotenv").config();
const pool = require("./pool");

const MIGRATIONS = [
  "schema.sql",
  "002_community.sql",
  "003_bible_community_safety.sql",
  "004_avatar_calls.sql",
  "005_reels.sql",
  "006_reels_trust.sql",
  "007_photos_moderation.sql"
];

async function runFile(file) {
  const sql = fs.readFileSync(
    path.join(__dirname, "..", "..", "database", file), "utf8");
  await pool.query(sql);
  console.log(`SETUP OK: ${file}`);
}

async function main() {
  for (const file of MIGRATIONS) {
    await runFile(file);
  }
  try {
    await runFile("seed_inicial.sql");
  } catch (error) {
    console.warn(`SETUP AVISO: seed_inicial.sql não rodou (${error.message}). ` +
      "Crie sua conta, promova a admin e reinicie o serviço para criar os grupos.");
  }
  await pool.end();
}

main().catch(async (error) => {
  console.error("SETUP ERRO:", error.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
