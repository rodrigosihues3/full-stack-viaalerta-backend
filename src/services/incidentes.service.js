import { pool } from '../config/db.js';
import {
    notificarNuevoIncidente,
    notificarEvidenciaActualizada,
    notificarCambioEstado,
    notificarConfirmacion,
    notificarNuevaNotificacion
} from './socket.service.js';
import { obtenerUbicacionPorCoordenadas } from './geocoding.service.js';
import { subirImagenIncidente, eliminarImagenPorUrl } from './storage.service.js';
import { analizarIncidenteConIA } from './ia.service.js';
import { esUuidValido, normalizarTexto } from '../utils/validators.js';
import { logger } from '../utils/logger.js';

const ESTADOS_VALIDOS = ['REGISTRADO', 'EVALUACION', 'REPARACION', 'RESUELTO', 'DESESTIMADO'];
const CATEGORIAS_EMPRESA_ESTATAL = new Set(['CAT-03', 'CAT-04']);
const MENSAJE_SIN_JURISDICCION = 'Lo sentimos, no hay una entidad con jurisdicción en tu ubicación para este tipo de incidente.';

const SELECT_INCIDENTE_ENRIQUECIDO = `
    SELECT
        i.id,
        i.ticket_folio,
        i.entidad_asignada_id,
        ep.sigla AS entidad_sigla,
        ep.nombre_oficial AS entidad_nombre,
        i.usuario_creador_id,
        uc.dni AS ciudadano_dni,
        uc.email AS ciudadano_email,
        uc.nombres AS ciudadano_nombres,
        uc.apellidos AS ciudadano_apellidos,
        uc.nombres AS creador_nombres,
        uc.apellidos AS creador_apellidos,
        i.categoria_id,
        ci.nombre AS categoria_nombre,
        ci.icono_identificador AS categoria_icono,
        i.latitud,
        i.longitud,
        i.direccion_referencial,
        i.distrito,
        i.severidad,
        i.estado,
        i.observaciones_ciudadano,
        i.foto_url,
        i.ia_diagnostico,
        i.ia_confianza,
        i.ia_severidad,
        i.ia_recomendacion,
        i.motivo_desestimacion,
        i.operador_resolucion_id,
        uo.nombres AS operador_resolucion_nombres,
        uo.apellidos AS operador_resolucion_apellidos,
        i.confirmaciones_count,
        i.creado_en,
        i.actualizado_en
    FROM incidentes i
    INNER JOIN categorias_incidentes ci ON i.categoria_id = ci.id
    INNER JOIN entidades_publicas ep ON i.entidad_asignada_id = ep.id
    LEFT JOIN usuarios uc ON i.usuario_creador_id = uc.id
    LEFT JOIN usuarios uo ON i.operador_resolucion_id = uo.id
`;

const crearError = (mensaje, statusCode = 400) => {
    const error = new Error(mensaje);
    error.statusCode = statusCode;
    return error;
};

const validarCoordenadas = (latitud, longitud) => {
    const lat = Number(latitud);
    const lng = Number(longitud);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw crearError('Las coordenadas latitud y longitud deben ser valores numéricos válidos', 400);
    }

    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        throw crearError('Las coordenadas están fuera de rango: latitud [-90, 90], longitud [-180, 180]', 400);
    }

    return { lat, lng };
};

const sanitizarUrlFotoExterna = (url) => {
    if (!url || typeof url !== 'string') return null;
    const trimmed = url.trim();
    if (!trimmed || trimmed.toLowerCase().startsWith('data:')) {
        return null;
    }
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') {
            return null;
        }
        return trimmed;
    } catch {
        return null;
    }
};

const obtenerHoraLima24h = () => {
    return new Intl.DateTimeFormat('es-PE', {
        timeZone: 'America/Lima',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).format(new Date());
};

const contarReportesSimilaresCercanos = async ({ categoriaId, lat, lng, excluirIncidenteId = null }) => {
    const params = [categoriaId, lat, lng];
    let filtroExclusion = '';
    if (excluirIncidenteId) {
        filtroExclusion = 'AND id <> $4';
        params.push(excluirIncidenteId);
    }

    const { rows } = await pool.query(
        `SELECT COUNT(*)::INT AS total
         FROM incidentes
         WHERE categoria_id = $1
           AND estado NOT IN ('RESUELTO', 'DESESTIMADO')
           AND creado_en >= NOW() - INTERVAL '2 hours'
           ${filtroExclusion}
           AND (6371 * acos(
               LEAST(1.0, GREATEST(-1.0,
                   cos(radians($2)) * cos(radians(latitud)) * cos(radians(longitud) - radians($3)) +
                   sin(radians($2)) * sin(radians(latitud))
               ))
           )) <= 0.3`,
        params
    );
    return rows[0]?.total || 0;
};

const obtenerDetalleIncidente = async (id) => {
    const { rows } = await pool.query(`${SELECT_INCIDENTE_ENRIQUECIDO} WHERE i.id = $1`, [id]);

    if (rows.length === 0) {
        return null;
    }

    const incidente = rows[0];

    const { rows: confirmaciones } = await pool.query(
        `SELECT
            c.id,
            c.incidente_id,
            c.usuario_id,
            u.nombres AS usuario_nombres,
            u.apellidos AS usuario_apellidos,
            c.foto_adicional_url,
            c.creado_en
         FROM confirmaciones_incidente c
         INNER JOIN usuarios u ON c.usuario_id = u.id
         WHERE c.incidente_id = $1
         ORDER BY c.creado_en ASC`,
        [id]
    );

    const { rows: historial } = await pool.query(
        `SELECT
            h.id,
            h.incidente_id,
            h.operador_id,
            u.nombres AS operador_nombres,
            u.apellidos AS operador_apellidos,
            h.estado_anterior,
            h.estado_nuevo,
            h.nota_observacion,
            h.creado_en
         FROM historial_estados_incidente h
         LEFT JOIN usuarios u ON h.operador_id = u.id
         WHERE h.incidente_id = $1
         ORDER BY h.creado_en ASC`,
        [id]
    );

    return {
        ...incidente,
        confirmaciones,
        historial
    };
};

export const resolverEntidadCompetente = async ({ categoriaId, distrito }) => {
    if (!categoriaId || !String(categoriaId).trim()) {
        throw crearError('El parámetro categoria_id es obligatorio', 400);
    }

    const { rows: categorias } = await pool.query(
        `SELECT id, nombre, severidad_defecto, entidad_responsable_id
         FROM categorias_incidentes
         WHERE id = $1`,
        [String(categoriaId).trim()]
    );

    if (categorias.length === 0) {
        throw crearError('Categoría de incidente no encontrada', 400);
    }

    const categoria = categorias[0];
    const tipoRequerido = CATEGORIAS_EMPRESA_ESTATAL.has(categoria.id)
        ? 'EMPRESA_ESTATAL'
        : 'MUNICIPALIDAD';
    const distritoNormalizado = normalizarTexto(distrito);

    if (!distritoNormalizado) {
        return {
            cobertura: false,
            entidad_asignada: null,
            mensaje: MENSAJE_SIN_JURISDICCION
        };
    }

    const { rows: entidades } = await pool.query(
        `SELECT id, sigla, nombre_oficial, tipo
         FROM entidades_publicas
         WHERE activa = TRUE
           AND tipo = $1
           AND $2 = ANY(distritos_cobertura)
         ORDER BY sigla ASC
         LIMIT 1`,
        [tipoRequerido, distritoNormalizado]
    );

    if (entidades.length === 0) {
        return {
            cobertura: false,
            entidad_asignada: null,
            mensaje: MENSAJE_SIN_JURISDICCION
        };
    }

    const entidad = entidades[0];
    return {
        cobertura: true,
        entidad_asignada: {
            id: entidad.id,
            sigla: entidad.sigla,
            nombre: entidad.nombre_oficial,
            tipo: entidad.tipo
        },
        mensaje: null
    };
};

export const consultarUbicacion = async ({ lat, lng, categoriaId }) => {
    if (lat === undefined || lat === null || lat === '' || lng === undefined || lng === null || lng === '') {
        throw crearError('Los parámetros lat y lng son obligatorios', 400);
    }

    const { lat: latNum, lng: lngNum } = validarCoordenadas(lat, lng);
    const ubicacion = await obtenerUbicacionPorCoordenadas(latNum, lngNum);

    if (categoriaId) {
        const resolucion = await resolverEntidadCompetente({
            categoriaId,
            distrito: ubicacion.distrito
        });

        return {
            distrito: ubicacion.distrito,
            direccion_referencial: ubicacion.direccion_referencial,
            fuente: ubicacion.fuente,
            cobertura: resolucion.cobertura,
            entidad_asignada: resolucion.entidad_asignada,
            mensaje: resolucion.mensaje
        };
    }

    return {
        distrito: ubicacion.distrito,
        direccion_referencial: ubicacion.direccion_referencial,
        fuente: ubicacion.fuente,
        cobertura: null,
        entidad_asignada: null,
        mensaje: null
    };
};

export const generarFolio = async (dbClient = pool) => {
    const anio = new Date().getFullYear();
    const patron = `TKT-${anio}-%`;

    const { rows } = await dbClient.query(
        `SELECT MAX(CAST(SUBSTRING(ticket_folio FROM '^TKT-[0-9]{4}-([0-9]+)$') AS INTEGER)) AS max_num
         FROM incidentes
         WHERE ticket_folio LIKE $1`,
        [patron]
    );

    const maxNum = rows[0]?.max_num;
    const siguiente = (maxNum !== null && maxNum !== undefined) ? Number(maxNum) + 1 : 1;
    return `TKT-${anio}-${String(siguiente).padStart(4, '0')}`;
};

export const listarIncidentes = async (usuario) => {
    let query = SELECT_INCIDENTE_ENRIQUECIDO;
    const params = [];

    if (usuario.rol === 'OPERADOR_ENTIDAD') {
        if (!usuario.entidad_id) {
            throw crearError('El operador no tiene una entidad asignada', 403);
        }
        query += ` WHERE i.entidad_asignada_id = $1`;
        params.push(usuario.entidad_id);
    }

    query += ` ORDER BY i.creado_en DESC`;

    const { rows } = await pool.query(query, params);
    return rows;
};

export const obtenerIncidentePorId = async (id, usuario) => {
    if (!esUuidValido(id)) {
        throw crearError('El identificador del incidente no es un UUID válido', 400);
    }

    const incidente = await obtenerDetalleIncidente(id);

    if (!incidente) {
        throw crearError('Incidente no encontrado', 404);
    }

    if (usuario.rol === 'OPERADOR_ENTIDAD' && incidente.entidad_asignada_id !== usuario.entidad_id) {
        throw crearError('Acceso no autorizado a este incidente', 403);
    }

    return incidente;
};

export const crearIncidente = async (datos, usuarioId, file = null) => {
    const {
        categoria_id,
        latitud,
        longitud,
        direccion_referencial,
        distrito,
        observaciones_ciudadano,
        foto_url
    } = datos || {};

    if (!categoria_id || latitud === undefined || longitud === undefined) {
        throw crearError('categoria_id, latitud y longitud son campos obligatorios', 400);
    }

    const { lat, lng } = validarCoordenadas(latitud, longitud);

    let observacionesLimpias = null;
    if (observaciones_ciudadano !== undefined && observaciones_ciudadano !== null) {
        const trimmed = String(observaciones_ciudadano).trim();
        if (trimmed.length > 300) {
            throw crearError('La descripción adicional no puede superar los 300 caracteres.', 400);
        }
        observacionesLimpias = trimmed || null;
    }

    // Consultar categoría para validar existencia y derivar severidad exclusivamente desde BD
    const { rows: categorias } = await pool.query(
        `SELECT id, nombre, severidad_defecto
         FROM categorias_incidentes
         WHERE id = $1`,
        [String(categoria_id).trim()]
    );

    if (categorias.length === 0) {
        throw crearError('Categoría de incidente no encontrada', 400);
    }

    const categoria = categorias[0];
    const severidadFinal = categoria.severidad_defecto || 'MEDIA';

    // Resolver ubicación real vía Nominatim (con fallback al body si falla Nominatim)
    const ubicacion = await obtenerUbicacionPorCoordenadas(lat, lng);
    const distritoFinal = ubicacion.distrito || (distrito ? String(distrito).trim() : '');
    const direccionFinal = (direccion_referencial && String(direccion_referencial).trim())
        || ubicacion.direccion_referencial
        || 'Ubicación georreferenciada';

    // Fuente única de resolución jurisdiccional (validar cobertura antes de Storage e IA)
    const resolucion = await resolverEntidadCompetente({
        categoriaId: categoria.id,
        distrito: distritoFinal
    });

    if (!resolucion.cobertura) {
        throw crearError(resolucion.mensaje, 422);
    }

    const entidadAsignadaId = resolucion.entidad_asignada.id;

    // Recolección de contexto real sin PII para IA + carga de evidencia
    const horaLima = obtenerHoraLima24h();
    const reportesSimilaresCercanos = await contarReportesSimilaresCercanos({
        categoriaId: categoria.id,
        lat,
        lng
    });

    let fotoUrlFinal = null;
    let fotoSubidaEnStorage = false;

    if (file) {
        fotoUrlFinal = await subirImagenIncidente(file, 'reportes');
        fotoSubidaEnStorage = true;
    } else {
        fotoUrlFinal = sanitizarUrlFotoExterna(foto_url);
    }

    // Análisis IA generado exclusivamente en backend (se ignora cualquier ia_* del cliente)
    const resultadoIA = await analizarIncidenteConIA({
        file: file ? { buffer: file.buffer, mimetype: file.mimetype } : null,
        categoria_nombre: categoria.nombre,
        severidad: severidadFinal,
        distrito: distritoFinal,
        direccion_referencial: direccionFinal,
        observaciones_ciudadano: observacionesLimpias,
        hora_lima: horaLima,
        reportes_similares_cercanos: reportesSimilaresCercanos
    });

    const client = await pool.connect();
    let incidenteCreadoId = null;
    try {
        await client.query('BEGIN');

        const ticketFolio = await generarFolio(client);

        const { rows: nuevosIncidentes } = await client.query(
            `INSERT INTO incidentes (
                ticket_folio,
                entidad_asignada_id,
                usuario_creador_id,
                categoria_id,
                latitud,
                longitud,
                direccion_referencial,
                distrito,
                severidad,
                estado,
                observaciones_ciudadano,
                foto_url,
                ia_diagnostico,
                ia_confianza,
                ia_severidad,
                ia_recomendacion,
                confirmaciones_count
            ) VALUES (
                $1, $2, $3, $4, $5, $6, $7, $8, $9, 'REGISTRADO', $10, $11, $12, $13, $14, $15, 1
            ) RETURNING id`,
            [
                ticketFolio,
                entidadAsignadaId,
                usuarioId,
                categoria.id,
                lat,
                lng,
                direccionFinal,
                distritoFinal,
                severidadFinal,
                observacionesLimpias,
                fotoUrlFinal,
                resultadoIA.ia_diagnostico,
                resultadoIA.ia_confianza,
                resultadoIA.ia_severidad,
                resultadoIA.ia_recomendacion
            ]
        );

        incidenteCreadoId = nuevosIncidentes[0].id;

        await client.query(
            `INSERT INTO historial_estados_incidente (
                incidente_id,
                operador_id,
                estado_anterior,
                estado_nuevo,
                nota_observacion
            ) VALUES ($1, $2, NULL, 'REGISTRADO', 'Reporte ciudadano inicial')`,
            [incidenteCreadoId, usuarioId]
        );

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        if (fotoSubidaEnStorage && fotoUrlFinal) {
            await eliminarImagenPorUrl(fotoUrlFinal);
        }
        throw error;
    } finally {
        client.release();
    }

    const incidenteEnriquecido = await obtenerDetalleIncidente(incidenteCreadoId);
    notificarNuevoIncidente(incidenteEnriquecido);

    return {
        ...incidenteEnriquecido,
        ia_fuente: resultadoIA.fuente
    };
};

export const notificarCiudadanoIncidente = async (incidenteId, payload = {}, usuario, ioInstance = null) => {
    if (!esUuidValido(incidenteId)) {
        throw crearError('El identificador del incidente no es un UUID válido', 400);
    }

    const { rows: incidentes } = await pool.query(
        `SELECT id, ticket_folio, entidad_asignada_id, usuario_creador_id
         FROM incidentes
         WHERE id = $1`,
        [incidenteId]
    );

    if (incidentes.length === 0) {
        throw crearError('Incidente no encontrado', 404);
    }

    const incidente = incidentes[0];

    if (usuario.rol === 'OPERADOR_ENTIDAD' && incidente.entidad_asignada_id !== usuario.entidad_id) {
        throw crearError('No tiene permisos para notificar sobre incidentes de otra entidad.', 403);
    }

    const { titulo, mensaje, tipo } = payload || {};
    const tituloTrim = titulo !== undefined && titulo !== null ? String(titulo).trim() : '';
    if (!tituloTrim) {
        throw crearError('El título de la notificación es obligatorio.', 400);
    }
    if (tituloTrim.length > 120) {
        throw crearError('El título de la notificación no puede superar los 120 caracteres.', 400);
    }

    const mensajeTrim = mensaje !== undefined && mensaje !== null ? String(mensaje).trim() : '';
    if (!mensajeTrim) {
        throw crearError('El mensaje de la notificación es obligatorio.', 400);
    }
    if (mensajeTrim.length > 500) {
        throw crearError('El mensaje de la notificación no puede superar los 500 caracteres.', 400);
    }

    const tipoTrim = tipo !== undefined && tipo !== null && String(tipo).trim()
        ? String(tipo).trim().toUpperCase()
        : 'SOLICITUD_EVIDENCIA';
    if (tipoTrim.length > 50) {
        throw crearError('El tipo de notificación no puede superar los 50 caracteres.', 400);
    }

    const prefijoFolio = `[${incidente.ticket_folio}] `;
    const tituloConFolio = tituloTrim.includes(`[${incidente.ticket_folio}]`)
        ? tituloTrim
        : `${prefijoFolio}${tituloTrim}`.slice(0, 120);

    const { rows: notificaciones } = await pool.query(
        `INSERT INTO notificaciones_usuario (usuario_id, titulo, mensaje, tipo)
         VALUES ($1, $2, $3, $4)
         RETURNING id, usuario_id, titulo, mensaje, tipo, leido, creado_en`,
        [incidente.usuario_creador_id, tituloConFolio, mensajeTrim, tipoTrim]
    );

    const notificacionCreada = notificaciones[0];
    notificarNuevaNotificacion(incidente.usuario_creador_id, notificacionCreada, ioInstance);

    return notificacionCreada;
};

export const actualizarEvidenciaIncidente = async (incidenteId, usuario, file = null) => {
    if (!esUuidValido(incidenteId)) {
        throw crearError('El identificador del incidente no es un UUID válido', 400);
    }

    if (!file || !file.buffer) {
        throw crearError('Debe adjuntar una imagen válida (JPG, PNG o WEBP) para actualizar la evidencia.', 400);
    }

    const { rows: incidentes } = await pool.query(
        `SELECT i.id, i.ticket_folio, i.usuario_creador_id, i.entidad_asignada_id,
                i.estado, i.foto_url, i.distrito, i.direccion_referencial,
                i.observaciones_ciudadano, i.latitud, i.longitud, i.categoria_id,
                i.severidad, ci.nombre AS categoria_nombre, ci.severidad_defecto
         FROM incidentes i
         INNER JOIN categorias_incidentes ci ON i.categoria_id = ci.id
         WHERE i.id = $1`,
        [incidenteId]
    );

    if (incidentes.length === 0) {
        throw crearError('Incidente no encontrado', 404);
    }

    const incidente = incidentes[0];

    if (incidente.usuario_creador_id !== usuario.id) {
        throw crearError('Solo el ciudadano que registró el incidente puede actualizar su evidencia.', 403);
    }

    if (incidente.estado !== 'REGISTRADO' && incidente.estado !== 'EVALUACION') {
        throw crearError('Solo puedes actualizar la evidencia mientras el incidente esté en estado Registrado o En Evaluación.', 400);
    }

    const fotoAnteriorUrl = incidente.foto_url;
    const nuevaFotoUrl = await subirImagenIncidente(file, 'reportes');

    try {
        const horaLima = obtenerHoraLima24h();
        const reportesSimilaresCercanos = await contarReportesSimilaresCercanos({
            categoriaId: incidente.categoria_id,
            lat: incidente.latitud,
            lng: incidente.longitud,
            excluirIncidenteId: incidente.id
        });

        const severidadFinal = incidente.severidad_defecto || incidente.severidad || 'MEDIA';
        const resultadoIA = await analizarIncidenteConIA({
            file: { buffer: file.buffer, mimetype: file.mimetype },
            categoria_nombre: incidente.categoria_nombre,
            severidad: severidadFinal,
            distrito: incidente.distrito,
            direccion_referencial: incidente.direccion_referencial,
            observaciones_ciudadano: incidente.observaciones_ciudadano,
            hora_lima: horaLima,
            reportes_similares_cercanos: reportesSimilaresCercanos
        });

        await pool.query(
            `UPDATE incidentes
             SET foto_url = $1,
                 ia_diagnostico = $2,
                 ia_confianza = $3,
                 ia_severidad = $4,
                 ia_recomendacion = $5,
                 actualizado_en = NOW()
             WHERE id = $6`,
            [
                nuevaFotoUrl,
                resultadoIA.ia_diagnostico,
                resultadoIA.ia_confianza,
                resultadoIA.ia_severidad,
                resultadoIA.ia_recomendacion,
                incidente.id
            ]
        );

        if (fotoAnteriorUrl && fotoAnteriorUrl !== nuevaFotoUrl) {
            await eliminarImagenPorUrl(fotoAnteriorUrl);
        }

        const incidenteEnriquecido = await obtenerDetalleIncidente(incidente.id);
        notificarEvidenciaActualizada(incidenteEnriquecido);

        return {
            ...incidenteEnriquecido,
            ia_fuente: resultadoIA.fuente
        };
    } catch (error) {
        await eliminarImagenPorUrl(nuevaFotoUrl);
        throw error;
    }
};

const ESTADOS_NOTIFICABLES = new Set(['EVALUACION', 'REPARACION', 'RESUELTO', 'DESESTIMADO']);

const construirNotificacionCambioEstado = ({
    ticketFolio,
    entidadNombre,
    distrito,
    nuevoEstado,
    notaObservacion,
    motivoDesestimacion
}) => {
    if (!ESTADOS_NOTIFICABLES.has(nuevoEstado)) {
        return null;
    }

    const notaLimpia = notaObservacion ? String(notaObservacion).trim() : '';
    const motivoLimpio = motivoDesestimacion ? String(motivoDesestimacion).trim() : '';
    const entidad = entidadNombre || 'La entidad competente';
    const zona = distrito || 'tu distrito';

    let tipo;
    let titulo;
    let mensaje;

    switch (nuevoEstado) {
        case 'EVALUACION':
            tipo = 'ACTUALIZACION_ESTADO';
            titulo = `[${ticketFolio}] Reporte en evaluación`;
            mensaje = `${entidad} inició la evaluación técnica de tu reporte en ${zona}.${notaLimpia ? ` Observación: ${notaLimpia}` : ''}`;
            break;
        case 'REPARACION':
            tipo = 'ACTUALIZACION_ESTADO';
            titulo = `[${ticketFolio}] Reparación en curso`;
            mensaje = `${entidad} desplegó labores de reparación para tu reporte en ${zona}.${notaLimpia ? ` Observación: ${notaLimpia}` : ''}`;
            break;
        case 'RESUELTO':
            tipo = 'RESOLUCION';
            titulo = `[${ticketFolio}] Incidente resuelto`;
            mensaje = `${entidad} marcó como resuelto tu reporte en ${zona}.${notaLimpia ? ` Nota de cierre: ${notaLimpia}` : ''}`;
            break;
        case 'DESESTIMADO':
            tipo = 'DESESTIMACION';
            titulo = `[${ticketFolio}] Reporte desestimado`;
            mensaje = `${entidad} desestimó tu reporte en ${zona}. Motivo: ${motivoLimpio}`;
            break;
        default:
            return null;
    }

    return {
        tipo,
        titulo: titulo.slice(0, 120),
        mensaje
    };
};

export const cambiarEstado = async (incidenteId, payload = {}, operador) => {
    if (!esUuidValido(incidenteId)) {
        throw crearError('El identificador del incidente no es un UUID válido', 400);
    }

    const nuevoEstado = payload?.nuevoEstado ?? payload?.nuevo_estado;
    const motivoDesestimacion = payload?.motivoDesestimacion ?? payload?.motivo_desestimacion;
    const notaObservacion = payload?.notaObservacion ?? payload?.nota_observacion;

    if (!nuevoEstado || !ESTADOS_VALIDOS.includes(nuevoEstado)) {
        throw crearError(`Estado inválido. Estados permitidos: ${ESTADOS_VALIDOS.join(', ')}`, 400);
    }

    if (nuevoEstado === 'DESESTIMADO') {
        if (!motivoDesestimacion || !String(motivoDesestimacion).trim()) {
            throw crearError('El motivo de desestimación es obligatorio cuando el estado es DESESTIMADO', 400);
        }
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        const { rows: incidentes } = await client.query(
            `SELECT i.id, i.ticket_folio, i.estado, i.usuario_creador_id,
                    i.entidad_asignada_id, i.distrito,
                    ep.nombre_oficial AS entidad_nombre
             FROM incidentes i
             INNER JOIN entidades_publicas ep ON i.entidad_asignada_id = ep.id
             WHERE i.id = $1
             FOR UPDATE OF i`,
            [incidenteId]
        );

        if (incidentes.length === 0) {
            throw crearError('Incidente no encontrado', 404);
        }

        const incidenteActual = incidentes[0];

        if (operador.rol === 'OPERADOR_ENTIDAD') {
            if (incidenteActual.entidad_asignada_id !== operador.entidad_id) {
                throw crearError('Acceso denegado: no pertenece a la entidad asignada de este incidente', 403);
            }
        } else if (operador.rol !== 'SUPER_ADMIN') {
            throw crearError('Acceso no autorizado para este perfil', 403);
        }

        const motivoFinal = nuevoEstado === 'DESESTIMADO' ? String(motivoDesestimacion).trim() : null;
        const notaFinal = notaObservacion ? String(notaObservacion).trim() : null;

        const { rows: actualizados } = await client.query(
            `UPDATE incidentes
             SET estado = $1,
                 motivo_desestimacion = $2,
                 operador_resolucion_id = $3
             WHERE id = $4
             RETURNING *`,
            [nuevoEstado, motivoFinal, operador.id, incidenteId]
        );

        const { rows: nuevoHistorial } = await client.query(
            `INSERT INTO historial_estados_incidente (
                incidente_id,
                operador_id,
                estado_anterior,
                estado_nuevo,
                nota_observacion
            ) VALUES ($1, $2, $3, $4, $5)
            RETURNING *`,
            [
                incidenteId,
                operador.id,
                incidenteActual.estado,
                nuevoEstado,
                notaFinal
            ]
        );

        let notificacionCreada = null;
        if (incidenteActual.estado !== nuevoEstado) {
            const plantilla = construirNotificacionCambioEstado({
                ticketFolio: incidenteActual.ticket_folio,
                entidadNombre: incidenteActual.entidad_nombre,
                distrito: incidenteActual.distrito,
                nuevoEstado,
                notaObservacion: notaFinal,
                motivoDesestimacion: motivoFinal
            });

            if (plantilla && incidenteActual.usuario_creador_id) {
                const { rows: notifRows } = await client.query(
                    `INSERT INTO notificaciones_usuario (usuario_id, titulo, mensaje, tipo)
                     VALUES ($1, $2, $3, $4)
                     RETURNING *`,
                    [
                        incidenteActual.usuario_creador_id,
                        plantilla.titulo,
                        plantilla.mensaje,
                        plantilla.tipo
                    ]
                );
                notificacionCreada = notifRows[0];
            }
        }

        await client.query('COMMIT');

        notificarCambioEstado({
            incidenteId,
            entidadId: actualizados[0].entidad_asignada_id,
            nuevoEstado,
            historial: nuevoHistorial[0]
        });

        if (notificacionCreada) {
            try {
                notificarNuevaNotificacion(incidenteActual.usuario_creador_id, notificacionCreada);
            } catch (socketError) {
                logger.warn(
                    { err: socketError, incidenteId, usuarioId: incidenteActual.usuario_creador_id },
                    'Error al emitir notificacion:nueva tras cambio de estado'
                );
            }
        }

        return {
            ...actualizados[0],
            historial: nuevoHistorial[0]
        };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
};

export const actualizarEstadoIncidente = cambiarEstado;

export const confirmarIncidente = async (incidenteId, usuarioId, fotoAdicionalUrl = null, file = null) => {
    if (!esUuidValido(incidenteId)) {
        throw crearError('El identificador del incidente no es un UUID válido', 400);
    }

    const { rows: incidentes } = await pool.query(
        `SELECT id, entidad_asignada_id, usuario_creador_id, confirmaciones_count, estado
         FROM incidentes
         WHERE id = $1`,
        [incidenteId]
    );

    if (incidentes.length === 0) {
        throw crearError('Incidente no encontrado', 404);
    }

    const incidente = incidentes[0];

    if (incidente.estado === 'RESUELTO' || incidente.estado === 'DESESTIMADO') {
        throw crearError('No se puede confirmar un incidente en estado RESUELTO o DESESTIMADO', 400);
    }

    if (incidente.usuario_creador_id === usuarioId) {
        throw crearError('El creador del incidente no puede confirmar su propio reporte', 400);
    }

    let fotoUrlFinal = null;
    let fotoSubidaEnStorage = false;

    if (file) {
        fotoUrlFinal = await subirImagenIncidente(file, 'confirmaciones');
        fotoSubidaEnStorage = true;
    } else {
        fotoUrlFinal = sanitizarUrlFotoExterna(fotoAdicionalUrl);
    }

    try {
        const { rows: confirmaciones } = await pool.query(
            `INSERT INTO confirmaciones_incidente (
                incidente_id,
                usuario_id,
                foto_adicional_url
             ) VALUES ($1, $2, $3)
             RETURNING *`,
            [incidenteId, usuarioId, fotoUrlFinal]
        );

        const { rows: conteoActualizado } = await pool.query(
            `SELECT confirmaciones_count FROM incidentes WHERE id = $1`,
            [incidenteId]
        );

        const nuevoContador = conteoActualizado[0]?.confirmaciones_count;

        notificarConfirmacion({
            incidenteId,
            entidadId: incidente.entidad_asignada_id,
            nuevoContador
        });

        return {
            confirmacion: confirmaciones[0],
            confirmaciones_count: nuevoContador
        };
    } catch (error) {
        if (fotoSubidaEnStorage && fotoUrlFinal) {
            await eliminarImagenPorUrl(fotoUrlFinal);
        }
        if (error.code === '23505') {
            throw crearError('Ya has confirmado este incidente', 409);
        }
        throw error;
    }
};

/**
 * Obtiene incidentes cercanos a un punto geográfico o lista incidentes visibles si no hay coordenadas.
 */
export const obtenerIncidentesCercanos = async (filtros = {}, usuario) => {
    const { latitud, longitud, lat, lng, radio, radio_km } = filtros;
    const centroLat = parseFloat(latitud !== undefined ? latitud : lat);
    const centroLng = parseFloat(longitud !== undefined ? longitud : lng);

    let radioKm = parseFloat(radio_km !== undefined ? radio_km : radio);
    if (isNaN(radioKm) || radioKm <= 0) {
        radioKm = 5;
    } else if (radioKm > 100) {
        radioKm = radioKm / 1000;
    }

    if (isNaN(centroLat) || isNaN(centroLng)) {
        return listarIncidentes(usuario);
    }

    let query = `
        SELECT
            i.id,
            i.ticket_folio,
            i.entidad_asignada_id,
            ep.sigla AS entidad_sigla,
            ep.nombre_oficial AS entidad_nombre,
            i.usuario_creador_id,
            uc.dni AS ciudadano_dni,
            uc.email AS ciudadano_email,
            uc.nombres AS ciudadano_nombres,
            uc.apellidos AS ciudadano_apellidos,
            uc.nombres AS creador_nombres,
            uc.apellidos AS creador_apellidos,
            i.categoria_id,
            ci.nombre AS categoria_nombre,
            ci.icono_identificador AS categoria_icono,
            i.latitud,
            i.longitud,
            i.direccion_referencial,
            i.distrito,
            i.severidad,
            i.estado,
            i.observaciones_ciudadano,
            i.foto_url,
            i.ia_diagnostico,
            i.ia_confianza,
            i.ia_severidad,
            i.ia_recomendacion,
            i.motivo_desestimacion,
            i.operador_resolucion_id,
            uo.nombres AS operador_resolucion_nombres,
            uo.apellidos AS operador_resolucion_apellidos,
            i.confirmaciones_count,
            i.creado_en,
            i.actualizado_en,
            (6371 * acos(
                LEAST(1.0, GREATEST(-1.0,
                    cos(radians($1)) * cos(radians(i.latitud)) * cos(radians(i.longitud) - radians($2)) +
                    sin(radians($1)) * sin(radians(i.latitud))
                ))
            )) AS distancia_km
        FROM incidentes i
        INNER JOIN categorias_incidentes ci ON i.categoria_id = ci.id
        INNER JOIN entidades_publicas ep ON i.entidad_asignada_id = ep.id
        LEFT JOIN usuarios uc ON i.usuario_creador_id = uc.id
        LEFT JOIN usuarios uo ON i.operador_resolucion_id = uo.id
        WHERE (6371 * acos(
            LEAST(1.0, GREATEST(-1.0,
                cos(radians($1)) * cos(radians(i.latitud)) * cos(radians(i.longitud) - radians($2)) +
                sin(radians($1)) * sin(radians(i.latitud))
            ))
        )) <= $3
    `;

    const params = [centroLat, centroLng, radioKm];

    if (usuario && usuario.rol === 'OPERADOR_ENTIDAD') {
        if (!usuario.entidad_id) {
            throw crearError('El operador no tiene una entidad asignada', 403);
        }
        query += ` AND i.entidad_asignada_id = $4`;
        params.push(usuario.entidad_id);
    }

    query += ` ORDER BY distancia_km ASC`;

    const { rows } = await pool.query(query, params);
    return rows;
};

export const obtenerCercanos = obtenerIncidentesCercanos;
