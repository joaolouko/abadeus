const { pool, query, withTransaction } = require('../config/database');

const BUSINESS_TIMEZONE = process.env.BUSINESS_TIMEZONE || 'America/Sao_Paulo';
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const activeStatuses = ['PENDING', 'APPROVED'];
const zonedFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
});
const dateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

function partsInZone(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    return Object.fromEntries(
        zonedFormatter
            .formatToParts(date)
            .filter((part) => part.type !== 'literal')
            .map(({ type, value: partValue }) => [type, partValue])
    );
}

function getZonedDateTime(value) {
    const date = value instanceof Date ? value : new Date(value);
    const parts = partsInZone(date);
    if (!parts) return null;
    const millisecond = date.getUTCMilliseconds();
    return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        dayOfWeek: WEEKDAY_INDEX[parts.weekday],
        minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60 + millisecond / 60000
    };
}

function zonedDateTimeToUtc(dateKey, time = '00:00') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
    const [year, month, day] = dateKey.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
    let guess = desiredUtc;
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const parts = partsInZone(new Date(guess));
        if (!parts) return null;
        const observedUtc = Date.UTC(
            Number(parts.year),
            Number(parts.month) - 1,
            Number(parts.day),
            Number(parts.hour),
            Number(parts.minute),
            Number(parts.second)
        );
        const difference = desiredUtc - observedUtc;
        guess += difference;
        if (difference === 0) break;
    }
    const result = new Date(guess);
    const zoned = getZonedDateTime(result);
    if (!zoned || zoned.date !== dateKey || Math.floor(zoned.minuteOfDay) !== hour * 60 + minute) return null;
    return result;
}

function getBusinessDayBounds(dateKey) {
    const start = zonedDateTimeToUtc(dateKey, '00:00');
    const date = new Date(`${dateKey}T12:00:00Z`);
    if (!start || Number.isNaN(date.getTime())) return null;
    date.setUTCDate(date.getUTCDate() + 1);
    const nextDateKey = date.toISOString().slice(0, 10);
    const end = zonedDateTimeToUtc(nextDateKey, '00:00');
    return end ? { start, end } : null;
}

function parseTimeToMinutes(value) {
    const match = /^(?:([01]\d|2[0-3])):([0-5]\d)$/.exec(String(value || ''));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function fitsAvailability(start, end, availability) {
    if (!start || !end || start.date !== end.date) return false;
    if (availability.valid_on) {
        if (availability.valid_on !== start.date) return false;
    } else if (availability.day_of_week !== start.dayOfWeek) {
        return false;
    }
    const opensAt = parseTimeToMinutes(availability.start_time);
    const closesAt = parseTimeToMinutes(availability.end_time);
    if (opensAt === null || closesAt === null || closesAt <= opensAt) return false;
    return start.minuteOfDay >= opensAt && end.minuteOfDay <= closesAt;
}

/**
 * Solicitantes externos (perfil CLIENT — autônomos, pesquisadores e empresas) só podem reservar dentro de
 * janelas com is_external_allowed = true. Perfis internos (ADMIN/RECEPTION) usam qualquer janela.
 * Sem usuário identificado, aplica-se a regra mais restritiva (externo).
 */
async function isExternalUser(userId, db = pool) {
    if (userId === null || userId === undefined) return true;
    const user = (await query('SELECT role FROM users WHERE id = $1', [Number(userId)], db)).rows[0];
    return !user || user.role === 'CLIENT';
}

async function validateReservationAvailability(
    { spaceId, userId = null, start, end, status = 'PENDING', excludeId = null },
    db = pool
) {
    if (
        !(start instanceof Date) ||
        !(end instanceof Date) ||
        !Number.isFinite(start.getTime()) ||
        !Number.isFinite(end.getTime())
    ) {
        return { status: 400, message: 'Data e horário de início e fim são obrigatórios e devem ser válidos.' };
    }
    if (end <= start) return { status: 400, message: 'end_datetime deve ser posterior a start_datetime' };
    if (!activeStatuses.includes(status)) return null;

    const space = (await query('SELECT id, is_active FROM spaces WHERE id = $1', [Number(spaceId)], db)).rows[0];
    if (!space) return { status: 404, message: 'Espaço não encontrado.' };
    if (!space.is_active)
        return { status: 409, message: 'Este espaço está inativo e não pode receber novas reservas.' };

    const localStart = getZonedDateTime(start);
    const localEnd = getZonedDateTime(end);
    if (!localStart || !localEnd) return { status: 400, message: 'Data e horário inválidos.' };
    if (localStart.date !== localEnd.date) {
        return { status: 409, message: 'A reserva deve iniciar e terminar no mesmo dia de disponibilidade.' };
    }

    const { rows: windows } = await query(
        `SELECT * FROM space_availability
         WHERE space_id = $1 AND (valid_on = $2 OR (valid_on IS NULL AND day_of_week = $3))`,
        [Number(spaceId), localStart.date, localStart.dayOfWeek],
        db
    );
    const fitting = windows.filter((window) => fitsAvailability(localStart, localEnd, window));
    if (!fitting.length) {
        return {
            status: 409,
            message:
                'O horário solicitado, incluindo sua duração, está fora da disponibilidade cadastrada para este espaço.'
        };
    }
    if (await isExternalUser(userId, db)) {
        if (!fitting.some((window) => window.is_external_allowed)) {
            return {
                status: 409,
                message:
                    'Este horário é reservado para uso interno e não está liberado para solicitantes externos (is_external_allowed).'
            };
        }
    }

    const block = (
        await query(
            `SELECT kind, title FROM space_blocks
             WHERE space_id = $1 AND start_datetime < $3 AND end_datetime > $2 LIMIT 1`,
            [Number(spaceId), start, end],
            db
        )
    ).rows[0];
    if (block)
        return {
            status: 409,
            message: `O espaço está bloqueado nesse intervalo (${block.kind === 'MAINTENANCE' ? 'manutenção' : 'evento interno'}: ${block.title}).`
        };

    const conflict = (
        await query(
            `SELECT id FROM bookings
             WHERE space_id = $1 AND status = ANY($2) AND start_datetime < $4 AND end_datetime > $3
               AND ($5::int IS NULL OR id <> $5)
             LIMIT 1`,
            [Number(spaceId), activeStatuses, start, end, excludeId],
            db
        )
    ).rows[0];
    if (conflict)
        return {
            status: 409,
            message: `O espaço já possui uma reserva ativa (#${conflict.id}) com horário sobreposto.`
        };
    return null;
}

/**
 * Abre uma transação e trava (SELECT ... FOR UPDATE) as linhas dos espaços envolvidos, em ordem
 * crescente de id para evitar deadlocks. Serializa "verificar conflito + gravar" entre requisições
 * concorrentes — inclusive com várias instâncias da API. `operation` recebe o cliente da transação
 * e deve usá-lo em todas as consultas.
 */
async function withSpaceLocks(spaceIds, operation) {
    const ids = [...new Set(spaceIds.map(Number).filter(Number.isSafeInteger))].sort((a, b) => a - b);
    return withTransaction(async (client) => {
        if (ids.length) await client.query('SELECT id FROM spaces WHERE id = ANY($1) ORDER BY id FOR UPDATE', [ids]);
        return operation(client);
    });
}

module.exports = {
    BUSINESS_TIMEZONE,
    getZonedDateTime,
    zonedDateTimeToUtc,
    getBusinessDayBounds,
    parseTimeToMinutes,
    fitsAvailability,
    validateReservationAvailability,
    withSpaceLocks
};
