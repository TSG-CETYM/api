// controller encargado de manejar las rutas dinámicas para la ruta de totalizador
const mongodb = require('../dataBase/conexionMongo')
const { armaReturn } = require("../helpers/funciones");
const { generaCSVInformeCertificadosA, generaCSVInformesTotalizadores, generaCSVInformeRegistrosPesaje, generaCSVInformeLiquidacion } = require("../funciones/generaPdfInformeAuditoria");



const COLECCIONES = {
    COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR: 'usuarioAdministracion',
    COLECCION_REGISTRO_PESAJE: 'registroPesaje',
    COLECCION_AUDITORIA: 'historialAuditoria',
    USUARIO: 'usuario',
    PLANTA_PROCESAMIENTO: 'plantaProcesamiento',
    PARTIDA_INMOBILIARIA: 'partidaInmobiliaria',
    PRODUCCION_PRIMARIA: 'produccionPrimaria',
    DEPOSITO: 'deposito',
    INFORME_AUDITORIAS: 'informeAuditorias',
    NUEVO_CONTRIBUYENTE_ATM: 'nuevoContribuyenteATM',
    LOCALIDAD: 'localidad',
    DOCUMENTOS_VIGENTES: 'documentosVigentes',
    LIQUIDACION: 'liquidacion'
}
let objectID = require('mongodb').ObjectId;

const COLECCIONES_PARA_TOTALIZAR = [COLECCIONES.USUARIO, COLECCIONES.PARTIDA_INMOBILIARIA, COLECCIONES.DOCUMENTOS_VIGENTES];




// Funciones encargadas de preparar pipelines para las consultas de totalizadores
const preparaPipeline = ({ coleccion, fechaDesde, fechaHasta, idsLocalidad }) => {
    try {
        // Match base para todas las colecciones
        const match = {
            estado: 'A'
        }

        // Si viene fechas las cargamos al match
        if (fechaDesde) {
            match['data.fechaAlta'] = {
                $gte: new Date(fechaDesde)
            }
        }
        if (fechaHasta) {
            match['data.fechaAlta'] = {
                ...match['data.fechaAlta'] ?? {},
                $lte: new Date(fechaHasta)
            };
        }

        // Cargamos el facet base que se va a usar para todas las colecciones
        // Este facet es el que nos va a dar el total de registros
        const facet = {
            totalRegistros: [
                {
                    $count: 'total'
                }
            ]
        }

        switch (coleccion) {
            case COLECCIONES.USUARIO:
            case COLECCIONES.PARTIDA_INMOBILIARIA:

                if (coleccion == COLECCIONES.USUARIO) {
                    // Si es la colección de usuario, el mismo debe estar en ATM
                    match['data.usuarioEnATM'] = 'S';

                    // Ademas agregamos el total por perfiles
                    facet['totalPorPerfiles'] = [
                        {
                            $unwind: {
                                path: "$data.perfilUsuario",
                                preserveNullAndEmptyArrays: false
                            }
                        },
                        {
                            $group: {
                                _id: "$data.perfilUsuario",
                                cantidad: { $sum: 1 }
                            }
                        },
                        {
                            $project: {
                                perfil: "$_id",
                                cantidad: 1,
                                _id: 0
                            }
                        }
                    ]

                }

                // Analizamos si vienen localidades o no
                if (idsLocalidad && idsLocalidad.length > 0) {
                    // Se obtiene el key del campo en donde van las actividades
                    const keyLocalidad = coleccion === COLECCIONES.USUARIO ? 'data.direccion.idLocalidad' : 'data.idLocalidad';
                    match[keyLocalidad] = {
                        $in: idsLocalidad
                    };
                }
                break;
            case COLECCIONES.DOCUMENTOS_VIGENTES:
                // Cargamos el facet para los documentos vigentes    
                // Aqui agrupamos por tipo de documento, ademas agregamos los usuarios y los registros relacionados por cada tipo de documento
                facet['totalPorTipoDocumento'] = [
                    {
                        $group: {
                            _id: "$data.tipoDocumento",
                            cantidad: { $sum: 1 },
                            idUsuarios: { $addToSet: "$data.idUsuario" },
                            idRegistrosRelacion: { $addToSet: "$data.idRegistroRelacion" }
                        }
                    },
                    {
                        $project: {
                            tipoDocumento: "$_id",
                            cantidad: 1,
                            idUsuarios: 1,
                            idRegistrosRelacion: 1,
                            _id: 0
                        }
                    }
                ];
                break;
        }

        // Creamos el pipeline final
        const pipeline = [
            {
                $match: match
            },
            {
                $facet: facet
            }
        ]

        return {
            ok: true,
            data: pipeline
        }

    } catch (error) {
        console.log("error preparaPipeline: ", error);
        return {
            ok: false,
            msj: 'Ocurrio un error al preparar el pipeline'
        }
    }
}





const getTotalizadores = async ({ fechaDesde, fechaHasta, idsDepartamentos, urlMongo }) => {
    try {
        // Validamos que venga la url de mongo
        const db = await new mongodb.MongoConexion().initDb(urlMongo);

        // Objeto para almacenar los ids de las colecciones
        const idsPorColecciones = {
            [COLECCIONES.LOCALIDAD]: [],
            [COLECCIONES.USUARIO]: [],
            [COLECCIONES.PRODUCCION_PRIMARIA]: []
        }
        // Aqui vamos a almacenar los totalizadores a enviar
        const totalizadores = {}

        // Si tenemos algun id de departamento, buscamos las localidades que pertenecen a esos departamentos
        if (idsDepartamentos && idsDepartamentos.length > 0) {
            const consulta = {
                'data.idDepartamento': {
                    $in: idsDepartamentos
                }
            }
            const resultado = await db.collection(COLECCIONES.LOCALIDAD).find(consulta).toArray();
            if (resultado && resultado.length > 0) {
                // Guardamos los ids de las localidades en el objeto idsPorColecciones
                resultado.forEach(localidad => {
                    idsPorColecciones[COLECCIONES.LOCALIDAD].push(localidad._id.toString());
                });
            }
        }

        // Recorremos las colecciones para totalizar
        for (let i = 0; i < COLECCIONES_PARA_TOTALIZAR.length; i++) {
            const coleccion = COLECCIONES_PARA_TOTALIZAR[i];
            // Preparamos el pipeline para la consulta dependiendo de la colección
            const pipeline = preparaPipeline({
                coleccion,
                fechaDesde,
                fechaHasta,
                idsLocalidad: idsPorColecciones[COLECCIONES.LOCALIDAD]
            });

            if (!pipeline.ok) {
                return {
                    ok: false,
                    msg: pipeline.msj,
                    data: null
                }
            }

            // Ejecutamos la consulta
            const resultado = await db.collection(coleccion).aggregate(pipeline.data).toArray();
            if (resultado && resultado.length > 0) {
                const { totalRegistros, totalPorTipoDocumento, totalPorPerfiles } = resultado[0];
                // Guardamos el totalizador, si no hay registros el total es 0
                const total = (totalRegistros && totalRegistros.length > 0) ? totalRegistros[0].total : 0;
                totalizadores[coleccion] = {
                    total: total,
                };
                // Si es la colección de usuario, guardamos el total por perfiles
                if (totalPorPerfiles && coleccion === COLECCIONES.USUARIO) {
                    totalizadores[coleccion].totalPorPerfiles = totalPorPerfiles;
                }


                // Si la coleccion es DOCUMENTOS_VIGENTES  guardamos los ids de los usuarios y los ids de los registros relacionados
                if (coleccion === COLECCIONES.DOCUMENTOS_VIGENTES && totalPorTipoDocumento && totalPorTipoDocumento.length > 0) {
                    // Creamos el array de totalizadores por tipo de documento
                    totalizadores[coleccion].totalPorTipoDocumento = []

                    // Recorremos los ids y los agregamos al array de idsPorColecciones
                    totalPorTipoDocumento.forEach(doc => {
                        // Si es CA, agregamos los ids de usuarios
                        if (doc.tipoDocumento == 'CA') {
                            if (doc.idUsuarios && doc.idUsuarios.length > 0) {
                                doc.idUsuarios.forEach(id => {
                                    if (!idsPorColecciones[COLECCIONES.USUARIO].includes(id)) {
                                        idsPorColecciones[COLECCIONES.USUARIO].push(id);
                                    }
                                });
                            }
                        } else if (doc.tipoDocumento == 'PP') {
                            // Si es PP, agregamos los ids de registros relacionados
                            if (doc.idRegistrosRelacion && doc.idRegistrosRelacion.length > 0) {
                                doc.idRegistrosRelacion.forEach(id => {
                                    if (!idsPorColecciones[COLECCIONES.PRODUCCION_PRIMARIA].includes(id)) {
                                        idsPorColecciones[COLECCIONES.PRODUCCION_PRIMARIA].push(id);
                                    }
                                });
                            }
                        }
                        // Ademas cada tipo de documento lo agregamos al totalizador
                        totalizadores[coleccion].totalPorTipoDocumento.push({
                            tipoDocumento: doc.tipoDocumento,
                            cantidad: doc.cantidad
                        });
                    });
                }
            }
        }

        // Una vez que tenemos los ids de documentos vigentes, validamos que 
        // esos usuarios existan y tengan una de las localidades permitidas si es que se envia localidades
        if (idsPorColecciones[COLECCIONES.LOCALIDAD].length > 0) {
            totalizadores[COLECCIONES.DOCUMENTOS_VIGENTES].total = 0; // Reiniciamos el total de documentos vigentes
            const { totalPorTipoDocumento } = totalizadores[COLECCIONES.DOCUMENTOS_VIGENTES];

            if (idsPorColecciones[COLECCIONES.USUARIO] && idsPorColecciones[COLECCIONES.USUARIO].length > 0) {
                // Buscamos los documentos tipo CA
                const tipoCAIndice = totalPorTipoDocumento.findIndex(doc => doc.tipoDocumento === 'CA');

                if (tipoCAIndice != -1) {
                    // Buscamos que los usuarios existan y tengan una de las localidades permitidas
                    const consultaUsuarios = {
                        '_id': { $in: idsPorColecciones[COLECCIONES.USUARIO].map(id => new objectID(id)) },
                        'data.direccion.idLocalidad': { $in: idsPorColecciones[COLECCIONES.LOCALIDAD] },
                        'data.usuarioEnATM': 'S',
                        'estado': 'A'
                    };
                    const usuarios = await db.collection(COLECCIONES.USUARIO).find(consultaUsuarios).toArray();
                    // Con estos datos volvemos a calcular los totales
                    totalizadores[COLECCIONES.DOCUMENTOS_VIGENTES].totalPorTipoDocumento[tipoCAIndice].cantidad = usuarios.length;
                    totalizadores[COLECCIONES.DOCUMENTOS_VIGENTES].total += usuarios.length;
                }
            }
            if (idsPorColecciones[COLECCIONES.PRODUCCION_PRIMARIA] && idsPorColecciones[COLECCIONES.PRODUCCION_PRIMARIA].length > 0) {
                const tipoPPIndice = totalPorTipoDocumento.findIndex(doc => doc.tipoDocumento === 'PP');
                // Si existe el tipo de documento PP, buscamos los registros relacionados
                if (tipoPPIndice != -1) {
                    // Buscamos los registros relacionados que tengan una de las localidades permitidas
                    const pipeline = [
                        {
                            $match: {
                                _id: { $in: idsPorColecciones[COLECCIONES.PRODUCCION_PRIMARIA].map(id => new objectID(id)) }, // array de ObjectId
                                estado: "A"
                            }
                        },
                        {
                            $addFields: {
                                idPartidaObj: { $toObjectId: "$data.idPartidaInmobiliaria" }
                            }
                        },

                        {
                            $lookup: {
                                from: "partidaInmobiliaria",
                                localField: "idPartidaObj",
                                foreignField: "_id",
                                as: "partida"
                            }
                        },
                        {
                            $unwind: "$partida"
                        },
                        {
                            $match: {
                                "partida.data.idLocalidad": { $in: idsPorColecciones[COLECCIONES.LOCALIDAD] } // array de ObjectId o string según tu tipo
                            }
                        },
                        {
                            $project: {
                                _id: 1,
                                data: 1,
                                estado: 1,
                                partida: "$partida.data"
                            }
                        }
                    ];


                    const produccionesPrimarias = await db.collection(COLECCIONES.PRODUCCION_PRIMARIA).aggregate(pipeline).toArray();
                    // Con estos datos volvemos a calcular los totales
                    totalizadores[COLECCIONES.DOCUMENTOS_VIGENTES].totalPorTipoDocumento[tipoPPIndice].cantidad = produccionesPrimarias.length;
                    totalizadores[COLECCIONES.DOCUMENTOS_VIGENTES].total += produccionesPrimarias.length;

                }
            }

        }

        return {
            ok: true,
            msg: 'Totalizadores obtenidos correctamente',
            data: totalizadores
        }

    } catch (error) {
        console.log('Error al obtener los totalizadores:', error);
        return {
            ok: false,
            msg: 'Error al obtener los totalizadores',
            data: null
        }
    }

}



const totalizadorController = async (req, res) => {
    try {
        let { fechaDesde, fechaHasta, idsDepartamentos = [] } = req.body;
        const urlMongo = req.body.sesionToken.urlMongo

        // Validamos que ids Departamentos sea un array
        if (!Array.isArray(idsDepartamentos)) {
            return res.status(400).json(await armaReturn(400, 'Ids departamentos debe ser un array.', ''))
        }

        // Si no viene ninguna de las fechas se asigna por defecto desde 7 dias atrás
        if (!fechaDesde && !fechaHasta) {
            const fechaActual = new Date();
            fechaDesde = new Date();
            fechaDesde.setDate(fechaActual.getDate() - 7);
        }

        // Obtenemos los totalizadores
        const resultado = await getTotalizadores({
            fechaDesde,
            fechaHasta,
            idsDepartamentos,
            urlMongo
        });

        if (!resultado.ok) {
            return res.status(400).json(await armaReturn(400, resultado.msg, ''))
        }
        res.status(200)
        return res.json(await armaReturn(200, 'ok', resultado.data))

    } catch (error) {
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)

    }
}


// Funcion para obtener todos los usuarios que tienen un certificado A emitido 
const getUsuariosConCertificadoA = async ({ fechaDesde, fechaHasta, urlMongo }) => {
    try {
        const db = await new mongodb.MongoConexion().initDb(urlMongo);

        const matchPipeline = {
            estado: 'A',
            'data.tipoDocumento': 'CA',
            "data.fechaAlta": { $exists: true, $ne: "" }
        }

        // Si se envian fechas, las agregamos al matchPipeline
        if (fechaDesde) {
            matchPipeline["data.fechaAlta"] = {
                ...matchPipeline["data.fechaAlta"],
                $gte: new Date(fechaDesde)
            };
        }
        if (fechaHasta) {
            // Seteamos la fecha hasta como el final del día
            matchPipeline["data.fechaAlta"] = {
                ...matchPipeline["data.fechaAlta"],
                $lte: new Date(fechaHasta)
            };
        }


        const pipeline = [
            {
                $match: matchPipeline
            },
            {
                $addFields: {
                    idUsuarioObjectId: { $toObjectId: "$data.idUsuario" }
                }
            },
            {
                $lookup: {
                    from: "usuario",
                    localField: "idUsuarioObjectId",
                    foreignField: "_id",
                    as: "usuario"
                }
            },
            {
                $group: {
                    _id: "$_id",
                    denominacion: { $first: { $arrayElemAt: ["$usuario.data.denominacion", 0] } },
                    CUIT: { $first: { $arrayElemAt: ["$usuario.data.cuit", 0] } },
                    fechaEmisionCertificado: { $first: "$data.fechaAlta" },
                }
            },
            {
                $project: {
                    _id: 0,
                    denominacion: 1,
                    CUIT: 1,
                    fechaEmisionCertificado: 1,
                }
            },
            {
                $sort: { fechaEmisionCertificado: -1 }
            }
        ]

        const certificadosA = await db.collection(COLECCIONES.DOCUMENTOS_VIGENTES).aggregate(pipeline).toArray();

        return {
            ok: true,
            data: certificadosA
        }

    } catch (error) {
        console.log('Error al obtener los usuarios con certificado A:', error);
        return {
            ok: false,
            msg: 'Error al obtener los usuarios con certificado A',
            data: null
        }
    }
}


const creaInformeCertAController = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta } = req.body
        const urlMongo = req.body.sesionToken.urlMongo;

        // Lo primero que hacemos es validamos que el usuario sea un usuario de administacion
        if (req.body.sesionToken.coleccion !== COLECCIONES.COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR) {
            return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para acceder al informe.', ''))
        }


        // Si no se manda fechaDesde y tampoco fechaHasta, devolvemos un error
        if (!fechaDesde && !fechaHasta) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }



        const resultado = await getUsuariosConCertificadoA({ urlMongo, fechaDesde, fechaHasta });
        if (!resultado.ok) {
            return res.status(400).json(await armaReturn(400, resultado.msg, ''));
        }

        await generaCSVInformeCertificadosA({ res, datosCSV: resultado.data })

    } catch (error) {
        console.log('Error en creaInformeCertAController:', error);
        res.status(500);
        return res.json(await armaReturn(500, 'error interno en el servidor', ''));
    }
}




const preparaPipelineCSVTotalizador = ({ coleccion, fechaDesde, fechaHasta, idsLocalidad }) => {
    try {
        // Match base para todas las colecciones
        const match = {
            estado: 'A'
        }

        // Si viene fechas las cargamos al match
        if (fechaDesde) {
            match['data.fechaAlta'] = {
                $gte: new Date(fechaDesde)
            }
        }
        if (fechaHasta) {
            match['data.fechaAlta'] = {
                ...match['data.fechaAlta'] ?? {},
                $lte: new Date(fechaHasta)
            };

        }
        let pipeline = []
        const coleccionesPermitidas = [COLECCIONES.USUARIO, COLECCIONES.PARTIDA_INMOBILIARIA]
        // Analizamos si vienen localidades y si es una de las colecciones a las cuales les vamos a agregar el filtro 
        if (idsLocalidad && idsLocalidad.length > 0 && coleccionesPermitidas.includes(coleccion)) {
            // Se obtiene el key del campo en donde van las actividades
            const keyLocalidad = coleccion === COLECCIONES.USUARIO ? 'data.direccion.idLocalidad' : 'data.idLocalidad';
            match[keyLocalidad] = {
                $in: idsLocalidad
            };
        }

        switch (coleccion) {
            case 'usuario':
                match['data.usuarioEnATM'] = 'S'
                pipeline = [
                    // 1) Filtra base
                    { $match: match },

                    // 2) _id -> string para joins por string
                    {
                        $addFields: {
                            idAsString: { $toString: "$_id" }
                        }
                    },

                    // 3) Vinculación actividadVinculadaATM (join por string)
                    {
                        $lookup: {
                            from: "actividadVinculadaATM",
                            let: { usuarioId: "$idAsString" },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $eq: ["$data.idUsuario", "$$usuarioId"] },
                                                { $eq: ["$estado", "A"] },
                                                { $eq: ["$data.transferido", "S"] }
                                            ]
                                        }
                                    }
                                }
                            ],
                            as: "actividadVinculadaATM"
                        }
                    },

                    // 4) Trae actividadATM con IDs limpios (puede haber vacíos)
                    {
                        $lookup: {
                            from: "actividadATM",
                            let: {
                                vinculadaIds: {
                                    $setDifference: [
                                        {
                                            $map: {
                                                input: "$actividadVinculadaATM",
                                                as: "v",
                                                in: {
                                                    $convert: {
                                                        input: "$$v.data.idActividadAtm", // string
                                                        to: "objectId",
                                                        onError: null,
                                                        onNull: null
                                                    }
                                                }
                                            }
                                        },
                                        [null]
                                    ]
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: { $in: ["$_id", "$$vinculadaIds"] }
                                    }
                                },
                                {
                                    $project: {
                                        _id: 0,
                                        descripcionActividadAtm: "$data.descripcionActividadAtm",
                                        codigoAtm: "$data.codigoAtm"
                                    }
                                }
                            ],
                            as: "actividadATM"
                        }
                    },

                    // 5) nuevoContribuyenteATM (join por string)
                    {
                        $lookup: {
                            from: "nuevoContribuyenteATM",
                            localField: "idAsString",
                            foreignField: "data.idUsuario",
                            as: "nuevoContribuyenteATM"
                        }
                    },

                    // 6) departamento (convierte sólo si es válido)
                    {
                        $lookup: {
                            from: "departamento",
                            let: {
                                deptId: {
                                    $convert: {
                                        input: "$data.direccion.idDepartamento",
                                        to: "objectId",
                                        onError: null,
                                        onNull: null
                                    }
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $ne: ["$$deptId", null] },
                                                { $eq: ["$_id", "$$deptId"] }
                                            ]
                                        }
                                    }
                                },
                                { $project: { _id: 0, descripcionDepartamento: "$data.descripcionDepartamento" } }
                            ],
                            as: "departamento"
                        }
                    },

                    // 7) localidad
                    {
                        $lookup: {
                            from: "localidad",
                            let: {
                                locId: {
                                    $convert: {
                                        input: "$data.direccion.idLocalidad",
                                        to: "objectId",
                                        onError: null,
                                        onNull: null
                                    }
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $ne: ["$$locId", null] },
                                                { $eq: ["$_id", "$$locId"] }
                                            ]
                                        }
                                    }
                                },
                                { $project: { _id: 0, descripcionLocalidad: "$data.descripcionLocalidad" } }
                            ],
                            as: "localidad"
                        }
                    },

                    // 8) provincia
                    {
                        $lookup: {
                            from: "provincia",
                            let: {
                                provId: {
                                    $convert: {
                                        input: "$data.direccion.idProvincia",
                                        to: "objectId",
                                        onError: null,
                                        onNull: null
                                    }
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $ne: ["$$provId", null] },
                                                { $eq: ["$_id", "$$provId"] }
                                            ]
                                        }
                                    }
                                },
                                { $project: { _id: 0, descripcionProvincia: "$data.descripcionProvincia" } }
                            ],
                            as: "provincia"
                        }
                    },

                    // 9) Proyección final
                    {
                        $project: {
                            denominacion: "$data.denominacion",
                            cuit: "$data.cuit",

                            // Array de actividades ATM
                            actividades: "$actividadATM",

                            // Ubicación (primer elemento si existe)
                            descripcionDepartamento: { $arrayElemAt: ["$departamento.descripcionDepartamento", 0] },
                            descripcionLocalidad: { $arrayElemAt: ["$localidad.descripcionLocalidad", 0] },
                            descripcionProvincia: { $arrayElemAt: ["$provincia.descripcionProvincia", 0] },

                            // Indicador de relación con nuevoContribuyenteATM
                            esNuevoContribuyente: { $gt: [{ $size: "$nuevoContribuyenteATM" }, 0] },

                            // Fecha de creación: Si es nuevoContribuyente, toma fecha de creación; si no, usa fechaAlta
                            fechaCreacion: {
                                $cond: {
                                    if: { $gt: [{ $size: "$nuevoContribuyenteATM" }, 0] },
                                    then: { $arrayElemAt: ["$nuevoContribuyenteATM.data.fechaCreacionContribuyente", 0] },
                                    else: "$data.fechaAlta"
                                }
                            }
                        }
                    }
                ]
                break;
            case 'partidaInmobiliaria':
                // Aquí iría el pipeline específico para partidas inmobiliarias
                pipeline = [
                    { $match: match },

                    // ── usuario (idUsuario puede venir "" o null)
                    {
                        $lookup: {
                            from: "usuario",
                            let: {
                                usuarioId: {
                                    $convert: {
                                        input: "$data.idUsuario",
                                        to: "objectId",
                                        onError: null,
                                        onNull: null
                                    }
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $ne: ["$$usuarioId", null] },
                                                { $eq: ["$_id", "$$usuarioId"] }
                                            ]
                                        }
                                    }
                                },
                                {
                                    $project: {
                                        _id: 0,
                                        cuit: "$data.cuit",
                                        denominacion: "$data.denominacion"
                                    }
                                }
                            ],
                            as: "usuario"
                        }
                    },

                    // ── localidad -> departamento -> provincia (todos con convert seguro)
                    {
                        $lookup: {
                            from: "localidad",
                            let: {
                                localidadId: {
                                    $convert: {
                                        input: "$data.idLocalidad",
                                        to: "objectId",
                                        onError: null,
                                        onNull: null
                                    }
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $ne: ["$$localidadId", null] },
                                                { $eq: ["$_id", "$$localidadId"] }
                                            ]
                                        }
                                    }
                                },
                                // dentro de localidad -> departamento
                                {
                                    $lookup: {
                                        from: "departamento",
                                        let: {
                                            departamentoId: {
                                                $convert: {
                                                    input: "$data.idDepartamento",
                                                    to: "objectId",
                                                    onError: null,
                                                    onNull: null
                                                }
                                            }
                                        },
                                        pipeline: [
                                            {
                                                $match: {
                                                    $expr: {
                                                        $and: [
                                                            { $ne: ["$$departamentoId", null] },
                                                            { $eq: ["$_id", "$$departamentoId"] }
                                                        ]
                                                    }
                                                }
                                            },
                                            // dentro de departamento -> provincia
                                            {
                                                $lookup: {
                                                    from: "provincia",
                                                    let: {
                                                        provinciaId: {
                                                            $convert: {
                                                                input: "$data.idProvincia",
                                                                to: "objectId",
                                                                onError: null,
                                                                onNull: null
                                                            }
                                                        }
                                                    },
                                                    pipeline: [
                                                        {
                                                            $match: {
                                                                $expr: {
                                                                    $and: [
                                                                        { $ne: ["$$provinciaId", null] },
                                                                        { $eq: ["$_id", "$$provinciaId"] }
                                                                    ]
                                                                }
                                                            }
                                                        },
                                                        {
                                                            $project: {
                                                                _id: 0,
                                                                descripcionProvincia: "$data.descripcionProvincia"
                                                            }
                                                        }
                                                    ],
                                                    as: "provincia"
                                                }
                                            },
                                            {
                                                $project: {
                                                    _id: 0,
                                                    descripcionDepartamento: "$data.descripcionDepartamento",
                                                    descripcionProvincia: {
                                                        $arrayElemAt: ["$provincia.descripcionProvincia", 0]
                                                    }
                                                }
                                            }
                                        ],
                                        as: "departamento"
                                    }
                                },
                                {
                                    $project: {
                                        _id: 0,
                                        descripcionLocalidad: "$data.descripcionLocalidad",
                                        descripcionDepartamento: {
                                            $arrayElemAt: ["$departamento.descripcionDepartamento", 0]
                                        },
                                        descripcionProvincia: {
                                            $arrayElemAt: ["$departamento.descripcionProvincia", 0]
                                        }
                                    }
                                }
                            ],
                            as: "ubicacion"
                        }
                    },

                    // ── PROYECCIÓN FINAL (normalizo a null si faltan)
                    {
                        $project: {
                            cuit: { $ifNull: [{ $arrayElemAt: ["$usuario.cuit", 0] }, null] },
                            denominacion: { $ifNull: [{ $arrayElemAt: ["$usuario.denominacion", 0] }, null] },

                            totalHectareas: "$data.totalHectareas",
                            tenenciaTierra: "$data.tenenciaTierra",

                            descripcionLocalidad: {
                                $ifNull: [{ $arrayElemAt: ["$ubicacion.descripcionLocalidad", 0] }, null]
                            },
                            descripcionDepartamento: {
                                $ifNull: [{ $arrayElemAt: ["$ubicacion.descripcionDepartamento", 0] }, null]
                            },
                            descripcionProvincia: {
                                $ifNull: [{ $arrayElemAt: ["$ubicacion.descripcionProvincia", 0] }, null]
                            }
                        }
                    }
                ]
                break;
            case 'documentosVigentes':
                // Aquí iría el pipeline específico para documentos vigentes
                pipeline = [
                    { $match: match },

                    {
                        $lookup: {
                            from: "usuario",
                            let: {
                                usuarioId: {
                                    $convert: {
                                        input: "$data.idUsuario",
                                        to: "objectId",
                                        onError: null,
                                        onNull: null
                                    }
                                }
                            },
                            pipeline: [
                                {
                                    $match: {
                                        $expr: {
                                            $and: [
                                                { $ne: ["$$usuarioId", null] },
                                                { $eq: ["$_id", "$$usuarioId"] }
                                            ]
                                        }
                                    }
                                },
                                {
                                    $project: {
                                        _id: 0,
                                        idLocalidad: "$data.direccion.idLocalidad",
                                        denominacion: "$data.denominacion",
                                        cuit: "$data.cuit",
                                        usuarioEnATM: "$data.usuarioEnATM",
                                        // OJO: confirma si 'estado' está en raíz o dentro de data:
                                        // si es dentro de data usa "$data.estado"
                                        estado: "$estado"
                                    }
                                }
                            ],
                            as: "usuario"
                        }
                    },

                    // Desempaqueta sin romper si no hay match
                    { $unwind: { path: "$usuario", preserveNullAndEmptyArrays: true } },

                    {
                        $project: {
                            _id: 0,
                            denominacion: "$usuario.denominacion",
                            cuit: "$usuario.cuit",
                            idLocalidadUser: "$usuario.idLocalidad",
                            usuarioEnATM: "$usuario.usuarioEnATM",
                            estadoUsuario: "$usuario.estado",
                            fechaEmisionCertificado: "$data.fechaAlta",
                            tipoDocumento: "$data.tipoDocumento",
                            idRegistroRelacion: "$data.idRegistroRelacion"
                        }
                    },

                    { $sort: { fechaEmisionCertificado: -1 } }
                ];
                break;
            default:
        }


        return {
            ok: true,
            data: pipeline
        }

    } catch (error) {
        console.log('Error al generar pipeline:', error);
        return {
            ok: false,
            msg: 'Error al generar pipeline',
        }

    }
}



const getDataTotalizadoresCSV = async ({ fechaDesde, fechaHasta, idsDepartamentos, coleccionesATotalizar, urlMongo }) => {
    try {
        const db = await new mongodb.MongoConexion().initDb(urlMongo);
        const resultadosPorColecciones = {
            [COLECCIONES.LOCALIDAD]: [],
        };

        if (coleccionesATotalizar.length == 0) {
            return {
                ok: false,
                msg: 'No hay colecciones para totalizar',
                data: null
            }
        }

        // Buscamos los id de la colección localidad
        if (idsDepartamentos && idsDepartamentos.length > 0) {
            const consulta = {
                'data.idDepartamento': {
                    $in: idsDepartamentos
                }
            }
            const resultado = await db.collection(COLECCIONES.LOCALIDAD).find(consulta).toArray();
            if (resultado && resultado.length > 0) {
                // Guardamos los ids de las localidades en el objeto resultadosPorColecciones
                resultado.forEach(localidad => {
                    resultadosPorColecciones[COLECCIONES.LOCALIDAD].push(localidad._id.toString());
                });
            }
        }

        // Iteramos las colecciones a totalizar
        for (let i = 0; i < coleccionesATotalizar.length; i++) {
            const coleccion = coleccionesATotalizar[i];
            const pipeline = preparaPipelineCSVTotalizador({
                coleccion,
                fechaDesde,
                fechaHasta,
                idsLocalidad: resultadosPorColecciones[COLECCIONES.LOCALIDAD]
            })

            if (!pipeline.ok) {
                return {
                    ok: false,
                    msg: pipeline.msj,
                    data: null
                }
            }

            let resultado = await db.collection(coleccion).aggregate(pipeline.data).toArray();
            if (resultado && resultado.length > 0) {
                // Si la coleccion es documentos vigentes y tenemos localidad debemos validar la localidad de los mismos
                if (coleccion == COLECCIONES.DOCUMENTOS_VIGENTES && resultadosPorColecciones[COLECCIONES.LOCALIDAD].length > 0) {
                    // Obtenemos todos los idRegistroRelacion de los tipos idDePP
                    const registrosPP = resultado.filter(doc => doc.tipoDocumento === 'PP')
                    const idsRegistrosPP = registrosPP.map(doc => new objectID(doc.idRegistroRelacion));
                    // Buscamos todos esos registros y solo traemos lo que tengan una de las localidades
                    const pipelineProduccionPrimaria = [
                        {
                            $match: {
                                _id: { $in: idsRegistrosPP },
                                'estado': 'A',
                            }
                        },
                        {
                            $addFields: {
                                idPartidaObj: { $toObjectId: "$data.idPartidaInmobiliaria" }
                            }
                        },
                        {
                            $lookup: {
                                from: "partidaInmobiliaria",
                                localField: "idPartidaObj",
                                foreignField: "_id",
                                as: "partida"
                            }
                        },
                        {
                            $unwind: "$partida"
                        },
                        {
                            $match: {
                                "partida.data.idLocalidad": { $in: resultadosPorColecciones[COLECCIONES.LOCALIDAD] } // array de ObjectId o string según tu tipo
                            }
                        },
                        {
                            $project: {
                                _id: 1,
                            }
                        }
                    ]

                    const partidasFiltradas = await db.collection(COLECCIONES.PRODUCCION_PRIMARIA).aggregate(pipelineProduccionPrimaria).toArray();
                    const idsPartidasFiltradas = partidasFiltradas.map(pp => pp._id.toString());
                    // Filtramos el resultado original para quedarnos solo con los que tengan id
                    const resultRegistrosPP = registrosPP.filter(doc => idsPartidasFiltradas.includes(doc.idRegistroRelacion));
                    // Ademas obtenemos los certificados A que tengan una localidad correspondiente
                    const resultRegistrosCA = resultado.filter(doc => doc.tipoDocumento === 'CA' &&
                        resultadosPorColecciones[COLECCIONES.LOCALIDAD].includes(doc.idLocalidadUser) &&
                        doc.estadoUsuario === 'A' &&
                        doc.usuarioEnATM === 'S'
                    );

                    resultado = [...resultRegistrosPP, ...resultRegistrosCA].sort((a, b) => new Date(b.fechaEmisionCertificado) - new Date(a.fechaEmisionCertificado));
                }

                resultadosPorColecciones[coleccion] = resultado;

            }

        }


        return {
            ok: true,
            data: resultadosPorColecciones
        }


    } catch (error) {
        console.log('Error al obtener los totalizadores:', error);
        return {
            ok: false,
            msg: 'Error al obtener los totalizadores',
            data: null
        }
    }
}






const creaInformeTotalizadoresController = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta, idDepartamentos = [], coleccion } = req.body
        const urlMongo = req.body.sesionToken.urlMongo;

        console.log("req.body.sesionToken.coleccion: ", req.body.sesionToken.coleccion);


        // Lo primero que hacemos es validamos que el usuario sea un usuario de administacion
        if (req.body.sesionToken.coleccion !== COLECCIONES.COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR) {
            return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para acceder al informe.', ''))
        }

        // Si no se manda fechaDesde y tampoco fechaHasta, devolvemos un error
        if (!fechaDesde && !fechaHasta) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }

        if (!coleccion || !COLECCIONES_PARA_TOTALIZAR.includes(coleccion)) {
            return res.status(400).json(await armaReturn(400, 'Colección no válida para totalizar.', ''));
        }

        if (idDepartamentos && !Array.isArray(idDepartamentos)) {
            return res.status(400).json(await armaReturn(400, 'IdDepartamentos debe ser una lista.', ''));
        }



        // Obtenemos la data de los totalizadores
        const resultado = await getDataTotalizadoresCSV({
            coleccionesATotalizar: [coleccion],
            fechaDesde,
            fechaHasta,
            idsDepartamentos: idDepartamentos,
            urlMongo
        });

        if (!resultado.ok) {
            return res.status(400).json(await armaReturn(400, resultado.msg, ''));
        }

        await generaCSVInformesTotalizadores({
            res,
            coleccion,
            datosCSV: resultado.data[coleccion],
        })

    } catch (error) {
        console.log('Error en creaInformeCertAController:', error);
        res.status(500);
        return res.json(await armaReturn(500, 'error interno en el servidor', ''));
    }
}



const getDataRegistroPesajesCSV = async ({ fechaDesde, fechaHasta, urlMongo }) => {
    try {
        const db = await new mongodb.MongoConexion().initDb(urlMongo);

        // buscamos por estado Finalizado
        const consulta = {
            'estado': 'F'
        }
        // Ademas si vienen fechas las cargamos al match
        if (fechaDesde) {
            consulta['data.fechaHoraPesaje'] = {
                $gte: new Date(fechaDesde)
            }
        }
        if (fechaHasta) {
            consulta['data.fechaHoraPesaje'] = {
                ...consulta['data.fechaHoraPesaje'] ?? {},
                $lte: new Date(fechaHasta)
            };
        }

        let resultado = await db.collection(COLECCIONES.COLECCION_REGISTRO_PESAJE).find(consulta).toArray();

        return {
            ok: true,
            data: resultado
        }


    } catch (error) {
        console.log('Error en getDataRegistroPesajesCSV:', error);
        return {
            ok: false,
            msg: 'Error al obtener los registros de pesaje',
            data: null
        }
    }
}

const creaInformeRegistroPesajesController = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta } = req.body
        const urlMongo = req.body.sesionToken.urlMongo;


        // Lo primero que hacemos es validamos que el usuario sea un usuario permitido para crear el informe 
        if (req.body.sesionToken.coleccion !== COLECCIONES.USUARIO) {
            return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para acceder al informe.', ''))
        }

        // Si no se manda fechaDesde y tampoco fechaHasta, devolvemos un error
        if (!fechaDesde && !fechaHasta) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }

        // Obtenemos la data de los totalizadores
        const resultado = await getDataRegistroPesajesCSV({
            fechaDesde,
            fechaHasta,
            urlMongo
        });

        if (!resultado.ok) {
            return res.status(400).json(await armaReturn(400, resultado.msg, ''));
        }

        await generaCSVInformeRegistrosPesaje({
            datosCSV: resultado.data,
            res
        })

    } catch (error) {
        console.log('Error en creaInformeCertAController:', error);
        res.status(500);
        return res.json(await armaReturn(500, 'error interno en el servidor', ''));
    }
}


const getDataLiquidacionesCSV = async ({ fechaDesde, fechaHasta, idsVendedor, idUsuario, urlMongo }) => {
    try {
        const db = await new mongodb.MongoConexion().initDb(urlMongo);

        const consulta = {
            'data.idComprador': idUsuario,
            estado: 'A'
        };

        if (Array.isArray(idsVendedor) && idsVendedor.length > 0) {
            consulta['data.idVendedor'] = { $in: idsVendedor };
        }

        if (fechaDesde || fechaHasta) {
            consulta['data.fecha'] = {};
            if (fechaDesde) consulta['data.fecha'].$gte = new Date(fechaDesde);
            if (fechaHasta) consulta['data.fecha'].$lte = new Date(fechaHasta);
        }

        const pipeline = [
            { $match: consulta },

            // Casteo seguro a ObjectId
            {
                $addFields: {
                    idVendedorObj: {
                        $convert: { input: "$data.idVendedor", to: "objectId", onError: null, onNull: null }
                    }
                }
            },

            // Lookups (devuelven arrays)
            {
                $lookup: {
                    from: "usuario",
                    localField: "idVendedorObj",
                    foreignField: "_id",
                    as: "vendedor"
                }
            },

            // Nos quedamos con el primer (y único) elemento de cada array
            {
                $set: {
                    vendedor: { $first: "$vendedor" },
                }
            },

            // Proyección final con denominaciones
            {
                $project: {
                    _id: 1,
                    "Fecha": "$data.fecha",
                    "Vendedor":"$vendedor.data.denominacion",
                    "Producto":"$data.producto",
                    "Factura":"$data.factura.facturaGenerada",
                    "Liquidación":"$data.liquidacionEnCtaCte",
                    "Cantidad":"$data.cantidad",
                    "Importe":"$data.importeTotal",
                }
            }
        ];


        const resultado = await db.collection(COLECCIONES.LIQUIDACION).aggregate(pipeline).toArray();

        return {
            ok: true,
            data: resultado
        }


    } catch (error) {
        console.log('Error en getDataRegistroPesajesCSV:', error);
        return {
            ok: false,
            msg: 'Error al obtener los registros de pesaje',
            data: null
        }
    }
}



const creaInformeLiquidacionesController = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta, idsVendedor = [] } = req.body

        // Si no se manda fechaDesde y tampoco fechaHasta, devolvemos un error
        if ((!fechaDesde && !fechaHasta) || !Array.isArray(idsVendedor)) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }
        console.log('entro aca');
        


        const idUsuario = req.body.sesionToken._id

        const resultado = await getDataLiquidacionesCSV({
            fechaDesde,
            fechaHasta,
            idsVendedor,
            idUsuario,
            urlMongo: req.body.sesionToken.urlMongo
        })
        console.log(resultado.data);
        

        if (!resultado.ok) {
            return res.status(400).json(await armaReturn(400, resultado.msg, ''));
        }

        await generaCSVInformeLiquidacion({
            datosCSV: resultado.data,
            res
        })

    } catch (error) {
        console.log('Error en creaInformeCertAController:', error);
        res.status(500);
        return res.json(await armaReturn(500, 'error interno en el servidor', ''));
    }
}




module.exports = {
    totalizadorController,
    creaInformeCertAController,
    creaInformeTotalizadoresController,
    creaInformeRegistroPesajesController,
    creaInformeLiquidacionesController
}