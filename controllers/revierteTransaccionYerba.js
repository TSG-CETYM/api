const { armaReturn, getCreadoEl } = require("../helpers/funciones");
const { getColeccionKey, putColeccion } = require('../dataBase/coleccion');
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");
const mongodb = require('../dataBase/conexionMongo');

const COLECCION_REVERSION_PROCESOS = 'reversionProcesos';
const COLECCION_TRANSACCIONES = 'transaccion';
const VALOR_EJECUTADO_DEFAULT = "N"
const VALOR_EJECUTADO_PROCESADO = "S"
const COLECCION_FACTURA = 'transaccionVenta'







/**
 * Funcion encargada del proceso para revertir una transaccion de yerba
 */
const revierteTransaccionYerba = async (req, res) => {
    const mongoClient = {}
    try {
        const { idTransaccion } = req.body
        if (!idTransaccion) {
            res.status(400)
            return res.json(await armaReturn(400, 'faltan datos para realizar la accion.', ''))
        }

        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas
        const { urlMongo } = req.body.sesionToken // Obtiene el id del usuario y la url mongo del token

        const creadoEl = await getCreadoEl()

        
        // Inicializamos la conexion a mongo
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        // Primero debemos buscar la la transaccion y verificar que su estado sea A (esto quiere decir que no fue procesada)
        let consulta = { _id: idTransaccion, estado: 'A' };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_TRANSACCIONES, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra nada se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, `Error al buscar transaccion con id: ${idTransaccion} en estado A`, ''))
        }

        // Obtenemos el registro de reversionProcesos con el campo idLoteNuevoPadre igual al idTransaccion y este en N
        consulta = { 'data.idLoteNuevoPadre': idTransaccion };
        rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_REVERSION_PROCESOS, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra nada se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) {
            let dataARetornar = {
                msj: `Error al hacer get en ${COLECCION_REVERSION_PROCESOS} con data.idLoteNuevoPadre: ${idTransaccion}`,
                data: {}
            }
            // Si no encontro nada con el idTransaccion en idLoteNuevoPadre, se debe hacer una búsqueda tipo $in en el campo "lotesNuevos" con el idTransaccion
            if (rtaGet && rtaGet.length == 0) {
                
                consulta = { 'data.lotesNuevos': { "$in": [idTransaccion] } };
                rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_REVERSION_PROCESOS, null, null, null, null, null, null, urlMongo, mongoClient);
                if (rtaGet && rtaGet.length > 0) {
                    // Si encuentra algo y no fue ejecutado, se debe retornar un error con el idLoteNuevoPadre
                    if (rtaGet[0].data.idLoteNuevoPadre && rtaGet[0].data.ejecutado == VALOR_EJECUTADO_DEFAULT) {
                        dataARetornar = {
                            msj: 'Debe revertir los lotes nuevos asociados a este lote',
                            data: {
                                "idLoteNuevoPadre": rtaGet[0].data.idLoteNuevoPadre
                            }
                        }
                    }
                }else {
                    // Si no existe registros en reversionProcesos con el idTransaccion en lotesNuevos, se cambia el estado de la transaccion a B
                    const dataUpdate = { estado: 'B' }
                    const rtaPut = await putColeccion(COLECCION_TRANSACCIONES, idTransaccion, null, { data: dataUpdate }, creadoEl, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion, mongoClient);
                    if (rtaPut && rtaPut.error) {
                        await mongoClient.session.abortTransaction();
                        await mongoClient.session.endSession();
                        res.status(400)
                        return res.json(await armaReturn(400, `Error al modificar en ${COLECCION_TRANSACCIONES}, id: ${idTransaccion}`, ''))
                    }
                    datosDeOperacionesRealizadas.push({
                        coleccion: COLECCION_TRANSACCIONES,
                        operacion: 'PUT',
                        id: idTransaccion,
                        rtaOperacion: rtaPut.data
                    })

                    // Hacemos el commit y cerramos la sesion
                    await mongoClient.session.commitTransaction();
                    mongoClient.session.endSession();


                    // Elimina la cache de las colecciones afectadas
                    eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

                    // Notifica por socket a las colecciones afectadas
                    notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo })

                    res.status(200)
                    return res.json(await armaReturn(200, 'ok', { idReversionProcesos: '' }))
                }
            }
            // Si salio con error retornamos el error
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, dataARetornar.msj, dataARetornar.data))
        }

        // Si el registro no tiene el campo ejecutado en VALOR_EJECUTADO_DEFAULT
        if (rtaGet[0].data.ejecutado != VALOR_EJECUTADO_DEFAULT) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, `Error, ya se ejecuto la reversion de la transaccion ${idTransaccion}`, ''))
        }


        const idReversionProcesos = rtaGet[0]._id // id de la reversionProcesos
        const reversionProcesos = { ...rtaGet[0].data } // Registro de reversionProcesos

        // Obtenemos los lotesNuevos y los lotesProcesados
        const { lotesNuevos, lotesProcesados } = reversionProcesos

        // Cargamos a lotes nuevos el idTransaccion para que tambien lo de de baja
        lotesNuevos.push(idTransaccion)

        // Primero buscamos en mongo todos los lotes nuevos y verificamos que su estado sea A
        consulta = {
            _id: { $in: lotesNuevos },
            estado: 'A'
        }
        rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_TRANSACCIONES, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra nada se retorna error o si no hay la misma cantidad de lotesNuevos
        if (
            (rtaGet && rtaGet.length == 0) ||
            (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error') ||
            (rtaGet.length - 1) !== lotesNuevos.length) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, `Error al obtener transaccion id: ${lotesNuevos} y estado A. Lotes actuales A: ${rtaGet.length - 1} != ${lotesNuevos.length}`, ''))
        }



        // Luego verificamos si tiene facturas asociadas ese lote
        consulta = {
            'data.idTransaccion': idTransaccion
        }
        rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_FACTURA, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si ocurre un error se retorna el mismo
        if (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error') {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, `Error al buscar ${COLECCION_FACTURA} con data.idTransaccionOrigen: ${idTransaccion}`, ''))
        }

        // Si encuentra facturas asociadas, se deben analizar si alguna de ellas ya fue procesada y si es asi, se debe retornar un error
        // De lo contrario se cambia el estado de la factura a B
        if (rtaGet && rtaGet.length > 0) {
            for (let i = 0; i < rtaGet.length; i++) {
                // Si es la ultima factura se sale del for ya que es el total de facturas
                if (i == rtaGet.length - 1) break

                // Si la factura ya fue procesada se retorna un error
                if (rtaGet[i].estado != 'A') {
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    res.status(400)
                    return res.json(await armaReturn(400, `Error, la factura ${rtaGet[i]._id} ya fue procesada`, ''))
                }

                // De lo contrario se cambia el estado de la factura a B
                const dataUpdate = { estado: 'B' }
                const rtaPut = await putColeccion(COLECCION_FACTURA, rtaGet[i]._id, null, { data: dataUpdate }, creadoEl, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion, mongoClient);
                if (rtaPut && rtaPut.error) {
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    res.status(400)
                    return res.json(await armaReturn(400, `Error al modificar en ${COLECCION_FACTURA}, id: ${rtaGet[i]._id}`, ''))
                }
                datosDeOperacionesRealizadas.push({
                    coleccion: COLECCION_FACTURA,
                    operacion: 'PUT',
                    id: rtaGet[i]._id,
                    rtaOperacion: rtaPut.data
                })


            }
        }


        // Luego iteramos los lotes nuevos y cambiamos su estado a B
        for (let i = 0; i < lotesNuevos.length; i++) {
            const idLoteNuevo = lotesNuevos[i];
            const dataUpdate = { estado: 'B' }
            const rtaPut = await putColeccion(COLECCION_TRANSACCIONES, idLoteNuevo, null, { data: dataUpdate }, creadoEl, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) {
                await mongoClient.session.abortTransaction();
                await mongoClient.session.endSession();
                res.status(400)
                return res.json(await armaReturn(400, `Error al modificar en ${COLECCION_FACTURA}, id: ${idLoteNuevo}`, ''))
            }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCION_TRANSACCIONES,
                operacion: 'PUT',
                id: idLoteNuevo,
                rtaOperacion: rtaPut.data
            })
        }


        // Luego iteramos todos los lotesProcesados y cambiamos su estado a A
        for (let i = 0; i < lotesProcesados.length; i++) {
            const idLoteProcesado = lotesProcesados[i];
            const dataUpdate = { estado: 'A' }
            const rtaPut = await putColeccion(COLECCION_TRANSACCIONES, idLoteProcesado, null, { data: dataUpdate }, creadoEl, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) {
                await mongoClient.session.abortTransaction();
                await mongoClient.session.endSession();
                res.status(400)
                return res.json(await armaReturn(400, `Error al modificar en ${COLECCION_FACTURA}, id: ${idLoteProcesado}`, ''))
            }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCION_TRANSACCIONES,
                operacion: 'PUT',
                id: idLoteProcesado,
                rtaOperacion: rtaPut.data
            })
        }



        // Por ultimo actualizamos el registro de reversionProcesos con el campo ejecutado en S
        const dataUpdate = { 'data.ejecutado': VALOR_EJECUTADO_PROCESADO }
        const rtaPut = await putColeccion(COLECCION_REVERSION_PROCESOS, idReversionProcesos, null, { data: dataUpdate }, creadoEl, urlMongo, req.body.sesionLog, req.body.bodyOriginal, req.body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, `Error al modificar en ${COLECCION_REVERSION_PROCESOS}, id: ${idReversionProcesos}`, ''))
        }

        // Agregamos la operacion realizada
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCION_REVERSION_PROCESOS,
            operacion: 'PUT',
            id: idReversionProcesos,
            rtaOperacion: rtaPut.data
        })


        // Si todo salio bien hacemos commit y cerramos la sesion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();


        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo })



        res.status(200)
        return res.json(await armaReturn(200, 'ok', { idReversionProcesos }))

    } catch (error) {
        console.log(error);
        if (mongoClient.session) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
        }
        res.status(500)
        return res.json(await armaReturn(500, 'Error interno en el servidor', ''))
    }
}


module.exports = {
    revierteTransaccionYerba
}