import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { logger } from '../utils/logger.js';

const BUCKET_INCIDENTES = 'incidentes';
const EXTENSION_POR_MIME = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp'
};

let supabaseAdminClient = null;
let cachedConfigKey = null;

const crearError = (mensaje, statusCode = 500) => {
    const error = new Error(mensaje);
    error.statusCode = statusCode;
    return error;
};

const obtenerClienteSupabase = () => {
    const supabaseUrl = process.env.SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
        throw crearError('Configuración de almacenamiento incompleta (SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY ausentes).', 500);
    }

    const configKey = `${supabaseUrl}::${serviceRoleKey.length}`;
    if (!supabaseAdminClient || cachedConfigKey !== configKey) {
        supabaseAdminClient = createClient(supabaseUrl, serviceRoleKey, {
            auth: { persistSession: false }
        });
        cachedConfigKey = configKey;
    }

    return supabaseAdminClient;
};

export const subirImagenIncidente = async (file, carpeta = 'reportes') => {
    if (!file || !file.buffer) {
        throw crearError('Archivo de imagen inválido o vacío.', 400);
    }

    const ext = EXTENSION_POR_MIME[file.mimetype];
    if (!ext) {
        throw crearError('Formato de imagen no permitido. Solo se aceptan JPG, PNG o WEBP.', 400);
    }

    const supabase = obtenerClienteSupabase();
    const carpetaLimpia = String(carpeta || 'reportes').replace(/^\/+|\/+$/g, '') || 'reportes';
    const ruta = `${carpetaLimpia}/${Date.now()}-${crypto.randomUUID()}.${ext}`;

    const { error } = await supabase.storage
        .from(BUCKET_INCIDENTES)
        .upload(ruta, file.buffer, {
            contentType: file.mimetype,
            upsert: false
        });

    if (error) {
        logger.error({ err: error, ruta, bucket: BUCKET_INCIDENTES }, 'Error al subir evidencia a Supabase Storage');
        throw crearError(`No se pudo almacenar la imagen en Storage: ${error.message}`, 500);
    }

    const { data: publicUrlData } = supabase.storage
        .from(BUCKET_INCIDENTES)
        .getPublicUrl(ruta);

    return publicUrlData.publicUrl;
};

export const eliminarImagenPorUrl = async (publicUrl) => {
    try {
        if (!publicUrl || typeof publicUrl !== 'string') return;
        const marcador = `/storage/v1/object/public/${BUCKET_INCIDENTES}/`;
        const idx = publicUrl.indexOf(marcador);
        if (idx === -1) return;

        const ruta = publicUrl.slice(idx + marcador.length).split('?')[0];
        if (!ruta) return;

        const supabase = obtenerClienteSupabase();
        const { error } = await supabase.storage.from(BUCKET_INCIDENTES).remove([ruta]);
        if (error) {
            logger.warn({ err: error, ruta, bucket: BUCKET_INCIDENTES }, 'No se pudo eliminar imagen anterior de Storage (best-effort)');
        }
    } catch (error) {
        logger.warn({ err: error, publicUrl }, 'Error inesperado al intentar eliminar imagen de Storage (best-effort)');
    }
};

export const eliminarImagenIncidentePorUrl = eliminarImagenPorUrl;
