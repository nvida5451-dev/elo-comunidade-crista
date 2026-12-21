// Prepara o banco na subida do servidor: roda schema + migrações
// (todas idempotentes), promove o administrador definido em
// ADMIN_EMAIL (se houver) e tenta o seed inicial. O seed só cria os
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
  "007_photos_moderation.sql",
  "008_social_complete.sql",
  "009_post_views.sql"
];

async function runFile(file) {
  const sql = fs.readFileSync(
    path.join(__dirname, "..", "..", "database", file), "utf8");
  await pool.query(sql);
  console.log(`SETUP OK: ${file}`);
}

// Promove a conta do e-mail em ADMIN_EMAIL a administradora e
// confiável (publica direto, sem a regra dos 3 posts). Idempotente:
// pode rodar a cada subida. O e-mail é colado direto no painel do
// Render (Environment), nunca pela conversa nem pelo GitHub.
async function promoteAdmin() {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (!email) {
    console.log("SETUP: ADMIN_EMAIL não definido; nenhum administrador promovido. " +
      "Defina ADMIN_EMAIL no Render com o e-mail da sua conta para virar admin.");
    return;
  }
  const result = await pool.query(
    `UPDATE users
        SET is_admin = TRUE, reels_trusted = TRUE, reels_approval_count = 3
      WHERE lower(email) = $1
      RETURNING email, username`,
    [email]);
  if (result.rows[0]) {
    console.log(`Admin promovido: ${result.rows[0].email} (@${result.rows[0].username})`);
  } else {
    console.warn("ADMIN_EMAIL definido, mas nenhuma conta com esse e-mail ainda. " +
      "Confira se o e-mail é o mesmo usado no cadastro da sua conta.");
  }
}

async function main() {
  for (const file of MIGRATIONS) {
    await runFile(file);
  }
  await promoteAdmin();
  try {
    await runFile("seed_inicial.sql");
  } catch (error) {
    console.warn(`SETUP AVISO: seed_inicial.sql não rodou (${error.message}). ` +
      "Defina ADMIN_EMAIL no Render com o e-mail da sua conta e reinicie o serviço para criar os grupos.");
  }
  await pool.end();
}

main().catch(async (error) => {
  console.error("SETUP ERRO:", error.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
