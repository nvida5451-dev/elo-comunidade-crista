const fs = require("fs");
const path = require("path");
const { pool } = require("./pool");

const files = [
  "schema.sql",
  "002_community.sql",
  "003_bible_community_safety.sql",
  "seed_inicial.sql",
];

(async () => {
  for (const file of files) {
    const sqlPath = path.join(__dirname, "..", "..", "database", file);
    const sql = fs.readFileSync(sqlPath, "utf8");
    try {
      await pool.query(sql);
      console.log("SETUP OK:", file);
    } catch (err) {
      console.error("SETUP ERRO:", file, err.message);
    }
  }
  await pool.end();
})();
