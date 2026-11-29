const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../config/database');
const { USER_COLUMNS, exists, findOne, count } = require('../db/repositories');
const { Where, setClause, trimOrNull } = require('../db/sql');
const asyncHandler = require('../utils/asyncHandler');
const { parseId, parsePositiveInteger } = require('../utils/ids');
const { value } = require('../utils/canonicalize');
const { addNameFilter, addBusinessDateFilter } = require('../utils/searchFilters');
const router = express.Router();

const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : (email ?? null));
const emptyToNull = (text) => (text === '' ? null : text);

async function validateCompany(companyId, res) {
    if (companyId === null || companyId === undefined || companyId === '') return null;
    const id = parsePositiveInteger(companyId);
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

async function list(res, where, orderBy) {
    const { rows } = await query(`SELECT ${USER_COLUMNS} FROM users ${where} ORDER BY ${orderBy}`, where.params);
    return res.json(rows);
}

router.get(
    '/',
    asyncHandler(async (req, res) => {
        const where = new Where();
        const name = req.query.name ?? req.query.nome;
        if (name !== undefined) addNameFilter(where, name, 'name');
        const date = req.query.date ?? req.query.data;
        if (date !== undefined && !addBusinessDateFilter(where, date, 'created_at'))
            return res.status(400).json({ mensagem: 'Data inválida' });
        return list(res, where, 'id');
    })
);
router.get(
    '/nome/:nome',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (!addNameFilter(where, req.params.nome, 'name')) return res.status(400).json({ mensagem: 'Nome inválido' });
        return list(res, where, 'name');
    })
);
router.get(
    '/data/:data',
    asyncHandler(async (req, res) => {
        const where = new Where();
        if (!addBusinessDateFilter(where, req.params.data, 'created_at'))
            return res.status(400).json({ mensagem: 'Data inválida' });
        return list(res, where, 'created_at');
    })
);
router.get(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        const user = await findOne('users', id, undefined, USER_COLUMNS);
        if (!user) return res.status(404).json({ mensagem: 'Usuário não encontrado' });
        return res.json(user);
    })
);
router.post(
    '/',
    asyncHandler(async (req, res) => {
        const companyId = await validateCompany(value(req.body, 'company_id', 'empresaId') ?? null, res);
        if (companyId === false) return;
        const password = value(req.body, 'password', 'senha');
        if (typeof password !== 'string' || !password)
            return res.status(400).json({ mensagem: 'password é obrigatório' });
        const { rows } = await query(
            `INSERT INTO users (name, email, password_hash, role, cpf_cnpj, company_id, phone)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${USER_COLUMNS}`,
            [
                trimOrNull(value(req.body, 'name', 'nome')) ?? null,
                normalizeEmail(value(req.body, 'email')),
                await bcrypt.hash(password, 12),
                value(req.body, 'role') || 'CLIENT',
                emptyToNull(trimOrNull(value(req.body, 'cpf_cnpj', 'cpfCnpj')) ?? null),
                companyId,
                emptyToNull(trimOrNull(value(req.body, 'phone', 'telefone')) ?? null)
            ]
        );
        return res.status(201).json(rows[0]);
    })
);

const updateUsuarioHandler = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
    if (!(await exists('users', id))) return res.status(404).json({ mensagem: 'Usuário não encontrado' });
    const update = {};
    if (['name', 'nome'].some((k) => req.body[k] !== undefined))
        update.name = trimOrNull(value(req.body, 'name', 'nome'));
    if (req.body.email !== undefined) update.email = normalizeEmail(req.body.email);
    if (req.body.role !== undefined) update.role = req.body.role;
    if (['cpf_cnpj', 'cpfCnpj'].some((k) => req.body[k] !== undefined))
        update.cpf_cnpj = emptyToNull(trimOrNull(value(req.body, 'cpf_cnpj', 'cpfCnpj')));
    if (['phone', 'telefone'].some((k) => req.body[k] !== undefined))
        update.phone = emptyToNull(trimOrNull(value(req.body, 'phone', 'telefone')));
    if (['company_id', 'empresaId'].some((k) => req.body[k] !== undefined)) {
        const companyId = await validateCompany(value(req.body, 'company_id', 'empresaId'), res);
        if (companyId === false) return;
        update.company_id = companyId;
    }
    const password = value(req.body, 'password', 'senha');
    if (password !== undefined && password !== '') update.password_hash = await bcrypt.hash(String(password), 12);

    if (!Object.keys(update).length) return res.json(await findOne('users', id, undefined, USER_COLUMNS));
    const params = [];
    const set = setClause(update, params);
    params.push(id);
    const { rows } = await query(
        `UPDATE users SET ${set} WHERE id = $${params.length} RETURNING ${USER_COLUMNS}`,
        params
    );
    return res.json(rows[0]);
});
router.put('/:id', updateUsuarioHandler);
router.patch('/:id', updateUsuarioHandler);
router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
        const id = parseId(req.params.id);
        if (id === null) return res.status(400).json({ mensagem: 'ID inválido' });
        if (!(await exists('users', id))) return res.status(404).json({ mensagem: 'Usuário não encontrado' });
        if (req.user?.id === id)
            return res.status(409).json({ mensagem: 'Não é possível excluir o próprio usuário autenticado.' });
        const reservas = await count('bookings', 'user_id', id);
        if (reservas)
            return res
                .status(409)
                .json({ mensagem: `Este usuário possui ${reservas} reserva(s) vinculada(s) e não pode ser excluído.` });
        await query('DELETE FROM users WHERE id = $1', [id]);
        return res.json({ mensagem: 'Usuário removido com sucesso' });
    })
);
module.exports = router;
