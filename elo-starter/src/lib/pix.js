// Pix estático (BR Code / padrão EMV do Banco Central), sem valor
// fixo: quem doa escolhe o valor no aplicativo do banco.

function field(id, value) {
  const len = String(value.length).padStart(2, "0");
  return id + len + value;
}

// CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), o do BR Code.
function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function pixPayload({ key, name = "ELO", city = "SAO PEDRO DA ALDEIA" }) {
  const cleanName = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().slice(0, 25);
  // Campo cidade do BR Code: máximo 15 caracteres, sem acentos.
  const cleanCity = city.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().slice(0, 15);
  const merchantAccount = field("00", "br.gov.bcb.pix") + field("01", key);
  const additionalData = field("05", "***");
  const payload =
    field("00", "01") +              // formato do payload
    field("26", merchantAccount) +   // conta Pix
    field("52", "0000") +            // categoria do recebedor
    field("53", "986") +             // moeda: real (BRL)
    field("58", "BR") +              // país
    field("59", cleanName) +         // nome do recebedor
    field("60", cleanCity) +         // cidade do recebedor
    field("62", additionalData) +    // dados adicionais (txid ***)
    "6304";                          // CRC16 a seguir
  return payload + crc16(payload);
}

module.exports = { pixPayload, crc16 };
