// Visualizações (views) dos posts de texto, foto e vídeo (v0.5.2).
//
// Regras:
// - Conta PESSOA ÚNICA: a mesma pessoa vendo 10 vezes conta 1
//   (chave primária de post_views + ON CONFLICT DO NOTHING).
// - A view do próprio autor no próprio post NÃO conta.
// - Só conta post aprovado e visível para quem viu (bloqueio dos
//   dois lados impede; post de grupo privado só para membros).
// - A contagem só é exposta para o autor do post e para o admin;
//   para os outros usuários o campo nem vai na API.
const pool = require("../db/pool");
const { parseId } = require("./http");

const TABLES = { post: "posts", photo: "photo_posts", reel: "reels" };
const KINDS = Object.keys(TABLES);

// Subconsulta da contagem para usar nos SELECTs de listagem.
// kind é sempre da whitelist interna; idExpr é a coluna do post.
function viewCountSelect(kind, idExpr) {
  return `(SELECT COUNT(*) FROM post_views v
            WHERE v.kind = '${kind}' AND v.target_id = ${idExpr})::int AS views`;
}

// Quem pode ver o número de views de um post: o autor e o admin.
function canSeeViews(user, authorId) {
  return !!user && (!!user.is_admin || String(user.id) === String(authorId));
}

// Remove o campo views de uma linha quando quem pede não é autor/admin.
function stripViews(user, row) {
  if (row && !canSeeViews(user, row.author_id)) delete row.views;
  return row;
}

// Total de views de todos os posts (texto+foto+vídeo) de um autor.
// Só conta views de posts que ainda existem.
async function authorTotalViews(authorId) {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS total FROM post_views v
     WHERE (v.kind = 'post'  AND EXISTS (SELECT 1 FROM posts x
              WHERE x.id = v.target_id AND x.author_id = $1))
        OR (v.kind = 'photo' AND EXISTS (SELECT 1 FROM photo_posts x
              WHERE x.id = v.target_id AND x.author_id = $1))
        OR (v.kind = 'reel'  AND EXISTS (SELECT 1 FROM reels x
              WHERE x.id = v.target_id AND x.author_id = $1))`,
    [authorId]);
  return result.rows[0] ? result.rows[0].total : 0;
}

// Totais de vários autores de uma vez (fila/contas da moderação).
async function authorTotalViewsMap(authorIds) {
  const ids = [...new Set((authorIds || []).map(String))].filter((id) => parseId(id));
  const map = new Map(ids.map((id) => [id, 0]));
  if (!ids.length) return map;
  const result = await pool.query(
    `SELECT author_id, COUNT(*)::int AS total FROM (
       SELECT x.author_id FROM post_views v JOIN posts x
         ON v.kind = 'post' AND x.id = v.target_id WHERE x.author_id = ANY($1::bigint[])
       UNION ALL
       SELECT x.author_id FROM post_views v JOIN photo_posts x
         ON v.kind = 'photo' AND x.id = v.target_id WHERE x.author_id = ANY($1::bigint[])
       UNION ALL
       SELECT x.author_id FROM post_views v JOIN reels x
         ON v.kind = 'reel' AND x.id = v.target_id WHERE x.author_id = ANY($1::bigint[])
     ) t GROUP BY author_id`,
    [ids]);
  result.rows.forEach((row) => map.set(String(row.author_id), row.total));
  return map;
}

// Registra views em lote. items: [{ kind, id }]. Ignora em silêncio
// item inválido, post inexistente/não aprovado, post do próprio
// autor e autor bloqueado (nos dois sentidos). Retorna quantas
// views novas entraram.
async function recordViews(user, items) {
  const wanted = { post: [], photo: [], reel: [] };
  (Array.isArray(items) ? items : []).slice(0, 50).forEach((item) => {
    if (item && KINDS.includes(item.kind)) {
      const id = parseId(item.id);
      if (id && !wanted[item.kind].includes(id)) wanted[item.kind].push(id);
    }
  });
  let recorded = 0;
  for (const kind of KINDS) {
    const ids = wanted[kind];
    if (!ids.length) continue;
    const extra = kind === "post"
      ? `AND NOT x.hidden AND (x.group_id IS NULL OR EXISTS (
           SELECT 1 FROM groups g WHERE g.id = x.group_id AND (
             g.visibility = 'public' OR EXISTS (
               SELECT 1 FROM group_members gm
               WHERE gm.group_id = x.group_id AND gm.user_id = $1))))`
      : "";
    const result = await pool.query(
      `INSERT INTO post_views (kind, target_id, viewer_id)
       SELECT '${kind}', x.id, $1 FROM ${TABLES[kind]} x
       WHERE x.id = ANY($2::bigint[]) AND x.status = 'approved'
         AND x.author_id <> $1
         AND NOT EXISTS (SELECT 1 FROM blocks b
                          WHERE (b.blocker_id = $1 AND b.blocked_id = x.author_id)
                             OR (b.blocker_id = x.author_id AND b.blocked_id = $1))
         ${extra}
       ON CONFLICT DO NOTHING RETURNING target_id`,
      [user.id, ids]);
    recorded += result.rowCount;
  }
  return recorded;
}

// Limpeza ao excluir o post de vez (a tabela é polimórfica, sem FK
// para o post; as listagens também só contam posts existentes).
async function deleteViews(client, kind, id) {
  await (client || pool).query(
    "DELETE FROM post_views WHERE kind = $1 AND target_id = $2", [kind, id]);
}

module.exports = {
  KINDS, viewCountSelect, canSeeViews, stripViews,
  authorTotalViews, authorTotalViewsMap, recordViews, deleteViews
};
