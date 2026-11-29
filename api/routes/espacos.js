const express = require('express');
const { query } = require('../config/database');
const { exists, findOne, count } = require('../db/repositories');
const { Where, setClause, trimOrNull } = require('../db/sql');
const asyncHandler = require('../utils/asyncHandler');
const { parseId, parsePositiveInteger } = require('../utils/ids');
const { value } = require('../utils/canonicalize');
const { addNameFilter } = require('../utils/searchFilters');
const router = express.Router();

async function checkCompany(raw, res) {
    if (raw === null || raw === undefined || raw === '') return null;
    const id = parsePositiveInteger(raw);
    if (id === null) {
        res.status(400).json({ mensagem: 'company_id inválido' });
        return false;
    }
    if (!(await exists('companies', id))) {
        res.status(404).json({ mensagem: 'Empresa não encontrada' });
        return false;
    }
    return id;
}
function normalizeEquipment(list) {
    return [...new Set(list.map((item) => String(item).trim()).filter(Boolean))];
}

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (req.query.company_id !== undefined || req.query.empresaId !== undefined) {
            const companyId = parsePositiveInteger(req.query.company_id ?? req.query.empresaId);
            if (companyId === null) return res.status(400).json({ mensagem: 'company_id inválido' });
            where.add('company_id = ?', companyId);
        }
        if (req.query.type !== undefined) where.add('type = ?', String(req.query.type));
        if (req.query.is_active !== undefined) where.add('is_active = ?', req.query.is_active === 'true');
        const name = req.query.name ?? req.query.nome;
        if (name !== undefined) addNameFilter(where, name, 'name');
        const { rows } = await query(`SELECT * FROM spaces ${where} ORDER BY id`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/nome/:nome',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (!addNameFilter(where, req.params.nome, 'name')) return res.status(400).json({ mensagem: 'Nome inválido' });
        const { rows } = await query(`SELECT * FROM spaces ${where} ORDER BY name`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const doc = await findOne('spaces', id);
        if (!doc) return res.status(404).json({ mensagem: 'Espaço não encontrado' });
        return res.json(doc);
    })
);
router.post(
    '/',
    asyncHandler(async (req, res) => {
        const companyId = await checkCompany(value(req.body, 'company_id', 'empresaId') ?? null, res);
        if (companyId === false) return;
        const equipment = value(req.body, 'equipment', 'equipamentos');
        if (equipment !== undefined && !Array.isArray(equipment))
            return res.status(400).json({ mensagem: 'equipment deve ser uma lista de textos' });
        const { rows } = await query(
            `INSERT INTO spaces (name, type, capacity, description, equipment, is_active, company_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [
                trimOrNull(value(req.body, 'name', 'nome')) ?? null,
                req.body.type || 'MEETING_ROOM',
                value(req.body, 'capacity', 'capacidade') ?? null,
                trimOrNull(value(req.body, 'description', 'descricao')) || '',
                normalizeEquipment(equipment || []),
                value(req.body, 'is_active', 'isActive') ?? true,
                companyId
            ]
        );
        return res.status(201).json(rows[0]);
    })
);

const updateHandler = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
    const current = await findOne('spaces', id);
    if (!current) return res.status(404).json({ mensagem: 'Espaço não encontrado' });
    const update = {};
    for (const [target, keys] of Object.entries({
        name: ['name', 'nome'],
        type: ['type'],
        capacity: ['capacity', 'capacidade'],
        description: ['description', 'descricao'],
        equipment: ['equipment', 'equipamentos'],
        is_active: ['is_active', 'isActive']
    })) {
        if (keys.some((k) => req.body[k] !== undefined)) update[target] = trimOrNull(value(req.body, ...keys));
    }
    if (update.equipment !== undefined) {
        if (!Array.isArray(update.equipment))
            return res.status(400).json({ mensagem: 'equipment deve ser uma lista de textos' });
        update.equipment = normalizeEquipment(update.equipment);
    }
    if (update.description === null) update.description = '';
    if (['company_id', 'empresaId'].some((k) => req.body[k] !== undefined)) {
        const companyId = await checkCompany(value(req.body, 'company_id', 'empresaId'), res);
        if (companyId === false) return;
        update.company_id = companyId;
    }
    if (!Object.keys(update).length) return res.json(current);
    const params = [];
    const set = setClause(update, params);
    params.push(id);
    const { rows } = await query(`UPDATE spaces SET ${set} WHERE id = $${params.length} RETURNING *`, params);
    return res.json(rows[0]);
});
router.put('/:id', updateHandler);
router.patch('/:id', updateHandler);
router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        if (!(await exists('spaces', id))) return res.status(404).json({ mensagem: 'Espaço não encontrado' });
        const [disponibilidades, reservas, bloqueios] = await Promise.all([
            count('space_availability', 'space_id', id),
            count('bookings', 'space_id', id),
            count('space_blocks', 'space_id', id)
        ]);
        if (disponibilidades || reservas || bloqueios) {
            return res.status(409).json({
                mensagem: `Este espaço possui ${disponibilidades} disponibilidade(s), ${reservas} reserva(s) e ${bloqueios} bloqueio(s) vinculados e não pode ser excluído. Considere marcá-lo como inativo.`
            });
        }
        await query('DELETE FROM spaces WHERE id = $1', [id]);
        return res.json({ mensagem: 'Espaço removido com sucesso' });
    })
);
module.exports = router;
