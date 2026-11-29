// Traduz erros do PostgreSQL (códigos SQLSTATE) em respostas HTTP.
const UNIQUE_MESSAGES = {
    uniq_user_email_key: 'Este e-mail já está cadastrado em outro usuário.',
    uniq_user_cpf_cnpj_key: 'Este CPF/CNPJ já está cadastrado em outro usuário.',
    uniq_company_cnpj_key: 'Este CNPJ já está cadastrado em outra empresa.',
    uniq_space_company_name: 'Já existe um espaço com esse nome cadastrado nesta empresa.',
    uniq_availability_recurring: 'Esta disponibilidade já está cadastrada para o mesmo espaço e período.',
    uniq_availability_date: 'Esta disponibilidade já está cadastrada para o mesmo espaço e período.'
};

function constraintMessage(error) {
    switch (error.code) {
        case '23505':
            return UNIQUE_MESSAGES[error.constraint] || 'Já existe um cadastro com estes dados únicos.';
        case '23P01':
            return 'O espaço já possui uma reserva ativa com horário sobreposto.';
        case '23503':
            return 'O registro está vinculado a outros cadastros ou referencia um cadastro inexistente.';
        default:
            return null;
    }
}

// not_null, check, invalid_text_representation, datetime, numeric_out_of_range, string_too_long, array/value errors
const VALIDATION_CODES = new Set(['23502', '23514', '22P02', '22007', '22008', '22003', '22001', '2202E', '22023']);

function errorHandler(error, _req, res, _next) {
    if (error.status === 409 || error.status === 400) return res.status(error.status).json({ mensagem: error.message });
    const conflict = constraintMessage(error);
    if (conflict) return res.status(409).json({ mensagem: conflict });
    if (VALIDATION_CODES.has(error.code)) {
        const detail = error.column ? `${error.column}: ${error.message}` : error.message;
        return res.status(400).json({ mensagem: 'Dados inválidos', erro: detail });
    }
    if (error.type === 'entity.parse.failed') return res.status(400).json({ mensagem: 'JSON inválido' });
    console.error(`Erro interno${error.name ? ` (${error.name})` : ''}${error.code ? ` [${error.code}]` : ''}`);
    return res.status(500).json({ mensagem: 'Erro interno do servidor' });
}

module.exports = errorHandler;
module.exports.constraintMessage = constraintMessage;
