const UF = new Set([
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG",
  "PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

function clean(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

// Devolve uma mensagem de erro ou null se a senha for aceitável.
function validatePassword(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "A senha precisa ter pelo menos 8 caracteres.";
  }
  // bcrypt só considera os primeiros 72 bytes; recusamos acima disso para não truncar em silêncio.
  if (Buffer.byteLength(password, "utf8") > 72) {
    return "A senha é longa demais (máximo de 72 bytes).";
  }
  if (/^(.)\1+$/.test(password) || ["12345678", "password", "senha123", "123456789"].includes(password.toLowerCase())) {
    return "Escolha uma senha menos previsível.";
  }
  return null;
}

function validateLocation(input, errors) {
  const city = clean(input.city);
  if (city.length > 100) errors.city = "Cidade muito longa.";
  const state = clean(input.state).toUpperCase();
  if (state && !UF.has(state)) errors.state = "Estado inválido.";
  const church = clean(input.church_name);
  if (church.length > 160) errors.church_name = "Nome da igreja muito longo.";
  return { city: city || null, state: state || null, church_name: church || null };
}

function validateRegistration(input = {}) {
  const errors = {};

  const name = clean(input.name);
  if (name.length < 2 || name.length > 80) {
    errors.name = "Informe seu nome (2 a 80 caracteres).";
  }

  const username = clean(input.username).replace(/^@/, "").toLowerCase();
  if (!USERNAME_RE.test(username)) {
    errors.username = "Use de 3 a 30 letras minúsculas, números ou _ (sem espaços).";
  }

  const email = clean(input.email).toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    errors.email = "Informe um e-mail válido.";
  }

  const password = typeof input.password === "string" ? input.password : "";
  const passwordError = validatePassword(password);
  if (passwordError) errors.password = passwordError;

  if (input.accept_terms !== true) {
    errors.accept_terms = "Aceite os Termos de Uso, a Política de Privacidade e as Diretrizes da Comunidade para continuar.";
  }

  if (input.confirm_age !== true) {
    errors.confirm_age = "Confirme sua idade para continuar.";
  }

  const location = validateLocation(input, errors);

  return { errors, values: { name, username, email, password, ...location } };
}

function validateProfile(input = {}) {
  const errors = {};
  const name = clean(input.name);
  if (name.length < 2 || name.length > 80) errors.name = "Informe seu nome (2 a 80 caracteres).";

  const bio = typeof input.bio === "string" ? input.bio.trim() : "";
  if (bio.length > 280) errors.bio = "A bio pode ter até 280 caracteres.";

  const location = validateLocation(input, errors);
  return { errors, values: { name, bio: bio || null, ...location } };
}

module.exports = { validateRegistration, validateProfile, validatePassword, clean, UF };
