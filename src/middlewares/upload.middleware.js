import multer from 'multer';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MIME_TYPES_PERMITIDOS = new Set(['image/jpeg', 'image/png', 'image/webp']);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_FILE_SIZE_BYTES
    },
    fileFilter: (req, file, cb) => {
        if (!file || !MIME_TYPES_PERMITIDOS.has(file.mimetype)) {
            const error = new Error('Formato de imagen no permitido. Solo se aceptan JPG, PNG o WEBP.');
            error.status = 400;
            error.statusCode = 400;
            return cb(error, false);
        }
        return cb(null, true);
    }
});

export const subirFotoIncidente = upload.single('foto');
export const subirFotoConfirmacion = upload.single('foto_adicional');
