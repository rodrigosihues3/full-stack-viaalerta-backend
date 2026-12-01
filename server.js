import http from 'http';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { pool } from './src/config/db.js';
import { logger, httpLogger } from './src/utils/logger.js';
import authRoutes from './src/routes/auth.routes.js';
import entidadesRoutes from './src/routes/entidades.routes.js';
import incidentesRoutes from './src/routes/incidentes.routes.js';
import adminRoutes from './src/routes/admin.routes.js';
import usuariosRoutes from './src/routes/usuarios.routes.js';
import { authMiddleware } from './src/middlewares/auth.middleware.js';
import { roleMiddleware } from './src/middlewares/role.middleware.js';
import { inicializarSocket } from './src/services/socket.service.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

const corsOptions = {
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
        return callback(new Error(`Bloqueado por CORS: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
};

app.use(cors(corsOptions));
app.use(express.json({ limit: '2mb' }));
app.use(httpLogger);

const healthHandler = async (req, res) => {
    const timestamp = new Date().toISOString();
    try {
        await pool.query('SELECT 1');
        const mem = process.memoryUsage();
        return res.status(200).json({
            status: 'ok',
            servicio: 'viaalerta-backend',
            db: 'connected',
            uptime_segundos: Math.floor(process.uptime()),
            timestamp,
            memoria_mb: {
                rss: Number((mem.rss / 1024 / 1024).toFixed(1)),
                heapUsed: Number((mem.heapUsed / 1024 / 1024).toFixed(1))
            },
            pool: {
                total: pool.totalCount,
                idle: pool.idleCount,
                waiting: pool.waitingCount
            }
        });
    } catch (error) {
        logger.error({ err: error }, 'Error en diagnóstico de salud de PostgreSQL');
        return res.status(503).json({
            status: 'error',
            db: 'disconnected',
            timestamp
        });
    }
};

// Endpoints de diagnóstico y monitoreo (antes del handler 404 de /api)
app.get('/api/health', healthHandler);
app.get('/health', healthHandler);

// Rutas de autenticación
app.use('/api/auth', authRoutes);

// Rutas de administración y gobernanza metropolitana (SUPER_ADMIN)
app.use('/api/admin', authMiddleware, roleMiddleware(['SUPER_ADMIN']), adminRoutes);

// Rutas de notificaciones y usuarios
app.use('/api/notificaciones', usuariosRoutes);
app.use('/api/usuarios', usuariosRoutes);

// Rutas de entidades y catálogo
app.use('/api/entidades', entidadesRoutes);

// Rutas de incidentes
app.use('/api/incidentes', incidentesRoutes);

// Handler 404 JSON para rutas /api/* no existentes
app.use('/api', (req, res) => {
    res.status(404).json({ error: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
});

// Middleware global de manejo de errores
app.use((err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }

    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ error: 'La imagen excede el tamaño máximo permitido de 5 MB.' });
        }
        return res.status(400).json({ error: `Error en la carga de archivo: ${err.message}` });
    }

    if ((err instanceof SyntaxError && err.status === 400 && 'body' in err) || err.type === 'entity.parse.failed') {
        return res.status(400).json({ error: 'JSON malformado en el cuerpo de la solicitud.' });
    }

    if (err.type === 'entity.too.large') {
        return res.status(413).json({ error: 'El cuerpo de la solicitud excede el límite permitido (2MB).' });
    }

    if (err.message && err.message.startsWith('Bloqueado por CORS:')) {
        return res.status(403).json({ error: err.message });
    }

    const statusCode = err.statusCode || err.status || 500;
    if (statusCode >= 400 && statusCode < 500) {
        return res.status(statusCode).json({ error: err.message || 'Solicitud inválida.' });
    }

    logger.error({ err, method: req.method, path: req.originalUrl }, 'Error interno no controlado');
    return res.status(500).json({ error: 'Error interno del servidor.' });
});

process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'Unhandled Promise Rejection');
});

process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught Exception');
    process.exit(1);
});

const serverHttp = http.createServer(app);
const io = inicializarSocket(serverHttp);
app.set('io', io);

if (process.env.NODE_ENV !== 'test') {
    serverHttp.listen(PORT, () => {
        logger.info({ port: PORT }, 'Servidor HTTP activo');
    });
}

export { app, serverHttp, io };
export default app;
