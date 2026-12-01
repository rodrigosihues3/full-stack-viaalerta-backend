import * as incidentesService from '../services/incidentes.service.js';

export const listarIncidentes = async (req, res, next) => {
    try {
        const incidentes = await incidentesService.listarIncidentes(req.usuario);
        return res.status(200).json(incidentes);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const obtenerCercanos = async (req, res, next) => {
    try {
        const incidentes = await incidentesService.obtenerIncidentesCercanos(req.query, req.usuario);
        return res.status(200).json(incidentes);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const obtenerUbicacion = async (req, res, next) => {
    try {
        const { lat, lng, categoria_id, categoriaId } = req.query;
        const resultado = await incidentesService.consultarUbicacion({
            lat,
            lng,
            categoriaId: categoria_id || categoriaId
        });
        return res.status(200).json(resultado);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const obtenerIncidente = async (req, res, next) => {
    try {
        const { id } = req.params;
        const incidente = await incidentesService.obtenerIncidentePorId(id, req.usuario);
        return res.status(200).json(incidente);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const obtenerPorId = obtenerIncidente;

export const crearIncidente = async (req, res, next) => {
    try {
        const nuevoIncidente = await incidentesService.crearIncidente(req.body, req.usuario.id, req.file);
        return res.status(201).json(nuevoIncidente);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const notificarCiudadano = async (req, res, next) => {
    try {
        const { id } = req.params;
        const io = req.app?.get ? req.app.get('io') : null;
        const notificacion = await incidentesService.notificarCiudadanoIncidente(id, req.body, req.usuario, io);
        return res.status(201).json(notificacion);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const actualizarEvidencia = async (req, res, next) => {
    try {
        const { id } = req.params;
        const incidenteActualizado = await incidentesService.actualizarEvidenciaIncidente(id, req.usuario, req.file);
        return res.status(200).json(incidenteActualizado);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const cambiarEstado = async (req, res, next) => {
    try {
        const { id } = req.params;
        const resultado = await incidentesService.cambiarEstado(id, req.body, req.usuario);
        return res.status(200).json(resultado);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};

export const confirmarIncidente = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { foto_adicional_url } = req.body || {};
        const resultado = await incidentesService.confirmarIncidente(id, req.usuario.id, foto_adicional_url, req.file);
        return res.status(201).json(resultado);
    } catch (error) {
        if (error.statusCode && error.statusCode < 500) {
            return res.status(error.statusCode).json({ error: error.message });
        }
        return next(error);
    }
};
