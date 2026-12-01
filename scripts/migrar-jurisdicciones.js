import bcrypt from 'bcryptjs';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
    try {
        process.loadEnvFile('.env');
    } catch {
        // En entornos como Render las variables ya están cargadas en process.env
    }
}

const { pool } = await import('../src/config/db.js');

const CENTROS_SEDAPAL = [
    {
        sigla: 'SEDAPAL-BRE',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios Breña',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro Breña',
        latitud: -12.0589,
        longitud: -77.0504,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.brena@sedapal.com.pe',
        distritos_cobertura: [
            'cercado de lima',
            'lima',
            'brena',
            'jesus maria',
            'pueblo libre',
            'magdalena del mar',
            'san miguel',
            'la victoria'
        ],
        operador_dni: '70000101',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL Breña'
    },
    {
        sigla: 'SEDAPAL-SUR',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios Surquillo',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro Surquillo',
        latitud: -12.1117,
        longitud: -77.0169,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.surquillo@sedapal.com.pe',
        distritos_cobertura: [
            'barranco',
            'chorrillos',
            'lince',
            'miraflores',
            'san borja',
            'san isidro',
            'santiago de surco',
            'surquillo'
        ],
        operador_dni: '70000102',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL Surquillo'
    },
    {
        sigla: 'SEDAPAL-ATE',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios Ate-Vitarte',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro Ate-Vitarte',
        latitud: -12.0265,
        longitud: -76.9182,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.ate@sedapal.com.pe',
        distritos_cobertura: [
            'ate',
            'santa anita',
            'el agustino',
            'la molina',
            'san luis',
            'lurigancho',
            'lurigancho-chosica',
            'chosica',
            'chaclacayo',
            'cieneguilla'
        ],
        operador_dni: '70000103',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL Ate-Vitarte'
    },
    {
        sigla: 'SEDAPAL-SJL',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios San Juan de Lurigancho',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro San Juan de Lurigancho',
        latitud: -11.9877,
        longitud: -77.0014,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.sjl@sedapal.com.pe',
        distritos_cobertura: [
            'san juan de lurigancho',
            'san antonio'
        ],
        operador_dni: '70000104',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL SJL'
    },
    {
        sigla: 'SEDAPAL-COM',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios Comas',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro Comas',
        latitud: -11.9367,
        longitud: -77.0587,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.comas@sedapal.com.pe',
        distritos_cobertura: [
            'comas',
            'carabayllo',
            'independencia',
            'los olivos',
            'puente piedra',
            'rimac',
            'san martin de porres'
        ],
        operador_dni: '70000105',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL Comas'
    },
    {
        sigla: 'SEDAPAL-CAL',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios Callao',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro Callao',
        latitud: -12.0566,
        longitud: -77.1181,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.callao@sedapal.com.pe',
        distritos_cobertura: [
            'callao',
            'bellavista',
            'carmen de la legua reynoso',
            'carmen de la legua-reynoso',
            'la perla',
            'la punta',
            'ventanilla',
            'mi peru',
            'ancon',
            'santa rosa'
        ],
        operador_dni: '70000106',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL Callao'
    },
    {
        sigla: 'SEDAPAL-VES',
        ruc: '20100152356',
        tipo: 'EMPRESA_ESTATAL',
        nombre_oficial: 'SEDAPAL Centro de Servicios Villa El Salvador',
        jurisdiccion_competencia: 'Saneamiento (Agua y Alcantarillado) - Centro Villa El Salvador',
        latitud: -12.2128,
        longitud: -76.9372,
        telefono_emergencia: '(01) 317-8000',
        correo_despacho: 'operaciones.ves@sedapal.com.pe',
        distritos_cobertura: [
            'villa el salvador',
            'san juan de miraflores',
            'villa maria del triunfo',
            'lurin',
            'pachacamac',
            'punta hermosa',
            'punta negra',
            'san bartolo',
            'santa maria del mar',
            'pucusana'
        ],
        operador_dni: '70000107',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'SEDAPAL VES'
    }
];

const MUNICIPALIDADES_SEED = [
    {
        sigla: 'MDBRE',
        ruc: '20900000001',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de Breña',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Breña',
        latitud: -12.0574,
        longitud: -77.0531,
        telefono_emergencia: '(01) 423-9900',
        correo_despacho: 'operaciones@munibrena.gob.pe',
        distritos_cobertura: ['brena'],
        operador_dni: '70000108',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Breña'
    },
    {
        sigla: 'MDJM',
        ruc: '20900000002',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de Jesús María',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Jesús María',
        latitud: -12.0757,
        longitud: -77.0434,
        telefono_emergencia: '(01) 614-1212',
        correo_despacho: 'operaciones@munijesusmaria.gob.pe',
        distritos_cobertura: ['jesus maria'],
        operador_dni: '70000109',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Jesús María'
    },
    {
        sigla: 'MDLV',
        ruc: '20900000003',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de La Victoria',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - La Victoria',
        latitud: -12.0653,
        longitud: -77.0309,
        telefono_emergencia: '(01) 510-2070',
        correo_despacho: 'operaciones@munilavictoria.gob.pe',
        distritos_cobertura: ['la victoria'],
        operador_dni: '70000110',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni La Victoria'
    },
    {
        sigla: 'MDL',
        ruc: '20900000004',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de Lince',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Lince',
        latitud: -12.0846,
        longitud: -77.0355,
        telefono_emergencia: '(01) 619-1818',
        correo_despacho: 'operaciones@munilince.gob.pe',
        distritos_cobertura: ['lince'],
        operador_dni: '70000111',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Lince'
    },
    {
        sigla: 'MDPL',
        ruc: '20900000005',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de Pueblo Libre',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Pueblo Libre',
        latitud: -12.0777,
        longitud: -77.0628,
        telefono_emergencia: '(01) 202-3880',
        correo_despacho: 'operaciones@muniplibre.gob.pe',
        distritos_cobertura: ['pueblo libre'],
        operador_dni: '70000112',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Pueblo Libre'
    },
    {
        sigla: 'MDR',
        ruc: '20900000006',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital del Rímac',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Rímac',
        latitud: -12.0365,
        longitud: -77.0286,
        telefono_emergencia: '(01) 481-6000',
        correo_despacho: 'operaciones@munirimac.gob.pe',
        distritos_cobertura: ['rimac'],
        operador_dni: '70000113',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Rímac'
    },
    {
        sigla: 'MSI',
        ruc: '20900000007',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de San Isidro',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - San Isidro',
        latitud: -12.0977,
        longitud: -77.0365,
        telefono_emergencia: '(01) 513-9000',
        correo_despacho: 'operaciones@munisanisidro.gob.pe',
        distritos_cobertura: ['san isidro'],
        operador_dni: '70000114',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni San Isidro'
    },
    {
        sigla: 'MMIRA',
        ruc: '20900000008',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de Miraflores',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Miraflores',
        latitud: -12.1211,
        longitud: -77.0293,
        telefono_emergencia: '(01) 617-7272',
        correo_despacho: 'operaciones@munimiraflores.gob.pe',
        distritos_cobertura: ['miraflores'],
        operador_dni: '70000115',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Miraflores'
    },
    {
        sigla: 'MDSURQ',
        ruc: '20900000009',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de Surquillo',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - Surquillo',
        latitud: -12.1149,
        longitud: -77.0218,
        telefono_emergencia: '(01) 241-0413',
        correo_despacho: 'operaciones@munisurquillo.gob.pe',
        distritos_cobertura: ['surquillo'],
        operador_dni: '70000116',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni Surquillo'
    },
    {
        sigla: 'MSB',
        ruc: '20900000010',
        tipo: 'MUNICIPALIDAD',
        nombre_oficial: 'Municipalidad Distrital de San Borja',
        jurisdiccion_competencia: 'Vialidad Urbana y Espacios Públicos - San Borja',
        latitud: -12.1066,
        longitud: -77.0017,
        telefono_emergencia: '(01) 612-5555',
        correo_despacho: 'operaciones@munisanborja.gob.pe',
        distritos_cobertura: ['san borja'],
        operador_dni: '70000117',
        operador_nombres: 'Operador Técnico',
        operador_apellidos: 'Muni San Borja'
    }
];

const SIGLAS_OFICIALES = [
    'MML',
    ...CENTROS_SEDAPAL.map((c) => c.sigla),
    ...MUNICIPALIDADES_SEED.map((m) => m.sigla)
];

const migrarJurisdicciones = async () => {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        console.log('1. Aplicando ajustes de esquema en entidades_publicas...');
        const { rows: rucConstraints } = await client.query(`
            SELECT conname
            FROM pg_constraint
            WHERE conrelid = 'public.entidades_publicas'::regclass
              AND contype = 'u'
              AND pg_get_constraintdef(oid) = 'UNIQUE (ruc)'
        `);

        for (const constraint of rucConstraints) {
            const safeName = constraint.conname.replace(/"/g, '""');
            await client.query(`ALTER TABLE public.entidades_publicas DROP CONSTRAINT IF EXISTS "${safeName}"`);
            console.log(`   - Constraint UNIQUE(ruc) eliminada: ${constraint.conname}`);
        }

        await client.query(`
            ALTER TABLE public.entidades_publicas
            ADD COLUMN IF NOT EXISTS distritos_cobertura TEXT[] NOT NULL DEFAULT '{}'
        `);

        await client.query(`
            ALTER TABLE public.entidades_publicas
            ADD COLUMN IF NOT EXISTS tipo VARCHAR(30) NOT NULL DEFAULT 'MUNICIPALIDAD'
        `);

        await client.query(`
            ALTER TABLE public.entidades_publicas
            ADD COLUMN IF NOT EXISTS latitud DOUBLE PRECISION
        `);

        await client.query(`
            ALTER TABLE public.entidades_publicas
            ADD COLUMN IF NOT EXISTS longitud DOUBLE PRECISION
        `);

        const { rows: tipoChecks } = await client.query(`
            SELECT conname
            FROM pg_constraint
            WHERE conrelid = 'public.entidades_publicas'::regclass
              AND conname = 'chk_entidades_publicas_tipo'
        `);

        if (tipoChecks.length === 0) {
            await client.query(`
                ALTER TABLE public.entidades_publicas
                ADD CONSTRAINT chk_entidades_publicas_tipo
                CHECK (tipo IN ('MUNICIPALIDAD', 'EMPRESA_ESTATAL'))
            `);
            console.log('   - Restricción CHECK chk_entidades_publicas_tipo creada.');
        }

        console.log('   - Columnas distritos_cobertura, tipo, latitud y longitud verificadas/creadas.');

        console.log('2. Insertando/actualizando los 7 Centros de Servicios de SEDAPAL...');
        const entidadesInsertadas = new Map();

        for (const centro of CENTROS_SEDAPAL) {
            const { rows } = await client.query(
                `INSERT INTO public.entidades_publicas (
                    ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia,
                    latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10)
                 ON CONFLICT (sigla) DO UPDATE SET
                    ruc = EXCLUDED.ruc,
                    nombre_oficial = EXCLUDED.nombre_oficial,
                    tipo = EXCLUDED.tipo,
                    jurisdiccion_competencia = EXCLUDED.jurisdiccion_competencia,
                    latitud = EXCLUDED.latitud,
                    longitud = EXCLUDED.longitud,
                    telefono_emergencia = EXCLUDED.telefono_emergencia,
                    correo_despacho = EXCLUDED.correo_despacho,
                    activa = TRUE,
                    distritos_cobertura = EXCLUDED.distritos_cobertura
                 RETURNING id, sigla`,
                [
                    centro.ruc,
                    centro.sigla,
                    centro.nombre_oficial,
                    centro.tipo,
                    centro.jurisdiccion_competencia,
                    centro.latitud,
                    centro.longitud,
                    centro.telefono_emergencia,
                    centro.correo_despacho,
                    centro.distritos_cobertura
                ]
            );
            entidadesInsertadas.set(centro.sigla, rows[0].id);
        }

        const sedapalBreId = entidadesInsertadas.get('SEDAPAL-BRE');

        await client.query(
            `UPDATE public.categorias_incidentes
             SET entidad_responsable_id = $1
             WHERE id IN ('CAT-03', 'CAT-04')`,
            [sedapalBreId]
        );
        console.log(`   - Categorías CAT-03 y CAT-04 re-apuntadas a SEDAPAL-BRE (${sedapalBreId}).`);

        console.log('3. Verificando y eliminando registro genérico anterior de SEDAPAL...');
        const { rows: oldSedapalRows } = await client.query(`
            SELECT id, sigla, nombre_oficial
            FROM public.entidades_publicas
            WHERE UPPER(sigla) = 'SEDAPAL'
        `);

        if (oldSedapalRows.length > 0) {
            for (const oldSedapal of oldSedapalRows) {
                const oldId = oldSedapal.id;

                await client.query(
                    `UPDATE public.categorias_incidentes
                     SET entidad_responsable_id = $1
                     WHERE entidad_responsable_id = $2`,
                    [sedapalBreId, oldId]
                );

                await client.query(
                    `DELETE FROM public.notificaciones_usuario
                     WHERE usuario_id IN (
                         SELECT id FROM public.usuarios WHERE entidad_id = $1
                     )`,
                    [oldId]
                );

                await client.query(
                    `DELETE FROM public.confirmaciones_incidente
                     WHERE incidente_id IN (
                         SELECT id FROM public.incidentes WHERE entidad_asignada_id = $1
                     )
                        OR usuario_id IN (
                         SELECT id FROM public.usuarios WHERE entidad_id = $1
                     )`,
                    [oldId]
                );

                await client.query(
                    `DELETE FROM public.historial_estados_incidente
                     WHERE incidente_id IN (
                         SELECT id FROM public.incidentes WHERE entidad_asignada_id = $1
                     )
                        OR operador_id IN (
                         SELECT id FROM public.usuarios WHERE entidad_id = $1
                     )`,
                    [oldId]
                );

                await client.query(
                    `UPDATE public.incidentes
                     SET operador_resolucion_id = NULL
                     WHERE operador_resolucion_id IN (
                         SELECT id FROM public.usuarios WHERE entidad_id = $1
                     )`,
                    [oldId]
                );

                await client.query(
                    `DELETE FROM public.incidentes WHERE entidad_asignada_id = $1`,
                    [oldId]
                );

                await client.query(
                    `DELETE FROM public.usuarios WHERE entidad_id = $1`,
                    [oldId]
                );

                await client.query(
                    `DELETE FROM public.entidades_publicas WHERE id = $1`,
                    [oldId]
                );

                console.log(`   - Registro genérico SEDAPAL eliminado en cascada (id: ${oldId}).`);
            }
        } else {
            console.log("   - No existe registro con UPPER(sigla) = 'SEDAPAL' (ya fue removido o consolidado).");
        }

        console.log('4. Actualizando MML y haciendo seed de 10 municipalidades...');
        const { rows: mmlRows } = await client.query(`
            SELECT id, sigla
            FROM public.entidades_publicas
            WHERE UPPER(sigla) IN ('MML', 'MML-LIMA')
            ORDER BY CASE WHEN UPPER(sigla) = 'MML' THEN 0 ELSE 1 END
            LIMIT 1
        `);

        if (mmlRows.length > 0) {
            const mmlId = mmlRows[0].id;
            await client.query(
                `UPDATE public.entidades_publicas
                 SET sigla = 'MML',
                     tipo = 'MUNICIPALIDAD',
                     jurisdiccion_competencia = 'Vialidad Urbana y Pistas Metropolitanas',
                     latitud = -12.046374,
                     longitud = -77.042793,
                     activa = TRUE,
                     distritos_cobertura = ARRAY['cercado de lima', 'lima']
                 WHERE id = $1`,
                [mmlId]
            );
            entidadesInsertadas.set('MML', mmlId);
            console.log(`   - MML actualizada (id: ${mmlId}, sigla previa: ${mmlRows[0].sigla}).`);
        } else {
            const { rows: nuevaMml } = await client.query(
                `INSERT INTO public.entidades_publicas (
                    ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia,
                    latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura
                 ) VALUES (
                    '20131380951', 'MML', 'Municipalidad Metropolitana de Lima', 'MUNICIPALIDAD',
                    'Vialidad Urbana y Pistas Metropolitanas', -12.046374, -77.042793,
                    '(01) 632-1300', 'operaciones@mml.gob.pe', TRUE, ARRAY['cercado de lima', 'lima']
                 )
                 RETURNING id`
            );
            entidadesInsertadas.set('MML', nuevaMml[0].id);
            console.log(`   - MML creada (id: ${nuevaMml[0].id}).`);
        }

        for (const muni of MUNICIPALIDADES_SEED) {
            const { rows } = await client.query(
                `INSERT INTO public.entidades_publicas (
                    ruc, sigla, nombre_oficial, tipo, jurisdiccion_competencia,
                    latitud, longitud, telefono_emergencia, correo_despacho, activa, distritos_cobertura
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE, $10)
                 ON CONFLICT (sigla) DO UPDATE SET
                    ruc = EXCLUDED.ruc,
                    nombre_oficial = EXCLUDED.nombre_oficial,
                    tipo = EXCLUDED.tipo,
                    jurisdiccion_competencia = EXCLUDED.jurisdiccion_competencia,
                    latitud = EXCLUDED.latitud,
                    longitud = EXCLUDED.longitud,
                    telefono_emergencia = EXCLUDED.telefono_emergencia,
                    correo_despacho = EXCLUDED.correo_despacho,
                    activa = TRUE,
                    distritos_cobertura = EXCLUDED.distritos_cobertura
                 RETURNING id, sigla`,
                [
                    muni.ruc,
                    muni.sigla,
                    muni.nombre_oficial,
                    muni.tipo,
                    muni.jurisdiccion_competencia,
                    muni.latitud,
                    muni.longitud,
                    muni.telefono_emergencia,
                    muni.correo_despacho,
                    muni.distritos_cobertura
                ]
            );
            entidadesInsertadas.set(muni.sigla, rows[0].id);
        }

        const { rows: desactivadas } = await client.query(
            `UPDATE public.entidades_publicas ep
             SET activa = FALSE
             WHERE ep.activa = TRUE
               AND NOT (UPPER(ep.sigla) = ANY($1::text[]))
               AND NOT EXISTS (SELECT 1 FROM public.incidentes i WHERE i.entidad_asignada_id = ep.id)
               AND NOT EXISTS (SELECT 1 FROM public.usuarios u WHERE u.entidad_id = ep.id)
             RETURNING id, sigla, nombre_oficial`,
            [SIGLAS_OFICIALES]
        );

        if (desactivadas.length > 0) {
            console.log('   - Entidades residuales de prueba desactivadas (0 incidentes, 0 usuarios):');
            for (const row of desactivadas) {
                console.log(`     * ${row.sigla} (${row.nombre_oficial})`);
            }
        }

        console.log('5. Creando operadores técnicos (Demo#1234)...');
        const passwordHash = await bcrypt.hash('Demo#1234', 10);
        const entidadesConOperador = [...CENTROS_SEDAPAL, ...MUNICIPALIDADES_SEED];

        for (const ent of entidadesConOperador) {
            const entidadId = entidadesInsertadas.get(ent.sigla);
            await client.query(
                `INSERT INTO public.usuarios (
                    entidad_id, rol, dni, email, password_hash,
                    nombres, apellidos, activo, dos_pasos_activo
                 ) VALUES ($1, 'OPERADOR_ENTIDAD', $2, $3, $4, $5, $6, TRUE, FALSE)
                 ON CONFLICT (email) DO NOTHING`,
                [
                    entidadId,
                    ent.operador_dni,
                    ent.correo_despacho.toLowerCase(),
                    passwordHash,
                    ent.operador_nombres,
                    ent.operador_apellidos
                ]
            );
        }

        await client.query('COMMIT');
        console.log('\nMigración jurisdiccional completada con éxito (COMMIT).\n');

        const { rows: resumen } = await client.query(`
            SELECT
                ep.sigla,
                ep.tipo,
                ep.latitud,
                ep.longitud,
                ep.jurisdiccion_competencia,
                ARRAY_LENGTH(ep.distritos_cobertura, 1) AS total_distritos,
                COALESCE(STRING_AGG(u.email, ', ' ORDER BY u.email), '(sin operador)') AS operadores
            FROM public.entidades_publicas ep
            LEFT JOIN public.usuarios u
                ON u.entidad_id = ep.id AND u.rol = 'OPERADOR_ENTIDAD' AND u.activo = TRUE
            WHERE ep.activa = TRUE
            GROUP BY ep.id, ep.sigla, ep.tipo, ep.latitud, ep.longitud, ep.jurisdiccion_competencia, ep.distritos_cobertura
            ORDER BY ep.tipo ASC, ep.sigla ASC
        `);

        console.log(`Total de entidades activas: ${resumen.length}`);
        console.table(resumen);
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error en migración jurisdiccional (ROLLBACK aplicado):', error);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
};

migrarJurisdicciones();
