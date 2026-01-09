// Controller encargado de el manejo de liquidaciones.
const { armaReturn, getCreadoEl } = require("../helpers/funciones");
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");
const { getColeccionKey, postColeccion, putColeccion } = require("../dataBase/coleccion");
const mongodb = require('../dataBase/conexionMongo');
const { obtieneFechaArgentina } = require("./historialAuditoria");
let objectID = require('mongodb').ObjectId;
const COLECCION_TRANSACCION_VENTA = 'transaccionVenta';
const COLECCION_LIQUIDACION = 'liquidacion';
const ESTADO_INICIAL_LIQUIDACION = 'A';
const ESTADO_FINALIZADO_TRANSACCION = 'F';




/**
 * Funcion encargada de procesar cada liquidacion, la genera y cambia el estado de las transacciones relacionadas ademas de vincular con el id de la liquidacion
 */
const procesaLiquidacion = async ({ dataLiquidacion, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient, idsTransaccionesRelacionadas }) => {
    const datosDeOperacionesRealizadas = []
    try {
        // Inicia una transaccion
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        // Hace el post de la liquidacion
        const rtaDataPost = await postColeccion(COLECCION_LIQUIDACION, dataLiquidacion, creadoEl, ESTADO_INICIAL_LIQUIDACION, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        // Si sale mal el post aborta la transaccion
        if (!rtaDataPost || !rtaDataPost[0]._id) {
            mongoClient.session.abortTransaction();
            return {
                ok: false,
                datosDeOperacionesRealizadas
            }
        }

        // Agrega el POST de la liquidacion a las operaciones realizadas
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCION_LIQUIDACION,
            operacion: 'POST',
            id: '',
            rtaOperacion: rtaDataPost
        })

        // Si salio todo bien itera las transacciones y les cambia el estado a ESTADO_FINALIZADO_TRANSACCION
        for (const idTransaccion of idsTransaccionesRelacionadas) {
            const dataUpdate = {
                estado: ESTADO_FINALIZADO_TRANSACCION,
                'data.idLiquidacion': rtaDataPost[0]._id
            }
            const rtaPut = await putColeccion(COLECCION_TRANSACCION_VENTA, idTransaccion, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
            // Si sale mal el put aborta la transaccion
            if (rtaPut && rtaPut.error) {
                mongoClient.session.abortTransaction();
                return {
                    ok: false,
                    datosDeOperacionesRealizadas
                }
            }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCION_TRANSACCION_VENTA,
                operacion: 'PUT',
                id: idTransaccion,
                rtaOperacion: rtaPut.data
            })
        }

        // Hace el commit de la transaccion y retorna true
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();
        return {
            ok: true,
            datosDeOperacionesRealizadas
        }

    } catch (error) {
        if (mongoClient.session) {
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
        }
        return {
            ok: false,
            datosDeOperacionesRealizadas
        }
    }
}



/**
 * Funcion que administra las liquidaciones
 * generando la data de liquidacion y procesandola
 */
const administraLiquidaciones = async ({ urlMongo, grupos, idComprador, fechaDesde, fechaHasta, sesionLog, bodyOriginal, frontendVersion }) => {
    const datosDeOperacionesRealizadas = []
    let mongoClient = {}
    try {
        // Obtenemos el cliente mongo para hacer las transacciones
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()

        const creadoEl = await getCreadoEl();
        const gruposIdsConError = [] // Array que contendra los ids de los grupos que no se pudieron procesar
        const gruposIdsOk = [] // Array que contendra los ids de los grupos que se pudieron procesar

        //itero los grupos y genero las liquidaciones
        for (const keyGrupo in grupos) {
            // Obtenemos la fecha de liquidacion con format ISO Argentina
            const ISOFechaArgentina = obtieneFechaArgentina()
            const fechaLiquidacion = ISOFechaArgentina ? new Date(ISOFechaArgentina) : new Date()
            const grupo = grupos[keyGrupo];
            const { cantidad, importe, idsTransacciones, idVendedor, producto } = grupo;
            const dataLiquidacion = {
                fecha: fechaLiquidacion,
                idVendedor,
                idComprador,
                periodo: {
                    fechaDesde: new Date(fechaDesde),
                    fechaHasta: new Date(fechaHasta)
                },
                producto,
                cantidad,
                importeTotal: importe,
                factura: {
                    facturaGenerada: 0,
                    numeroCAE: 0
                },
                liquidacionEnCtaCte: false,
                pago: []
            }
            // Procesa la liquidacion, crea la liquidacion y cambia el estado de las transacciones relacionadas
            const rtaLiquidacion = await procesaLiquidacion({
                dataLiquidacion, creadoEl, urlMongo,
                sesionLog, bodyOriginal, frontendVersion,
                mongoClient, idsTransaccionesRelacionadas: idsTransacciones
            })
            // Si sale mal la liquidacion se guarda el id del grupo en el array de errores y se continua con el siguiente grupo
            if (!rtaLiquidacion.ok) {
                gruposIdsConError.push({ [keyGrupo]: idsTransacciones })
                continue
            }
            // Si sale bien se guarda el id del grupo en el array de ok
            gruposIdsOk.push({ [keyGrupo]: idsTransacciones })
            // Se guardan los datos de operaciones realizadas
            datosDeOperacionesRealizadas.push(...rtaLiquidacion.datosDeOperacionesRealizadas)
        }

        // Verifica si tiene datos de operaciones realizadas
        if (datosDeOperacionesRealizadas && datosDeOperacionesRealizadas.length > 0) {
            // Elimina la cache de las colecciones afectadas
            eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

            // Notifica por socket a las colecciones afectadas
            notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo: urlMongo })
        }

        return {
            ok: true,
            msj: 'Se procesaron todas las liquidaciones',
            gruposIdsOk,
            gruposIdsConError
        }

    } catch (error) {
        return {
            ok: false,
            msj: 'Error al procesar las liquidaciones',
        }
    }
}



const liquidacionesController = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta, idsVendedor = [] } = req.body

        if (!fechaDesde || !fechaHasta || !Array.isArray(idsVendedor)) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }

        const idUsuario = req.body.sesionToken._id

        // Busca dentro de la coleccion COLECCION_TRANSACCION_VENTA transacciones que el usuario sea el comprador y en el rango de fechas
        const consulta = {
            'data.idComprador': idUsuario,
            'data.fecha': {
                $gte: { "$date": fechaDesde },
                $lte: { "$date": fechaHasta }
            },
            'estado': 'A'
        }
        // Si se pasa el idVendedor se agrega a la consulta
        if (idsVendedor.length > 0) consulta['data.idVendedor'] = { $in: idsVendedor }


        const rtaTransacciones = await getColeccionKey(JSON.stringify(consulta), COLECCION_TRANSACCION_VENTA, null, null, null, null, null, null, req.body.sesionToken.urlMongo);
        if (
            !rtaTransacciones ||
            (typeof rtaTransacciones[0] === 'string' && rtaTransacciones[0] === 'error')
        ) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Ocurrio un error al buscar las transacciones.', '')
            return res.json(rtaReturn)
        }


        // Si tiene mas de una transaccion se elimina la ultima que es el total de registros
        if (rtaTransacciones.length > 1) rtaTransacciones.pop()



        const grupos = {}

        // Se agrupan las transacciones resultantes por idVendedor y producto.
        // se calcula la cantidad total
        // y el importe total que resulta de la suma de (cantidad * precioUnitarioEstablecido) para cada transaccion
        for (const transaccion of rtaTransacciones) {
            const { _id, data } = transaccion
            const { idVendedor, producto, cantidad, precioUnitarioEstablecido } = data
            const keyGrupo = `${idVendedor}-${producto}`
            // Si no existe el grupo se crea el objeto con cantidad e importe en 0
            if (!grupos[keyGrupo]) {
                grupos[keyGrupo] = {
                    cantidad: 0,
                    importe: 0,
                    idsTransacciones: [],
                    idVendedor,
                    producto
                }
            }
            grupos[keyGrupo].cantidad += cantidad
            grupos[keyGrupo].importe += (cantidad * precioUnitarioEstablecido)
            grupos[keyGrupo].idsTransacciones.push(_id.toString())
        }

        const rtaAdministraLiquidaciones = await administraLiquidaciones({
            urlMongo: req.body.sesionToken.urlMongo,
            grupos,
            idComprador: idUsuario,
            fechaDesde,
            fechaHasta,
            sesionLog: req.body.sesionToken,
            bodyOriginal: req.body,
            frontendVersion: req.body.sesionToken.frontendVersion
        })

        if (!rtaAdministraLiquidaciones.ok) {
            res.status(400);
            const rtaReturn = await armaReturn(500, rtaAdministraLiquidaciones.msj, '')
            return res.json(rtaReturn)
        }

        res.status(200);
        const rtaReturn = await armaReturn(200, 'ok', {
            'grupoIdProcesados': rtaAdministraLiquidaciones.gruposIdsOk,
            'grupoIdConError': rtaAdministraLiquidaciones.gruposIdsConError
        })
        return res.json(rtaReturn)
    } catch (error) {
        res.status(500);
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}

/**
 * Valida si una liquidación puede ser revertida
 */
const validaLiquidacionParaReversion = (liquidacion, idComprador) => {
    return {
        esValida: (
            !liquidacion.data.liquidacionEnCtaCte &&
            liquidacion.data.pago.length === 0 &&
            liquidacion.data.factura.facturaGenerada === 0 &&
            liquidacion.data.factura.numeroCAE === 0 &&
            liquidacion.data.idComprador === idComprador
        ),
        mensaje: 'La liquidacion no puede ser revertida porque ya fue pagada o tiene factura generada.'
    }
}

/**
 * Funcion que administra la reversion de liquidaciones
 */
const administraRevierteLiquidacion = async ({ urlMongo, idLiquidacion, idComprador, sesionLog, bodyOriginal, frontendVersion }) => {
    const datosDeOperacionesRealizadas = []
    let mongoClient = {}
    try {
        // Obtenemos el cliente mongo para hacer las transacciones
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        // Lo primero que hacemos es buscar las transaccionVenta que estan relacionadas con la liquidacion
        const consultaTransacciones = {
            'data.idLiquidacion': idLiquidacion,
            'estado': ESTADO_FINALIZADO_TRANSACCION
        }

        const rtaTransacciones = await getColeccionKey(JSON.stringify(consultaTransacciones), COLECCION_TRANSACCION_VENTA, null, null, null, null, null, null, urlMongo, mongoClient);
        if (
            !rtaTransacciones ||
            (typeof rtaTransacciones[0] === 'string' && rtaTransacciones[0] === 'error')
        ) {
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
            return {
                ok: false,
                msj: 'Ocurrio un error al buscar las transacciones relacionadas con la liquidacion.',
            }
        }

        if (rtaTransacciones.length === 0) {
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
            return {
                ok: false,
                msj: 'No se encontraron transacciones relacionadas con la liquidacion',
            }
        }

        if (rtaTransacciones.length > 1) rtaTransacciones.pop() // Si tiene mas de una transaccion se elimina la ultima que es el total de registros

        const creadoEl = await getCreadoEl();

        // Recorremos las transacciones, les cambiamos el estado a 'A' (Activo) y limpiamos el idLiquidacion
        for (const transaccion of rtaTransacciones) {
            const { _id: idTransaccion } = transaccion;
            const dataUpdate = {
                estado: 'A',
                'data.idLiquidacion': '' // Limpiamos el idLiquidacion
            }
            const rtaPut = await putColeccion(COLECCION_TRANSACCION_VENTA, idTransaccion.toString(), null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
            // Si sale mal el put aborta la transaccion
            if (rtaPut && rtaPut.error) {
                await mongoClient.session.abortTransaction();
                mongoClient.session.endSession();
                return {
                    ok: false,
                    msj: 'Ocurrio un error al actualizar las transacciones relacionadas con la liquidacion.'
                }
            }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCION_TRANSACCION_VENTA,
                operacion: 'POST',
                id: idTransaccion.toString(),
                rtaOperacion: rtaPut.data
            })
        }

        // Una vez actualizadas las transacciones, procedemos a dar de baja la liquidacion
        const dataUpdateLiquidacion = {
            estado: 'B', // Baja
        }
        const rtaPutLiquidacion = await putColeccion(COLECCION_LIQUIDACION, idLiquidacion, null, { data: dataUpdateLiquidacion }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        // Si sale mal el put aborta la transaccion
        if (rtaPutLiquidacion && rtaPutLiquidacion.error) {
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
            return {
                ok: false,
                msj: 'Ocurrio un error al actualizar las transacciones relacionadas con la liquidacion.'
            }
        }
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCION_LIQUIDACION,
            operacion: 'POST',
            id: idLiquidacion,
            rtaOperacion: rtaPutLiquidacion.data
        })

        // Validamos la liquidación actualizada antes del commit
        const validacion = validaLiquidacionParaReversion(rtaPutLiquidacion.data[0], idComprador);
        if (!validacion.esValida) {
            if (mongoClient.session) {
                await mongoClient.session.abortTransaction();
                mongoClient.session.endSession();
            }
            return {
                ok: false,
                msj: validacion.mensaje
            }
        }

        // Si todo sale bien, hace el commit de la transaccion
        if (mongoClient.session) {
            await mongoClient.session.commitTransaction();
            mongoClient.session.endSession();
        }

        // Verifica si tiene datos de operaciones realizadas
        if (datosDeOperacionesRealizadas && datosDeOperacionesRealizadas.length > 0) {
            // Elimina la cache de las colecciones afectadas
            eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

            // Notifica por socket a las colecciones afectadas
            notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo: urlMongo })
        }

        return {
            ok: true,
            msj: 'La liquidacion fue revertida exitosamente'
        }

    } catch (error) {
        console.log(error);
        if (mongoClient.session) {
            try {
                await mongoClient.session.abortTransaction();
                mongoClient.session.endSession();
            } catch (sessionError) {
                console.log('Error al abortar la transacción:', sessionError);
            }
        }
        return {
            ok: false,
            msj: 'Error interno al procesar la liquidacion'
        }
    }
}




// Este controller se encarga de revertir liquidaciones
const revierteLiquidacionesController = async (req, res) => {
    try {
        const { idsLiquidaciones } = req.body
        if (!idsLiquidaciones || !Array.isArray(idsLiquidaciones) || idsLiquidaciones.length === 0) {
            res.status(400);
            return res.json(await armaReturn(400, 'Faltan datos para realizar la accion.', ''))
        }

        // Obtenemos el id del comprador de la liquidacion (id Usuario)
        const idUsuario = req.body.sesionToken._id

        // Busca dentro de la coleccion COLECCION_LIQUIDACION todas las liquidaciones enviadas
        const consulta = {
            'data.idComprador': idUsuario,
            '_id': { $in: [...idsLiquidaciones.map(id => new objectID(id))] },
            'estado': 'A',
            'data.liquidacionEnCtaCte': false,
            'data.pago': { $size: 0 },
            'data.factura.facturaGenerada': 0,
            'data.factura.numeroCAE': 0
        }

        // Buscamos las liquidaciones que cumplen con la consulta
        const rtaLiquidacion = await getColeccionKey(JSON.stringify(consulta), COLECCION_LIQUIDACION, null, null, null, null, null, { _id:1 }, req.body.sesionToken.urlMongo);
        if (
            !rtaLiquidacion ||
            (typeof rtaLiquidacion[0] === 'string' && rtaLiquidacion[0] === 'error')
        ) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Ocurrio un error al buscar las liquidaciones.', '')
            return res.json(rtaReturn)
        }

        // Si no se encuentra la liquidacion se retorna error
        if (rtaLiquidacion.length == 0) {
            res.status(400);
            return res.json(await armaReturn(400, 'No se encontro la liquidacion a procesar.', ''))
        }





        // Analizamos si todas las liquidaciones son validas para revertir
        const totalLiquidaciones = rtaLiquidacion[rtaLiquidacion.length - 1].total
        if (totalLiquidaciones !== idsLiquidaciones.length) {
            res.status(400);
            return res.json(await armaReturn(400, 'No todas las liquidaciones se pueden revertir. Verifica que no estén pagadas o facturadas.', ''))
        }

        // Eliminamos la ultima liquidacion que es el total de registros
        if (rtaLiquidacion.length > 1) rtaLiquidacion.pop()

        // Una vez obtenidas las liquidaciones, recorremos las mismas y las revertimos
        const gruposIds = {
            idsLiquidacionesProcesadas: [],
            idsLiquidacionesConError: []
        }

        for (const liquidacion of rtaLiquidacion) {
            const idLiquidacion = liquidacion._id.toString();
            const rtaAdministraRevierteLiquidacion = await administraRevierteLiquidacion({
                urlMongo: req.body.sesionToken.urlMongo,
                idLiquidacion: idLiquidacion,
                idComprador: idUsuario,
                sesionLog: req.body.sesionToken,
                bodyOriginal: req.body,
                frontendVersion: req.body.sesionToken.frontendVersion
            })
            // Carga el id de la liquidacion en el array de idsLiquidacionesProcesadas o idsLiquidacionesConError
            const keyId = !rtaAdministraRevierteLiquidacion.ok ? 'idsLiquidacionesConError' : 'idsLiquidacionesProcesadas';
            gruposIds[keyId].push(idLiquidacion);
        }

        const statusCode = gruposIds.idsLiquidacionesConError.length > 0 ? 400 : 200;
        const mensaje = gruposIds.idsLiquidacionesConError.length > 0
            ? 'No se pudieron revertir todas las liquidaciones seleccionadas. Por favor, revisa las liquidaciones que presentaron problemas.'
            : '¡Perfecto! Todas las liquidaciones seleccionadas han sido revertidas correctamente.';


        res.status(statusCode);
        const rtaReturn = await armaReturn(200, mensaje, [gruposIds])
        return res.json(rtaReturn)
    } catch (error) {
        console.log(error);
        res.status(500);
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


module.exports = {
    liquidacionesController,
    revierteLiquidacionesController
}