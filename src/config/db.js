import pg from 'pg';
import { logger } from '../utils/logger.js';

const { Pool } = pg;

export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
});

pool.on('error', (err) => {
    logger.error({ err }, 'Error inesperado en cliente inactivo de pg.Pool');
});

// Verificación inicial de conexión
pool.query('SELECT NOW()', (err, res) => {
    if (err) {
        logger.error({ err }, 'Error al conectar con PostgreSQL en Supabase');
    } else {
        logger.info({ db_time: res.rows[0].now }, 'Conexión exitosa a PostgreSQL en Supabase');
    }
});
