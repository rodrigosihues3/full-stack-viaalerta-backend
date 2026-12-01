import { Server } from 'socket.io';
import { verificarToken } from '../utils/jwt.js';
import { pool } from '../config/db.js';
import { logger } from '../utils/logger.js';

let io = null;

export const inicializarSocket = (serverHttp) => {
    io = new Server(serverHttp, {
        cors: {
            origin: (origin, callback) => {
                if (
                    !origin ||
                    /^http:\/\/localhost:\d+$/.test(origin) ||
                    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
                    origin.endsWith('.vercel.app') ||
                    origin === process.env.CLIENT_URL
                ) {
                    return callback(null, true);
                }
                return callback(new Error(`Bloqueado por CORS en WebSockets: ${origin}`));
            },
            methods: ['GET', 'POST'],
            credentials: true
        }
    });

    // Middleware de Autenticación de Socket (solo handshake.auth.token + validación activa en BD)
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth?.token;

            if (!token || typeof token !== 'string') {
                return next(new Error('Autenticacion requerida'));
            }

            let payload;
            try {
                payload = verificarToken(token);
            } catch {
                return next(new Error('Autenticacion requerida'));
            }

            if (!payload || payload.etapa !== 'completa') {
                return next(new Error('Autenticacion requerida'));
            }

            const usuarioId = payload.sub || payload.id;
            if (!usuarioId) {
                return next(new Error('Autenticacion requerida'));
            }

            const { rows } = await pool.query(
                'SELECT activo, rol, entidad_id FROM usuarios WHERE id = $1',
                [usuarioId]
            );

            if (rows.length === 0 || rows[0].activo !== true) {
                return next(new Error('Cuenta inactiva o no autorizada'));
            }

            const usuarioDb = rows[0];
            socket.usuario = {
                ...payload,
                id: usuarioId,
                rol: usuarioDb.rol,
                entidad_id: usuarioDb.entidad_id,
                activo: usuarioDb.activo
            };
            socket.user = socket.usuario;
            next();
        } catch {
            next(new Error('Autenticacion requerida'));
        }
    });

    // Manejo de Conexiones y Salas (Rooms) con aislamiento BOLA por entidad
    io.on('connection', (socket) => {
        const usuario = socket.usuario;
        if (!usuario?.id) return;

        socket.join(`usuario:${usuario.id}`);

        if (usuario.rol === 'OPERADOR_ENTIDAD') {
            if (usuario.entidad_id) {
                socket.join(`entidad:${usuario.entidad_id}`);
            }
            return;
        }

        if (usuario.rol === 'SUPER_ADMIN') {
            socket.join('admin:global');
            socket.join('incidentes:general');
            return;
        }

        if (usuario.rol === 'CIUDADANO') {
            socket.join('incidentes:general');
        }
    });

    return io;
};

export const getIO = () => io;

export const notificarIncidenteCreado = (incidente) => {
    if (!io || !incidente) return;
    let emitter = io.to('incidentes:general').to('admin:global');
    if (incidente.entidad_asignada_id) {
        emitter = emitter.to(`entidad:${incidente.entidad_asignada_id}`);
    }
    emitter.emit('incidente:creado', incidente);
};

export const notificarNuevoIncidente = notificarIncidenteCreado;

export const notificarEvidenciaActualizada = (incidenteEnriquecido) => {
    if (!io || !incidenteEnriquecido) return;
    let emitter = io.to('incidentes:general');
    if (incidenteEnriquecido.entidad_asignada_id) {
        emitter = emitter.to(`entidad:${incidenteEnriquecido.entidad_asignada_id}`);
    }
    if (incidenteEnriquecido.usuario_creador_id) {
        emitter = emitter.to(`usuario:${incidenteEnriquecido.usuario_creador_id}`);
    }
    emitter.emit('incidente:actualizado', incidenteEnriquecido);
};

export const notificarCambioEstado = ({ incidenteId, entidadId, nuevoEstado, historial }) => {
    if (!io) return;
    let emitter = io.to('incidentes:general');
    if (entidadId) {
        emitter = emitter.to(`entidad:${entidadId}`);
    }
    emitter.emit('incidente:estado_actualizado', {
        incidenteId,
        entidadId,
        nuevoEstado,
        historial
    });
};

export const notificarConfirmacion = ({ incidenteId, entidadId, nuevoContador }) => {
    if (!io) return;
    let emitter = io.to('incidentes:general');
    if (entidadId) {
        emitter = emitter.to(`entidad:${entidadId}`);
    }
    emitter.emit('incidente:confirmado', {
        incidenteId,
        entidadId,
        nuevoContador
    });
};

export const notificarNuevaNotificacion = (destinatarioId, notificacionCreada, customIo = null) => {
    const ioInstance = customIo || io;
    if (!ioInstance) {
        logger.warn({ destinatarioId }, 'Socket.IO no disponible para emitir notificacion:nueva');
        return;
    }

    const notificacionFormateada = {
        id: notificacionCreada.id,
        usuario_id: notificacionCreada.usuario_id,
        titulo: notificacionCreada.titulo,
        mensaje: notificacionCreada.mensaje,
        tipo: notificacionCreada.tipo,
        severidad: notificacionCreada.severidad,
        leido: false,
        is_read: false,
        creado_en: notificacionCreada.creado_en || new Date().toISOString(),
        created_at: notificacionCreada.created_at || notificacionCreada.creado_en || new Date().toISOString()
    };

    ioInstance.to(`usuario:${destinatarioId}`).emit('notificacion:nueva', notificacionFormateada);
};
