const test = require('node:test');
const assert = require('node:assert/strict');
const { emailKey, identityKey, cnpjKey, spaceNameKey } = require('../utils/uniqueKeys');
const errorHandler = require('../utils/errorHandler');

function respond(error) {
    const res = {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
    errorHandler(error, {}, res, () => {});
    return res;
}

test('normalização ignora caixa/espaços e pontuação de CPF/CNPJ', () => {
    assert.equal(emailKey('  Ana.Silva@Email.COM  '), 'ana.silva@email.com');
    assert.equal(identityKey('123.456.789-00'), '12345678900');
    assert.equal(cnpjKey('12.345.678/0001-90'), '12345678000190');
    assert.equal(spaceNameKey('  Sala   de Reunião '), 'sala de reunião');
    assert.equal(identityKey('   '), null);
    assert.equal(identityKey('CPF pendente'), 'cpf pendente');
});

test('violações de unicidade do PostgreSQL viram 409 com mensagem amigável', () => {
    const cases = {
        uniq_user_email_key: /e-mail/,
        uniq_user_cpf_cnpj_key: /CPF\/CNPJ/,
        uniq_company_cnpj_key: /CNPJ/,
        uniq_space_company_name: /espaço com esse nome/,
        uniq_availability_recurring: /disponibilidade/,
        uniq_availability_date: /disponibilidade/
    };
    for (const [constraint, message] of Object.entries(cases)) {
        const res = respond({ code: '23505', constraint });
        assert.equal(res.statusCode, 409, constraint);
        assert.match(res.body.mensagem, message);
    }
});

test('sobreposição (exclusion), FK e validação mapeiam para 409/409/400', () => {
    assert.equal(respond({ code: '23P01', constraint: 'bookings_no_overlap' }).statusCode, 409);
    assert.equal(respond({ code: '23503' }).statusCode, 409);
    assert.equal(respond({ code: '23502', column: 'name', message: 'null value' }).statusCode, 400);
    assert.equal(respond({ code: '23514', message: 'check' }).statusCode, 400);
    assert.equal(respond({ code: '22P02', message: 'invalid input' }).statusCode, 400);
});
