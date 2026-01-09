// Controllers encargados de agrupar transacciones de forma macro y micro y enviarlas al cliente
const { armaReturn } = require("../helpers/funciones");
const mongodb = require('../dataBase/conexionMongo');
const COLECCION_TRANSACCION = 'transaccion'

const ProcesosIndustriales = {
    'CO': 'cosecha',
    'PE': 'pesaje',
    'SE': 'sapecadoSecadoCanchado',
    'EI': 'estacionamientoInicio',
    'ES': 'estacionamientoFin',
    'MO': 'molienda',
    'EN': 'envasado',
    'NI': 'ninguno'
}


const META_FECHA = {
    diario: { idKey: 'diario', mapKey: 'totalTransaccionesPorDia', fmt: '%Y-%m-%d', trunc: 'day' },
    semanal: { idKey: 'semanal', mapKey: 'totalTransaccionesPorSemana', fmt: '%Y-%m-%d', trunc: 'week' },
    mensual: { idKey: 'mensual', mapKey: 'totalTransaccionesPorMes', fmt: '%Y-%m', trunc: 'month' },
    trimestral: { idKey: 'trimestral', mapKey: 'totalTransaccionesPorTrimestre', fmt: '%Y‑Q%q', trunc: 'quarter' },
    anual: { idKey: 'anual', mapKey: 'totalTransaccionesPorAnio', fmt: '%Y', trunc: 'year' },
};
const metaFecha = (unit = 'mensual') => META_FECHA[unit] ?? META_FECHA.month;

function labelExpr(unit, dateExpr) {
    return unit === 'trimestral'
        ? {
            $concat: [
                { $toString: { $year: dateExpr } },
                '-Q',
                { $toString: { $ceil: { $divide: [{ $month: dateExpr }, 3] } } },
            ],
        }
        : { $dateToString: { format: META_FECHA[unit].fmt, date: dateExpr } };
}

const datosToGet = {
    partidaInmobiliaria: {
        descripcion: '$info.data.descripcion',
        seccion: '$info.data.seccion',
        lote: '$info.data.lote',
    },
    deposito: {
        descripcion: '$info.data.descripcion',
    },

}


const getMatchBase = ({ idAdministrador }) => {
    return {
        "$or": [
            { 'data.idAdministrador': idAdministrador },
            { 'data.idPropietario': idAdministrador },
            { 'data.idPrestadorServicio': idAdministrador },
        ],
        "estado": "A"
    }
}




// Grupos de filtros para la vista macro
const GRUPOS = {
    'producto': {
        preparaPipeline: ({ idAdministrador, skip = 0, limit = 50 }) => {
            const pipeline = [
                {
                    $match: getMatchBase({ idAdministrador })
                },
                /* Ordena por fecha */
                {
                    $sort: {
                        'data.fechaHora': -1, // ordena de más reciente a más antiguo
                    },
                },
                {
                    // Paso intermedio: agrupar por producto y proceso
                    $group: {
                        _id: {
                            idProducto: '$data.producto',
                            proceso: '$data.estadoProcesamiento'
                        },
                        transaccionesPorProceso: { $sum: 1 },
                        fechaMasReciente: { $max: '$data.fechaHora' }
                    }
                },
                {
                    // Agrupamos solo por producto y juntamos los procesos
                    $group: {
                        _id: '$_id.idProducto',
                        totalTransacciones: { $sum: '$transaccionesPorProceso' },
                        fechaMasReciente: { $max: '$fechaMasReciente' },
                        procesos: {
                            $push: {
                                k: '$_id.proceso',
                                v: '$transaccionesPorProceso'
                            }
                        }
                    }
                },
                {
                    // Convertimos el array de procesos en un mapa tipo { proceso1: 3, proceso2: 10 }
                    $addFields: {
                        totalTransaccionesPorProceso: { $arrayToObject: "$procesos" }
                    }
                },
                {
                    $sort: {
                        fechaMasReciente: -1
                    }
                },
                {
                    $project: {
                        _id: 0,
                        idProducto: '$_id',
                        totalTransacciones: 1,
                        totalTransaccionesPorProceso: 1,
                    }
                },
                {
                    $facet: {
                        datos: [
                            { $skip: skip },
                            { $limit: limit }
                        ],
                        total: [
                            { $count: 'totalRegistros' }
                        ]
                    }
                }
            ]
            return {
                ok: true,
                pipeline,
                msj: 'ok'
            }
        }
    },
    depositoOLoteOrigen: {
        preparaPipeline: ({ producto, proceso, idAdministrador, unit = 'mensual', skip = 0, limit = 50, fechaDesde, fechaHasta }) => {
            if (!proceso)
                return { ok: false, msj: 'El proceso es obligatorio' };

            const meta = metaFecha(unit);
            const exprDeposito =
                proceso === 'CO'
                    ? '$data.cosecha.idLoteOrigen'
                    : `$data.${ProcesosIndustriales[proceso]}.idDeposito`;

            const coleccionAConcatenar =
                proceso === 'CO'
                    ? 'partidaInmobiliaria' // descripcion, seccion, lote
                    : `deposito`; // descripcion

            const datosConcatenacion = datosToGet[coleccionAConcatenar];
            const projectDatosToGet = Object.keys(datosConcatenacion).reduce((acc, key) => {
                acc[key] = 1;
                return acc;
            }, {});


            let match = getMatchBase({ idAdministrador });
            match['data.estadoProcesamiento'] = proceso;

            // Carga los filtros
            if (producto) match['data.producto'] = producto;

            if (fechaDesde) match['data.fechaHora'] = match['data.fechaHora'] ? { ...match['data.fechaHora'], $gte: new Date(fechaDesde) } : { $gte: new Date(fechaDesde) };
            if (fechaHasta) match['data.fechaHora'] = match['data.fechaHora'] ? { ...match['data.fechaHora'], $lte: new Date(fechaHasta) } : { $lte: new Date(fechaHasta) };




            const pipeline = [
                {
                    $match: match,
                },
                /* Ordena por fecha */
                {
                    $sort: {
                        'data.fechaHora': -1, // ordena de más reciente a más antiguo
                    },
                },
                {
                    $group: {
                        _id: {
                            idDeposito: exprDeposito,
                            bin: { $dateTrunc: { date: '$data.fechaHora', unit: meta.trunc } },
                        },
                        transaccionesBin: { $sum: 1 },
                        totalCantidadParcial: { $sum: '$data.cantidad' },
                        fechaMasReciente: { $max: '$data.fechaHora' }
                    },
                },
                {
                    $group: {
                        _id: '$_id.idDeposito',
                        totalCantidad: { $sum: '$totalCantidadParcial' },
                        totalTransacciones: { $sum: '$transaccionesBin' },
                        fechaMasReciente: { $max: '$fechaMasReciente' },
                        bins: {
                            $push: {
                                k: labelExpr(unit, '$_id.bin'),
                                v: '$transaccionesBin',
                            },
                        },
                    },
                },
                { $addFields: { [meta.mapKey]: { $arrayToObject: '$bins' } } },
                {
                    $addFields: {
                        _idObj: {
                            $cond: [
                                { $eq: [{ $type: '$_id' }, 'objectId'] },
                                '$_id',                        // ya es ObjectId
                                { $toObjectId: '$_id' }        // cámbialo de String → ObjectId
                            ]
                        }
                    }
                },

                /* 5 ─ LOOKUP descripción del depósito */
                {
                    $lookup: {
                        from: coleccionAConcatenar,           // ← nombre de la colección de depósitos
                        localField: '_idObj',
                        foreignField: '_id',
                        as: 'info',
                    },
                },
                { $unwind: { path: '$info', preserveNullAndEmptyArrays: true } },

                { $addFields: datosConcatenacion },
                { $sort: { fechaMasReciente: -1 } },

                {
                    $project: {
                        _id: 0,
                        idDepositoOLoteOrigen: '$_id',
                        totalCantidad: 1,
                        totalTransacciones: 1,
                        [meta.mapKey]: 1,
                        ...projectDatosToGet,
                    },
                },
                {
                    $facet: {
                        datos: [
                            { $skip: skip },
                            { $limit: limit }
                        ],
                        total: [
                            { $count: 'totalRegistros' }
                        ]
                    }
                }
            ];
            return { ok: true, pipeline, msj: 'ok' };
        },
    },

    /* ───────────────────────────────────── fecha dinámico ───────────────────────── */
    fecha: {
        preparaPipeline: ({
            producto,
            proceso,
            idDepositoOLoteOrigen,
            idAdministrador,
            unit = 'anual',
            skip = 0,
            limit = 50,
            fechaDesde,
            fechaHasta
        }) => {
            const keyFiltro =
                proceso === 'CO'
                    ? 'data.cosecha.idLoteOrigen'
                    : `data.${ProcesosIndustriales[proceso]}.idDeposito`;

            if (!producto || !proceso || !idDepositoOLoteOrigen)
                return { ok: false, msj: 'Producto, proceso y idDepositoOLoteOrigen son obligatorios' };

            const meta = metaFecha(unit);

            let match = getMatchBase({ idAdministrador });
            match['data.producto'] = producto;
            match['data.estadoProcesamiento'] = proceso;
            match[keyFiltro] = idDepositoOLoteOrigen;
            if (fechaDesde) match['data.fechaHora'] = match['data.fechaHora'] ? { ...match['data.fechaHora'], $gte: new Date(fechaDesde) } : { $gte: new Date(fechaDesde) };
            if (fechaHasta) match['data.fechaHora'] = match['data.fechaHora'] ? { ...match['data.fechaHora'], $lte: new Date(fechaHasta) } : { $lte: new Date(fechaHasta) };

            const pipeline = [
                {
                    $match: match,
                },
                /* Ordena por fecha */
                {
                    $sort: {
                        'data.fechaHora': -1, // ordena de más reciente a más antiguo
                    },
                },
                {
                    $group: {
                        _id: {
                            bin: { $dateTrunc: { date: '$data.fechaHora', unit: meta.trunc } },
                        },
                        totalTransacciones: { $sum: 1 },
                        totalCantidad: { $sum: '$data.cantidad' },
                        fechaMasReciente: { $max: '$data.fechaHora' }
                    },
                },
                /* Construye un mapa { etiquetaBin : totalTransacciones } */
                {
                    $addFields: {
                        [meta.mapKey]: {
                            $arrayToObject: [
                                [
                                    {
                                        k: labelExpr(unit, '$_id.bin'),
                                        v: '$totalTransacciones',
                                    },
                                ],
                            ],
                        },
                    },
                },
                {
                    $sort: {
                        fechaMasReciente: -1
                    }
                },
                {
                    $project: {
                        _id: 0,
                        [meta.idKey]: labelExpr(unit, '$_id.bin'),
                        totalCantidad: 1,
                        totalTransacciones: 1,
                        [meta.mapKey]: 1,
                    },
                },
                {
                    $facet: {
                        datos: [
                            { $skip: skip },
                            { $limit: limit }
                        ],
                        total: [
                            { $count: 'totalRegistros' }
                        ]
                    }
                }
            ];
            return { ok: true, pipeline, msj: 'ok' };
        },
    },
}




const obtieneTransaccionesAgrupada = async ({ idAdministrador, urlMongo, match, grupo, unit }) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        // Analiza si existe el grupo
        if (!GRUPOS[grupo]) {
            return {
                ok: false,
                msj: 'Grupo no encontrado'
            }
        }

        // Crea el pipeline del mismo
        const rtaPreparaPipeline = GRUPOS[grupo].preparaPipeline({ ...match, idAdministrador, unit })
        if (!rtaPreparaPipeline.ok) {
            return {
                ok: false,
                msj: rtaPreparaPipeline.msj
            }
        }



        // Se hace la consulta a la base de datos en la coleccion de transacciones
        const resultado = db.collection(`${COLECCION_TRANSACCION}`).aggregate(rtaPreparaPipeline.pipeline);
        const resultadoArray = await resultado.toArray()
        if (resultadoArray && resultadoArray[0] && resultadoArray[0].total) {
            resultadoArray[0].total = resultadoArray[0]?.total?.[0]?.totalRegistros ?? 0;
        }
        return {
            ok: true,
            msj: 'ok',
            data: resultadoArray
        }
    } catch (error) {
        console.log(error);

        return {
            ok: false,
            msj: 'error al obtener las transacciones agrupadas'
        }
    }
}




const macroViewController = async (req, res) => {
    try {
        const idUsuarioLogueado = req.body.sesionToken._id
        const urlMongo = req.body.sesionToken.urlMongo

        const { match, grupo, unidad } = req.body
        if (!match || !grupo || (unidad && META_FECHA[unidad] === undefined)) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'match y grupo son obligatorios', '')
            return res.json(rtaReturn)
        }

        const transaccionesAgrupadas = await obtieneTransaccionesAgrupada({ idAdministrador: idUsuarioLogueado, urlMongo, match, grupo, unit: unidad })

        if (!transaccionesAgrupadas.ok) {
            res.status(400);
            const rtaReturn = await armaReturn(400, transaccionesAgrupadas.msj, '')
            return res.json(rtaReturn)
        }

        res.status(200);
        const rtaReturn = await armaReturn(200, 'ok', transaccionesAgrupadas.data)
        return res.json(rtaReturn)

    } catch (error) {
        res.status(500);
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}




const obtieneEstadisticas = async (urlMongo) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        // Obtiene las fechas
        const fecha10DiasAtras = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000)
        const fecha1Anio = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)


        // Crea la consulta para obtener las estadisticas
        const pipeline = [
            {
                $facet: {
                    // Totales de cantidad últimos 10 días de HV
                    cantidadUltimos10DiasHV: [
                        {
                            $match: {
                                'data.fechaHora': { $gte: fecha10DiasAtras },
                                'data.producto': 'HV',
                                'data.estadoProcesamiento': 'PE'
                            }
                        },
                        {
                            $group: {
                                _id: '$data.producto',
                                totalCantidad: { $sum: '$data.cantidad' }
                            }
                        }
                    ],
                    // Totales de cantidad últimos 10 días de YMC
                    cantidadUltimos10DiasYMC: [
                        {
                            $match: {
                                'data.fechaHora': { $gte: fecha10DiasAtras },
                                'data.producto': 'YMC',
                                'data.estadoProcesamiento': 'SE'
                            }
                        },
                        {
                            $group: {
                                _id: '$data.producto',
                                totalCantidad: { $sum: '$data.cantidad' }
                            }
                        }
                    ],
                    // Precio unitario más alto del último año
                    precioUnitarioMasAlto: [
                        {
                            $match: {
                                'data.fechaHora': { $gte: fecha1Anio },
                                'data.producto': 'HV',
                                'data.estadoProcesamiento': 'PE'
                            }
                        },
                        {
                            $group: {
                                _id: '$data.producto',
                                precioUnitarioMax: { $max: '$data.precioUnitario' }
                            }
                        }
                    ]
                }
            }
        ];

        // Se obtiene la coleccion de transacciones
        const resultado = db.collection(`${COLECCION_TRANSACCION}`).aggregate(pipeline);
        const resultadoArray = await resultado.toArray()
        return resultadoArray
    } catch (error) {
        console.log(error);
        return null
    }
}

const getEstadisticasTotalYPrecio = async (req, res) => {
    try {
        const urlMongo = req.body.sesionToken.urlMongo

        const estadisticas = await obtieneEstadisticas(urlMongo)

        if (!estadisticas) throw new Error('error al obtener las estadisticas')

        res.status(200);
        const rtaReturn = await armaReturn(200, 'ok', estadisticas)
        return res.json(rtaReturn)

    } catch (error) {
        res.status(500);
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}

module.exports = {
    macroViewController,
    getEstadisticasTotalYPrecio
}