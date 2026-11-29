const test = require('node:test');
const assert = require('node:assert/strict');
const canonicalize = require('../utils/canonicalize');

test('adaptadores reconhecem campos antigos, mapeiam enums e hasheiam senha', async () => {
    const user = await canonicalize.user({
        id: 1,
        nome: 'João',
        email: 'joao@email.com',
        telefone: '123',
        senha: 'legada'
    });
    assert.equal(user.name, 'João');
    assert.equal(user.phone, '123');
    assert.equal(user.role, 'ADMIN');
    assert.match(user.password_hash, /^\$2[aby]\$/);
    const space = canonicalize.space({
        id: 1,
        nome: 'Sala',
        descricao: 'D',
        capacidade: 4,
        empresaId: 9,
        equipamentos: ['Projetor', ' Projetor ']
    });
    assert.deepEqual(
        [space.name, space.description, space.capacity, space.company_id, space.equipment],
        ['Sala', 'D', 4, 9, ['Projetor']]
    );
    const availability = canonicalize.availability({
        id: 1,
        espacoId: 1,
        data: '2026-11-15',
        horaInicio: '08:00',
        horaFim: '18:00'
    });
    assert.equal(availability.valid_on, '2026-11-15');
    assert.equal(availability.day_of_week, 0);
    assert.equal(canonicalize.normalizeStatus('confirmada'), 'APPROVED');
    const reservation = canonicalize.reservation({
        id: 1,
        usuarioId: 1,
        espacoId: 1,
        data: '2026-11-15',
        horaInicio: '10:00',
        horaFim: '12:00',
        status: 'pendente'
    });
    assert.ok(reservation.start_datetime instanceof Date);
    assert.equal(reservation.status, 'PENDING');
});

test('adaptadores não carregam campos internos do MongoDB', async () => {
    const user = await canonicalize.user({ id: 2, name: 'Ana', email: ' Ana@Email.com ', password: 'x' });
    assert.equal(user.email, 'ana@email.com');
    for (const key of Object.keys(user)) assert.ok(!key.startsWith('_'), `campo interno ${key}`);
    const company = canonicalize.company({ id: 1, nome: 'ACME', cnpj: '1', telefone: '2' });
    assert.equal(company.trade_name, 'ACME');
    for (const key of Object.keys(company)) assert.ok(!key.startsWith('_'), `campo interno ${key}`);
});
