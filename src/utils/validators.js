const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const esUuidValido = (valor) => {
    if (typeof valor !== 'string') return false;
    return UUID_REGEX.test(valor.trim());
};

export const normalizarTexto = (texto) => {
    if (texto === null || texto === undefined) return '';
    return String(texto)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' ');
};
