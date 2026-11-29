const { getBusinessDayBounds } = require('./reservationAvailability');
const { escapeLike } = require('../db/sql');

/**
 * Busca parcial por nome (ILIKE), sem diferenciar maiúsculas/minúsculas, em um ou mais campos.
 * Acrescenta a condição ao `where` e devolve true; devolve false se o termo for vazio.
 */
function addNameFilter(where, text, ...fields) {
    const term = String(text ?? '').trim();
    if (!term) return false;
    const marker = where.param(`%${escapeLike(term)}%`);
    where.conditions.push(`(${fields.map((field) => `${field} ILIKE ${marker}`).join(' OR ')})`);
    return true;
}

/** Intervalo [00:00, 24:00) de uma data AAAA-MM-DD no fuso de negócio (BUSINESS_TIMEZONE). */
function businessDateBounds(dateKey) {
    if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
    const check = new Date(`${dateKey}T12:00:00Z`);
    if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== dateKey) return null;
    return getBusinessDayBounds(dateKey);
}

/** Acrescenta `field` dentro do dia de negócio; devolve false se a data for inválida. */
function addBusinessDateFilter(where, dateKey, field) {
    const bounds = businessDateBounds(dateKey);
    if (!bounds) return false;
    where.add(`${field} >= ? AND ${field} < ?`, bounds.start, bounds.end);
    return true;
}

module.exports = { addNameFilter, businessDateBounds, addBusinessDateFilter };
