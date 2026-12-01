import { normalizarTexto } from '../utils/validators.js';

const NOMINATIM_TIMEOUT_MS = 5000;
const NOMINATIM_USER_AGENT = 'ViaAlerta-UTP/1.0 (operaciones@viaalerta.pe)';

export const obtenerUbicacionPorCoordenadas = async (lat, lng) => {
    const latNum = Number(lat);
    const lngNum = Number(lng);

    if (
        !Number.isFinite(latNum) ||
        !Number.isFinite(lngNum) ||
        latNum < -90 ||
        latNum > 90 ||
        lngNum < -180 ||
        lngNum > 180
    ) {
        return { distrito: null, direccion_referencial: null, fuente: 'fallback' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), NOMINATIM_TIMEOUT_MS);

    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(latNum)}&lon=${encodeURIComponent(lngNum)}&addressdetails=1&accept-language=es`;
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'User-Agent': NOMINATIM_USER_AGENT,
                'Accept': 'application/json'
            },
            signal: controller.signal
        });

        if (!response.ok) {
            return { distrito: null, direccion_referencial: null, fuente: 'fallback' };
        }

        const data = await response.json();
        const address = data?.address || {};

        const distritoRaw =
            address.suburb ||
            address.city_district ||
            address.town ||
            address.village ||
            address.municipality ||
            address.city ||
            '';

        let distrito = distritoRaw ? String(distritoRaw).trim() : null;
        if (distrito && normalizarTexto(distrito) === 'lima') {
            distrito = 'Cercado de Lima';
        }

        const partesDireccion = [];
        if (address.road) {
            partesDireccion.push(
                address.house_number
                    ? `${address.road} ${address.house_number}`
                    : address.road
            );
        }
        if (address.neighbourhood) {
            partesDireccion.push(address.neighbourhood);
        }

        let direccionReferencial = partesDireccion.join(', ').trim();

        if (!direccionReferencial && data?.display_name) {
            direccionReferencial = String(data.display_name)
                .split(',')
                .slice(0, 3)
                .map((s) => s.trim())
                .filter(Boolean)
                .join(', ');
        }

        if (!direccionReferencial) {
            direccionReferencial = 'Ubicación georreferenciada';
        }

        return {
            distrito,
            direccion_referencial: direccionReferencial,
            fuente: 'nominatim'
        };
    } catch {
        return { distrito: null, direccion_referencial: null, fuente: 'fallback' };
    } finally {
        clearTimeout(timeoutId);
    }
};
