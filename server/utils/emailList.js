// Liste d'adresses e-mail saisie dans un seul champ (virgules ou points-virgules) :
// adresses valides sans doublon (insensible à la casse) et entrées invalides à signaler.
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const parseEmailList = (raw) => {
  const valid = [];
  const invalid = [];
  const seen = new Set();
  for (const part of String(raw || '').split(/[,;]/)) {
    const email = part.trim();
    if (!email) continue;
    if (!EMAIL_RE.test(email)) {
      invalid.push(email);
      continue;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push(email);
  }
  return { valid, invalid };
};

module.exports = { parseEmailList };
