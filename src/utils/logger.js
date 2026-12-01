import pino from 'pino';
import pinoHttp from 'pino-http';

export const logger = pino({
    level: process.env.LOG_LEVEL || 'info',
    redact: {
        paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            '*.password',
            '*.password_hash',
            '*.token',
            '*.secreto_2fa',
            '*.apiKey'
        ],
        censor: '[Redacted]'
    }
});

export const httpLogger = pinoHttp({
    logger,
    customLogLevel: (req, res, err) => {
        if (res.statusCode >= 500 || err) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
    },
    autoLogging: {
        ignore: (req) => {
            const path = (req.url || '').split('?')[0];
            return path === '/health' || path === '/api/health';
        }
    }
});
