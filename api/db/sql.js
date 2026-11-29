// Pequenos auxiliares para montar SQL parametrizado sem ORM.

/** Acumula condições WHERE com parâmetros posicionais ($1, $2, ...). */
class Where {
    constructor() {
        this.conditions = [];
        this.params = [];
    }

    /** Adiciona um parâmetro e devolve o seu marcador ($n). */
    param(value) {
        this.params.push(value);
        return `$${this.params.length}`;
    }

    /** `add('space_id = ?', 3)` — cada `?` recebe o próximo valor informado. */
    add(fragment, ...values) {
        let index = 0;
        this.conditions.push(fragment.replace(/\?/g, () => this.param(values[index++])));
        return this;
    }

    toString() {
        return this.conditions.length ? `WHERE ${this.conditions.join(' AND ')}` : '';
    }
}

/** Monta `SET a = $1, b = $2` a partir de um objeto com as colunas alteradas. */
function setClause(changes, params) {
    return Object.entries(changes)
        .map(([column, value]) => {
            params.push(value);
            return `${column} = $${params.length}`;
        })
        .join(', ');
}

function escapeLike(text) {
    return String(text).replace(/[\\%_]/g, (char) => `\\${char}`);
}

function trimOrNull(value) {
    if (value === undefined || value === null) return value;
    return typeof value === 'string' ? value.trim() : value;
}

module.exports = { Where, setClause, escapeLike, trimOrNull };
