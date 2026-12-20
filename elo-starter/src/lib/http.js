// Express 4 não captura erros de funções async sozinho; este wrapper repassa o erro ao tratador.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Aceita só IDs numéricos positivos (BIGINT vem como texto do PostgreSQL).
function parseId(value) {
  const s = String(value ?? "");
  return /^[1-9]\d{0,17}$/.test(s) ? s : null;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { wrap, parseId, HttpError };
