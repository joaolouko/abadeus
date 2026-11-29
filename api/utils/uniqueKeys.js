// Normalizações equivalentes às expressões dos índices únicos em db/schema.sql.
// O banco garante a unicidade; estas funções servem para importação/migração e para testes.

function normalizeText(value) {
    if (value === null || value === undefined) return null;
    const normalized = String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
    return normalized || null;
}

function digitsOnly(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    return digits || null;
}

function emailKey(value) {
    return normalizeText(value);
}

function identityKey(value) {
    return digitsOnly(value) ?? normalizeText(value);
}

function cnpjKey(value) {
    return digitsOnly(value) ?? normalizeText(value);
}

function spaceNameKey(value) {
    return normalizeText(value);
}

module.exports = { normalizeText, digitsOnly, emailKey, identityKey, cnpjKey, spaceNameKey };
