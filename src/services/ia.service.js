import { logger } from '../utils/logger.js';

const GEMINI_TIMEOUT_MS = 10000;
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
const MAX_DIAGNOSTICO_CHARS = 160;
const MAX_RECOMENDACION_CHARS = 240;

const truncarTexto = (texto, maxLen) => {
    const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
    if (limpio.length <= maxLen) return limpio;
    return `${limpio.slice(0, maxLen - 3).trim()}...`;
};

const clampearConfianza = (valor, defecto = 50) => {
    const num = Number(valor);
    if (!Number.isFinite(num)) return Number(defecto.toFixed(2));
    return Number(Math.min(100, Math.max(0, num)).toFixed(2));
};

const extraerHoraEntera = (horaLima) => {
    if (!horaLima || typeof horaLima !== 'string') return null;
    const match = horaLima.match(/^(\d{1,2}):/);
    if (!match) return null;
    const hora = Number(match[1]);
    return Number.isFinite(hora) ? hora : null;
};

const generarFallbackDeterministico = (contexto) => {
    const categoria = contexto?.categoria_nombre || 'incidente urbano';
    const distrito = contexto?.distrito || 'Lima Metropolitana';
    const severidad = contexto?.severidad || 'MEDIA';
    const reportesCercanos = Number(contexto?.reportes_similares_cercanos) || 0;
    const tieneFoto = Boolean(contexto?.file?.buffer);
    const hora = extraerHoraEntera(contexto?.hora_lima);
    const esMadrugada = hora !== null && hora >= 0 && hora < 6;

    let diagnostico;
    let recomendacion;
    let confianza;

    if (tieneFoto) {
        diagnostico = truncarTexto(
            `Reporte de ${categoria} en ${distrito} con evidencia fotográfica adjunta pendiente de validación visual.`,
            MAX_DIAGNOSTICO_CHARS
        );
        if (reportesCercanos >= 1) {
            recomendacion = truncarTexto(
                'Corroboración múltiple en la zona con evidencia fotográfica. Priorizar revisión visual y despacho de cuadrilla técnica.',
                MAX_RECOMENDACION_CHARS
            );
            confianza = 78.0;
        } else {
            recomendacion = truncarTexto(
                'Revisar manualmente la fotografía adjunta para confirmar la avería antes de despachar cuadrilla o desestimar.',
                MAX_RECOMENDACION_CHARS
            );
            confianza = 65.0;
        }
    } else {
        diagnostico = truncarTexto(
            `Reporte ciudadano sin evidencia fotográfica para "${categoria}" en ${distrito}.`,
            MAX_DIAGNOSTICO_CHARS
        );
        if (reportesCercanos >= 1) {
            recomendacion = truncarTexto(
                'Existen reportes similares recientes en un radio de 300 m. Priorizar verificación operativa y despacho por corroboración múltiple.',
                MAX_RECOMENDACION_CHARS
            );
            confianza = 72.0;
        } else if (esMadrugada) {
            recomendacion = truncarTexto(
                'Horario de madrugada sin foto ni reportes cercanos. Verificar por cámaras de videovigilancia o patrullaje preventivo.',
                MAX_RECOMENDACION_CHARS
            );
            confianza = 45.0;
        } else {
            recomendacion = truncarTexto(
                'Sin foto ni corroboración cercana. Aguardar confirmaciones vecinales (15-60 min) antes de desplegar cuadrilla pesada, salvo riesgo crítico.',
                MAX_RECOMENDACION_CHARS
            );
            confianza = 40.0;
        }
    }

    return {
        ia_diagnostico: diagnostico,
        ia_recomendacion: recomendacion,
        ia_confianza: clampearConfianza(confianza),
        ia_severidad: severidad,
        fuente: 'fallback'
    };
};

const construirPrompt = (contexto) => {
    const tieneFoto = Boolean(contexto?.file?.buffer);
    const reportesCercanos = Number(contexto?.reportes_similares_cercanos) || 0;
    const observaciones = contexto?.observaciones_ciudadano
        ? String(contexto.observaciones_ciudadano).trim()
        : 'Sin observaciones adicionales';

    const reglas = tieneFoto
        ? [
            'Se adjunta una fotografía del reporte. Analízala junto con el contexto.',
            'En "ia_diagnostico" (máx. 160 caracteres): describe breve y técnicamente la avería vial o sanitaria visible, o indica explícitamente si la imagen no corresponde a un incidente urbano o es ilegible.',
            'En "ia_recomendacion" (máx. 240 caracteres): orienta al operador sobre si conviene priorizar/despachar cuadrilla, validar en campo o considerar desestimación por evidencia incongruente o falsa.'
        ].join('\n- ')
        : [
            'NO se adjuntó fotografía.',
            'En "ia_diagnostico" (máx. 160 caracteres): indica explícitamente que es un reporte ciudadano sin evidencia fotográfica para esa categoría.',
            'En "ia_recomendacion" (máx. 240 caracteres): evalúa hora de Lima y reportes similares cercanos:',
            '  * Si reportes_similares_cercanos >= 1: recomienda priorizar verificación/despacho por corroboración múltiple en la zona.',
            '  * Si la hora de Lima está entre 00:00 y 05:59 y reportes_similares_cercanos == 0: recomienda verificación por cámaras de videovigilancia o patrullaje preventivo (no sugerir esperar testigos).',
            '  * Si es horario diurno/tarde (06:00 a 23:59) y reportes_similares_cercanos == 0: recomienda aguardar confirmaciones vecinales (15-60 min) antes de desplegar cuadrilla pesada, salvo riesgo crítico.'
        ].join('\n- ');

    return `Eres un asistente técnico de despacho urbano para Lima Metropolitana (plataforma VíaAlerta).
Evalúa el siguiente incidente y responde EXCLUSIVAMENTE en JSON válido con este esquema exacto:
{
  "ia_diagnostico": "string (máximo 160 caracteres)",
  "ia_recomendacion": "string (máximo 240 caracteres)",
  "ia_confianza": 0
}
Donde "ia_confianza" es un número entre 0 y 100 que representa tu nivel de confianza operativa en el reporte.

Contexto del incidente (sin datos personales):
- Categoría: ${contexto.categoria_nombre}
- Severidad predefinida: ${contexto.severidad}
- Distrito: ${contexto.distrito || 'No especificado'}
- Dirección referencial: ${contexto.direccion_referencial || 'Ubicación georreferenciada'}
- Observaciones ciudadanas: ${observaciones}
- Hora local en Lima (24h): ${contexto.hora_lima}
- Reportes similares activos en últimos 120 min a menos de 300 m: ${reportesCercanos}

Reglas obligatorias:
- ${reglas}`;
};

const parsearJsonSeguro = (texto) => {
    if (!texto || typeof texto !== 'string') return null;
    const limpio = texto
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
    return JSON.parse(limpio);
};

export const analizarIncidenteConIA = async (contexto = {}) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    const severidadFinal = contexto?.severidad || 'MEDIA';

    if (!apiKey) {
        logger.warn('GEMINI_API_KEY no configurada. Aplicando fallback determinístico.');
        return generarFallbackDeterministico(contexto);
    }

    const parts = [{ text: construirPrompt(contexto) }];

    if (contexto?.file?.buffer && contexto?.file?.mimetype) {
        parts.push({
            inlineData: {
                mimeType: contexto.file.mimetype,
                data: contexto.file.buffer.toString('base64')
            }
        });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    try {
        const response = await fetch(GEMINI_ENDPOINT, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
            },
            body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: {
                    responseMimeType: 'application/json',
                    temperature: 0.2
                }
            }),
            signal: controller.signal
        });

        if (!response.ok) {
            let resumenError = '';
            try {
                const rawError = await response.text();
                resumenError = rawError.replace(/\s+/g, ' ').slice(0, 240);
            } catch {
                resumenError = 'Sin cuerpo de error';
            }
            logger.error({ status: response.status, resumenError }, 'Error HTTP al invocar Gemini');
            return generarFallbackDeterministico(contexto);
        }

        const data = await response.json();
        const responseParts = data?.candidates?.[0]?.content?.parts || [];
        const textoRespuesta = responseParts
            .map((p) => (typeof p?.text === 'string' ? p.text : ''))
            .join('')
            .trim();

        const parsed = parsearJsonSeguro(textoRespuesta);
        if (
            !parsed ||
            typeof parsed.ia_diagnostico !== 'string' ||
            !parsed.ia_diagnostico.trim() ||
            typeof parsed.ia_recomendacion !== 'string' ||
            !parsed.ia_recomendacion.trim()
        ) {
            logger.warn('Respuesta JSON de Gemini incompleta o inválida. Aplicando fallback determinístico.');
            return generarFallbackDeterministico(contexto);
        }

        return {
            ia_diagnostico: truncarTexto(parsed.ia_diagnostico, MAX_DIAGNOSTICO_CHARS),
            ia_recomendacion: truncarTexto(parsed.ia_recomendacion, MAX_RECOMENDACION_CHARS),
            ia_confianza: clampearConfianza(parsed.ia_confianza, contexto?.file?.buffer ? 70 : 50),
            ia_severidad: severidadFinal,
            fuente: 'gemini'
        };
    } catch (error) {
        const motivo = error?.name === 'AbortError'
            ? `Timeout excedido (${GEMINI_TIMEOUT_MS} ms)`
            : (error?.message || 'Error de red desconocido');
        logger.error({ motivo, errorName: error?.name }, 'Fallo al consultar Gemini');
        return generarFallbackDeterministico(contexto);
    } finally {
        clearTimeout(timeoutId);
    }
};
