const express = require('express');
const { query } = require('../config/database');
const { findOne, count } = require('../db/repositories');
const { Where, setClause, trimOrNull } = require('../db/sql');
const asyncHandler = require('../utils/asyncHandler');
const { parseId } = require('../utils/ids');
const { value } = require('../utils/canonicalize');
const { addNameFilter, addBusinessDateFilter } = require('../utils/searchFilters');
const router = express.Router();

const NAME_FIELDS = ['corporate_name', 'trade_name'];
const lowerOrNull = (email) => (typeof email === 'string' ? email.trim().toLowerCase() || null : (email ?? null));

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const where = new Where();
        const name = req.query.name ?? req.query.nome;
        if (name !== undefined) addNameFilter(where, name, ...NAME_FIELDS);
        const date = req.query.date ?? req.query.data;
        if (date !== undefined && !addBusinessDateFilter(where, date, 'created_at'))
            return res.status(400).json({ mensagem: 'Data inválida' });
        const { rows } = await query(`SELECT * FROM companies ${where} ORDER BY id`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/nome/:nome',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (!addNameFilter(where, req.params.nome, ...NAME_FIELDS))
            return res.status(400).json({ mensagem: 'Nome inválido' });
        const { rows } = await query(`SELECT * FROM companies ${where} ORDER BY corporate_name`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/data/:data',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (!addBusinessDateFilter(where, req.params.data, 'created_at'))
            return res.status(400).json({ mensagem: 'Data inválida' });
        const { rows } = await query(`SELECT * FROM companies ${where} ORDER BY created_at`, where.params);
        return res.json(rows);
    })
);
router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const empresa = await findOne('companies', id);
        if (!empresa) return res.status(404).json({ mensagem: 'Empresa não encontrada' });
        return res.json(empresa);
    })
);
router.post(
    '/',
    asyncHandler(async (req, res) => {
        const corporate = trimOrNull(value(req.body, 'corporate_name', 'corporateName', 'nome')) ?? null;
        const { rows } = await query(
            `INSERT INTO companies (corporate_name, trade_name, cnpj, phone, email)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [
                corporate,
                trimOrNull(value(req.body, 'trade_name', 'tradeName')) || corporate,
                trimOrNull(value(req.body, 'cnpj')) ?? null,
                trimOrNull(value(req.body, 'phone', 'telefone')) ?? null,
                lowerOrNull(value(req.body, 'email'))
            ]
        );
        return res.status(201).json(rows[0]);
    })
);

const updateHandler = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
    const current = await findOne('companies', id);
    if (!current) return res.status(404).json({ mensagem: 'Empresa não encontrada' });
    const update = {};
    if (['corporate_name', 'corporateName', 'nome'].some((k) => req.body[k] !== undefined))
        update.corporate_name = trimOrNull(value(req.body, 'corporate_name', 'corporateName', 'nome'));
    if (['trade_name', 'tradeName'].some((k) => req.body[k] !== undefined))
        update.trade_name = trimOrNull(value(req.body, 'trade_name', 'tradeName'));
    else if (req.body.nome !== undefined && req.body.corporate_name === undefined)
        update.trade_name = trimOrNull(req.body.nome);
    if (req.body.cnpj !== undefined) update.cnpj = trimOrNull(req.body.cnpj);
    if (['phone', 'telefone'].some((k) => req.body[k] !== undefined))
        update.phone = trimOrNull(value(req.body, 'phone', 'telefone'));
    if (req.body.email !== undefined) update.email = lowerOrNull(req.body.email);
    if (!Object.keys(update).length) return res.json(current);
    const params = [];
    const set = setClause(update, params);
    params.push(id);
    const { rows } = await query(`UPDATE companies SET ${set} WHERE id = $${params.length} RETURNING *`, params);
    return res.json(rows[0]);
});
router.put('/:id', updateHandler);
router.patch('/:id', updateHandler);
router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        if (!(await findOne('companies', id, undefined, 'id')))
            return res.status(404).json({ mensagem: 'Empresa não encontrada' });
        const [espacos, usuarios] = await Promise.all([
            count('spaces', 'company_id', id),
            count('users', 'company_id', id)
        ]);
        if (espacos || usuarios) {
            return res.status(409).json({
                mensagem: `Esta empresa possui ${espacos} espaço(s) e ${usuarios} usuário(s) vinculados e não pode ser excluída.`
            });
        }
        await query('DELETE FROM companies WHERE id = $1', [id]);
        return res.json({ mensagem: 'Empresa removida com sucesso' });
    })
);
module.exports = router;
