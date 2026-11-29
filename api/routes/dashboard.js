const express = require('express');
const { query } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const {
    BUSINESS_TIMEZONE,
    getZonedDateTime,
    zonedDateTimeToUtc,
    getBusinessDayBounds,
    parseTimeToMinutes
} = require('../utils/reservationAvailability');
const router = express.Router();
const weekdayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TIMEZONE, weekday: 'short' });
const weekdayIndex = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function mergeIntervals(intervals) {
    const sorted = intervals.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
    const result = [];
    for (const interval of sorted) {
        const last = result.at(-1);
        if (!last || interval[0] > last[1]) result.push([...interval]);
        else last[1] = Math.max(last[1], interval[1]);
    }
    return result;
}
function subtractIntervals(source, cuts) {
    let result = source.map((range) => [...range]);
    for (const [cutStart, cutEnd] of mergeIntervals(cuts)) {
        result = result.flatMap(([start, end]) => {
            if (cutEnd <= start || cutStart >= end) return [[start, end]];
            const pieces = [];
            if (cutStart > start) pieces.push([start, cutStart]);
            if (cutEnd < end) pieces.push([cutEnd, end]);
            return pieces;
        });
    }
    return result;
}
function intervalsForWindows(windows) {
    return mergeIntervals(
        windows
            .map((window) => [parseTimeToMinutes(window.start_time), parseTimeToMinutes(window.end_time)])
            .filter(([start, end]) => start !== null && end !== null)
    );
}
function localInterval(record) {
    const start = getZonedDateTime(record.start_datetime);
    const end = getZonedDateTime(record.end_datetime);
    if (!start || !end) return null;
    return [start.date, start.minuteOfDay, end.date, end.minuteOfDay];
}

const rowsOf = (result) => result.rows;

router.get(
    '/stats',
    asyncHandler(async (_req, res) => {
        const now = new Date();
        const localNow = getZonedDateTime(now);
        const [year, month] = localNow.date.split('-').map(Number);
        const monthStartKey = `${year}-${String(month).padStart(2, '0')}-01`;
        const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const monthEndKey = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        const monthBounds = {
            start: getBusinessDayBounds(monthStartKey).start,
            end: getBusinessDayBounds(monthEndKey).end
        };

        const [counts, approved, ultimasReservas, activeSpaces, windows, blocks] = await Promise.all([
            query(`SELECT
                (SELECT COUNT(*) FROM users) AS usuarios,
                (SELECT COUNT(*) FROM companies) AS empresas,
                (SELECT COUNT(*) FROM spaces) AS espacos,
                (SELECT COUNT(*) FROM spaces WHERE is_active) AS "espacosAtivos",
                (SELECT COUNT(*) FROM space_availability) AS disponibilidades,
                (SELECT COUNT(*) FROM bookings) AS reservas,
                (SELECT COUNT(*) FROM bookings WHERE status = 'PENDING') AS "pendingReservations"`).then(
                (result) => result.rows[0]
            ),
            query(
                `SELECT * FROM bookings
                 WHERE status = 'APPROVED' AND start_datetime < $2 AND end_datetime > $1`,
                [monthBounds.start, monthBounds.end]
            ).then(rowsOf),
            query(
                `SELECT b.*,
                        COALESCE(u.name, 'Usuário #' || b.user_id) AS user_name,
                        COALESCE(s.name, 'Espaço #' || b.space_id) AS space_name
                 FROM bookings b
                 LEFT JOIN users u ON u.id = b.user_id
                 LEFT JOIN spaces s ON s.id = b.space_id
                 ORDER BY b.id DESC
                 LIMIT 5`
            ).then(rowsOf),
            query('SELECT id, name FROM spaces WHERE is_active').then(rowsOf),
            query('SELECT * FROM space_availability').then(rowsOf),
            query('SELECT * FROM space_blocks WHERE start_datetime < $2 AND end_datetime > $1', [
                monthBounds.start,
                monthBounds.end
            ]).then(rowsOf)
        ]);

        const approvedForMonth = approved.filter((item) => localInterval(item));
        const hoursUsed = approvedForMonth.reduce((sum, booking) => {
            const start = Math.max(booking.start_datetime.getTime(), monthBounds.start.getTime());
            const end = Math.min(booking.end_datetime.getTime(), monthBounds.end.getTime());
            return sum + Math.max(0, end - start) / 3600000;
        }, 0);

        let availableMinutes = 0;
        const spaceIds = new Set(activeSpaces.map((space) => space.id));
        for (let day = 1; day <= lastDay; day += 1) {
            const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const localInstant = zonedDateTimeToUtc(date, '12:00');
            const weekday = localInstant
                ? weekdayIndex[weekdayFormatter.format(localInstant)]
                : new Date(Date.UTC(year, month - 1, day)).getUTCDay();
            const dayBlocks = blocks
                .map((block) => ({ space_id: block.space_id, range: localInterval(block) }))
                .filter(({ range }) => range && range[0] <= date && range[2] >= date);
            for (const spaceId of spaceIds) {
                const applicable = windows.filter(
                    (window) =>
                        window.space_id === spaceId &&
                        (window.valid_on ? window.valid_on === date : window.day_of_week === weekday)
                );
                const cuts = dayBlocks
                    .filter((block) => block.space_id === spaceId)
                    .map(({ range }) => [range[0] < date ? 0 : range[1], range[2] > date ? 1440 : range[3]]);
                const free = subtractIntervals(intervalsForWindows(applicable), cuts);
                availableMinutes += free.reduce((sum, [start, end]) => sum + end - start, 0);
            }
        }
        const occupancyRate = availableMinutes ? Math.round(((hoursUsed * 60) / availableMinutes) * 1000) / 10 : 0;
        const demand = Array.from({ length: 24 }, (_, hour) => ({
            hour: `${String(hour).padStart(2, '0')}:00`,
            reservations: 0
        }));
        for (const booking of approvedForMonth) {
            const local = getZonedDateTime(booking.start_datetime);
            if (local) {
                const bucket = demand[Math.floor(local.minuteOfDay / 60)];
                if (bucket) bucket.reservations += 1;
            }
        }
        const peakHours = demand
            .filter((entry) => entry.reservations > 0)
            .sort((a, b) => b.reservations - a.reservations || a.hour.localeCompare(b.hour))
            .slice(0, 5);

        return res.json({
            ...counts,
            hoursUsed: Math.round(hoursUsed * 10) / 10,
            occupancyRate,
            availableHours: Math.round((availableMinutes / 60) * 10) / 10,
            peakHours,
            period: { start: monthStartKey, end: monthEndKey, timezone: BUSINESS_TIMEZONE },
            ultimasReservas
        });
    })
);
module.exports = router;
