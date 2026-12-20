const express = require("express");
const pool = require("../db/pool");

const router = express.Router();

router.get("/", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({
      status: "ok",
      application: "ELO",
      database: "connected"
    });
  } catch (error) {
    console.error("Health check falhou:", error.message);
    res.status(503).json({
      status: "degraded",
      application: "ELO",
      database: "unavailable"
    });
  }
});

module.exports = router;
