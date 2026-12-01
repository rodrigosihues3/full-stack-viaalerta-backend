import { pool } from '../config/db.js';
import { esUuidValido, normalizarTexto } from '../utils/validators.js';

const TIPOS_ENTIDAD_VALIDOS = ['MUNICIPALIDAD', 'EMPRESA_ESTATAL'];

const crearError = (mensaje, statusCode = 400) => {
    const error = new Error(mensaje);
    error.statusCode = statusCode;
    return error;
};

const normalizarDistritosCobertura = (distritos) => {
    if (distritos === undefined || distritos === null) {
        return [];
    }

    let lista = [];
    if (Array.isArray(distritos)) {
        lista = distritos;
    } else if (typeof distritos === 'string') {
        lista = distritos.split(',');
    } else {
        throw crearError('El campo distritos_cobertura debe ser un arreglo de textos', 400);
    }

    return [...new Set(lista.map((d) => normalizarTexto(d)).filter(Boolean))];
};

const validarTipoEntidad = (tipo, valorDefecto = 'MUNICIPALIDAD') => {
    if (tipo === undefined || tipo === null || String(tipo).trim() === '') {
        return valorDefecto;
    }
    const normalizado = String(tipo).trim().toUpperCase();
    if (!TIPOS_ENTIDAD_VALIDOS.includes(normalizado)) {
        throw crearError(`Tipo de entidad inválido. Valores permitidos: ${TIPOS_ENTIDAD_VALIDOS.join(', ')}`, 400);
    }
    return normalizado;
};

const validarCoordenadaOpcional = (valor, nombre, min, max) => {
    if (valor === undefined || valor === null || valor === '') {
        return null;
    }
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero < min || numero > max) {
        throw crearError(`El campo ${nombre} debe ser un número válido entre ${min} y ${max}`, 400);
    }
    return numero;
};

export const obtenerEntidades = async (incluirInactivas = false) => {
    const condicion = incluirInactivas ? '' : 'WHERE activa = true';
    const { rows } = await pool.query(
        `SELECT id, ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia, latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura, creado_en
         FROM entidades_publicas
         ${condicion}
         ORDER BY nombre_oficial ASC`
    );
    return rows.map((r) => ({ ...r, activo: r.activa }));
};

export const obtenerEntidadPorId = async (id) => {
    if (!esUuidValido(id)) {
        throw crearError('El identificador de la entidad no es un UUID válido', 400);
    }

    const { rows } = await pool.query(
        `SELECT id, ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia, latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura, creado_en
         FROM entidades_publicas
         WHERE id = $1`,
        [id]
    );

    if (rows.length === 0) {
        throw crearError('Entidad no encontrada', 404);
    }

    return { ...rows[0], activo: rows[0].activa };
};

export const obtenerCategorias = async () => {
    const { rows } = await pool.query(
        `SELECT id, nombre, severidad_defecto, icono_identificador, entidad_responsable_id
         FROM categorias_incidentes
         ORDER BY id ASC`
    );
    return rows;
};

export const crearEntidad = async (datos = {}) => {
    const nombreOficial = (datos.nombre_oficial || datos.nombre || '').trim();
    if (!nombreOficial) {
        throw crearError('El nombre oficial de la entidad es obligatorio', 400);
    }

    const jurisdiccion = (datos.jurisdiccion_competencia || datos.jurisdiccion || '').trim();
    if (!jurisdiccion) {
        throw crearError('La jurisdicción o competencia es obligatoria', 400);
    }

    const tipo = validarTipoEntidad(datos.tipo, 'MUNICIPALIDAD');
    const latitud = validarCoordenadaOpcional(datos.latitud, 'latitud', -90, 90);
    const longitud = validarCoordenadaOpcional(datos.longitud, 'longitud', -180, 180);

    let sigla = (datos.sigla || '').trim().toUpperCase();
    if (!sigla) {
        const palabras = nombreOficial.split(/\s+/).filter((p) => p.length > 2);
        sigla = palabras.length > 1
            ? palabras.map((p) => p[0]).join('').substring(0, 10).toUpperCase()
            : nombreOficial.substring(0, 8).toUpperCase();
    }

    const ruc = datos.ruc ? String(datos.ruc).trim() : null;
    if (ruc && !/^\d{11}$/.test(ruc)) {
        throw crearError('El RUC debe tener exactamente 11 dígitos numéricos', 400);
    }

    let telefono = datos.telefono_emergencia || null;
    let correo = datos.correo_despacho || null;

    if (datos.contacto) {
        if (typeof datos.contacto === 'object') {
            telefono = datos.contacto.telefono || telefono;
            correo = datos.contacto.email || datos.contacto.correo || correo;
        } else if (typeof datos.contacto === 'string') {
            if (datos.contacto.includes('@')) {
                correo = datos.contacto.trim();
            } else {
                telefono = datos.contacto.trim();
            }
        }
    }

    if (!correo) {
        correo = `contacto@${sigla.toLowerCase().replace(/[^a-z0-9]/g, '')}.gob.pe`;
    }

    const activa = datos.activa !== undefined
        ? Boolean(datos.activa)
        : (datos.activo !== undefined ? Boolean(datos.activo) : true);

    const distritosCobertura = normalizarDistritosCobertura(datos.distritos_cobertura);

    const { rows } = await pool.query(
        `INSERT INTO entidades_publicas (
            ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia, latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia, latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura, creado_en`,
        [ruc, sigla, nombreOficial, tipo, jurisdiccion, latitud, longitud, telefono, correo, activa, distritosCobertura]
    );

    return { ...rows[0], activo: rows[0].activa };
};

export const actualizarEntidad = async (id, datos = {}) => {
    const actual = await obtenerEntidadPorId(id);

    const nombreOficial = datos.nombre_oficial !== undefined || datos.nombre !== undefined
        ? (datos.nombre_oficial || datos.nombre || '').trim()
        : actual.nombre_oficial;

    if (!nombreOficial) {
        throw crearError('El nombre oficial de la entidad no puede estar vacío', 400);
    }

    const sigla = datos.sigla !== undefined ? String(datos.sigla).trim().toUpperCase() : actual.sigla;
    if (!sigla) {
        throw crearError('La sigla no puede estar vacía', 400);
    }

    const jurisdiccion = datos.jurisdiccion_competencia !== undefined || datos.jurisdiccion !== undefined
        ? (datos.jurisdiccion_competencia || datos.jurisdiccion || '').trim()
        : actual.jurisdiccion_competencia;

    if (!jurisdiccion) {
        throw crearError('La jurisdicción no puede estar vacía', 400);
    }

    const tipo = datos.tipo !== undefined
        ? validarTipoEntidad(datos.tipo, actual.tipo || 'MUNICIPALIDAD')
        : (actual.tipo || 'MUNICIPALIDAD');

    const latitud = datos.latitud !== undefined
        ? validarCoordenadaOpcional(datos.latitud, 'latitud', -90, 90)
        : actual.latitud;

    const longitud = datos.longitud !== undefined
        ? validarCoordenadaOpcional(datos.longitud, 'longitud', -180, 180)
        : actual.longitud;

    let ruc = actual.ruc;
    if (datos.ruc !== undefined) {
        ruc = datos.ruc ? String(datos.ruc).trim() : null;
        if (ruc && !/^\d{11}$/.test(ruc)) {
            throw crearError('El RUC debe tener exactamente 11 dígitos numéricos', 400);
        }
    }

    let telefono = datos.telefono_emergencia !== undefined ? datos.telefono_emergencia : actual.telefono_emergencia;
    let correo = datos.correo_despacho !== undefined ? datos.correo_despacho : actual.correo_despacho;

    if (datos.contacto) {
        if (typeof datos.contacto === 'object') {
            telefono = datos.contacto.telefono ?? telefono;
            correo = datos.contacto.email ?? datos.contacto.correo ?? correo;
        } else if (typeof datos.contacto === 'string') {
            if (datos.contacto.includes('@')) {
                correo = datos.contacto.trim();
            } else {
                telefono = datos.contacto.trim();
            }
        }
    }

    let activa = actual.activa;
    if (datos.activa !== undefined) activa = Boolean(datos.activa);
    else if (datos.activo !== undefined) activa = Boolean(datos.activo);

    const distritosCobertura = datos.distritos_cobertura !== undefined
        ? normalizarDistritosCobertura(datos.distritos_cobertura)
        : (actual.distritos_cobertura || []);

    const { rows } = await pool.query(
        `UPDATE entidades_publicas
         SET ruc = $1,
             sigla = $2,
             nombre_oficial = $3,
             tipo = $4,
             jurisdiccion_competencia = $5,
             latitud = $6,
             longitud = $7,
             telefono_emergencia = $8,
             correo_despacho = $9,
             activa = $10,
             distritos_cobertura = $11
         WHERE id = $12
         RETURNING id, ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia, latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura, creado_en`,
        [ruc, sigla, nombreOficial, tipo, jurisdiccion, latitud, longitud, telefono, correo, activa, distritosCobertura, id]
    );

    return { ...rows[0], activo: rows[0].activa };
};

export const cambiarEstadoEntidad = async (id, activo) => {
    if (!esUuidValido(id)) {
        throw crearError('El identificador de la entidad no es un UUID válido', 400);
    }

    if (typeof activo !== 'boolean') {
        throw crearError('El campo activo debe ser un valor booleano', 400);
    }

    const { rows } = await pool.query(
        `UPDATE entidades_publicas
         SET activa = $1
         WHERE id = $2
         RETURNING id, ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia, latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura, creado_en`,
        [activo, id]
    );

    if (rows.length === 0) {
        throw crearError('Entidad no encontrada', 404);
    }

    return { ...rows[0], activo: rows[0].activa };
};

export const eliminarEntidad = async (id) => {
    if (!esUuidValido(id)) {
        throw crearError('El identificador de la entidad no es un UUID válido', 400);
    }

    const { rows } = await pool.query(
        `UPDATE entidades_publicas
         SET activa = FALSE
         WHERE id = $1
         RETURNING id, ruc, sigla, nombre_oficial, tipo, latitud, longitud, activa, distritos_cobertura`,
        [id]
    );

    if (rows.length === 0) {
        throw crearError('Entidad no encontrada', 404);
    }

    return {
        mensaje: 'Entidad desactivada correctamente',
        entidad: { ...rows[0], activo: rows[0].activa }
    };
};
