const pool = require("../db/pool");

// Cria uma notificação. Nunca notifica a própria pessoa e nunca derruba a
// ação principal se a notificação falhar (ela é um extra, não o objetivo).
async function notify({ userId, actorId, type, postId = null, messageId = null, groupId = null, photoId = null, reelId = null }) {
  if (!userId || String(userId) === String(actorId)) return;
  try {
    await pool.query(
      `INSERT INTO notifications (user_id, actor_id, type, post_id, message_id, group_id, photo_id, reel_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [userId, actorId || null, type, postId, messageId, groupId, photoId, reelId]
    );
  } catch (error) {
    console.error("Falha ao criar notificação:", error.message);
  }
}

module.exports = { notify };
