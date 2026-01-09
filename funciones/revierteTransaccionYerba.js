const { getColeccionKey, putColeccion, postColeccion } = require('../dataBase/coleccion');
const mongodb = require('../dataBase/conexionMongo');
const { getCreadoEl } = require('../helpers/funciones');
const { v4: uuidv4 } = require('uuid');
let objectID = require('mongodb').ObjectId;
const find = require('lodash/find');
const COLECCION_REVERSION_PROCESOS = 'reversionProcesos';
const COLECCION_TRANSACCIONES = 'transaccion';
const VALOR_EJECUTADO_DEFAULT = "N"
const VALOR_EJECUTADO_PROCESADO = "S"
const COLECCION_FACTURA = 'transaccionVenta'





// TODAS LAS FUNCIONES DEBEN TENER EN LA SALIDA UN ARRAY CON UNO O VARIOS OBJETOS. QUE CONTENGA LOS SIGUIENTES CAMPOS:

//   {
//       coleccion:'', // Nombre de la coleccion afectada
//       operacion:'', // Tipo de operacion realizada: POST, PUT
//       id:'', // ID del registro 
//       rtaOperacion:''
//   }



/**
 * Funcion encargada del proceso para revertir una transaccion de yerba
 * @param {Object} parametros { bodyOperacion (aqui estan los parametros para realizar la funcion), body, urlMongo, sesionLog }
 * @returns {Object} {ok: boolean, mensaje: string}
 */
exports.function = async (parametros, _null = null) => {
    const mongoClient = {}
    try {
        const { bodyOperacion, body, urlMongo, sesionLog } = parametros[0];
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        const { idTransaccion } = bodyOperacion

        if (!idTransaccion) {
            return { "error": true, "valor": {
                msj: "idTransaccion no enviado",
                data: {}
            } }
        }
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
            return {
                "error": true, "valor": {
                    msj: `Error al hacer get en ${COLECCION_TRANSACCIONES}, id: ${idTransaccion} y estado A`,
                    data: {}
                }
            }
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
                consulta = { 'data.lotesNuevos': { "$in": [idTransaccion] }, 'data.ejecutado': VALOR_EJECUTADO_DEFAULT };
                rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_REVERSION_PROCESOS, null, null, null, null, null, null, urlMongo, mongoClient);
                // Si encuentra algo, se debe retornar un error con el idLoteNuevoPadre
                if (rtaGet && rtaGet.length > 0 && rtaGet[0].data.idLoteNuevoPadre) {
                    dataARetornar = {
                        msj: 'Debe revertir los lotes nuevos asociados a este lote',
                        data: {
                            "idLoteNuevoPadre": rtaGet[0].data.idLoteNuevoPadre
                        }
                    }
                }

            }
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
            return { "error": true, "valor": dataARetornar }
        }

        // Si el registro no tiene el campo ejecutado en VALOR_EJECUTADO_DEFAULT
        if (rtaGet[0].data.ejecutado != VALOR_EJECUTADO_DEFAULT) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            return {
                "error": true, "valor": {
                    msj: `Error, ya se ejecuto la reversion de la transaccion ${idTransaccion}`,
                    data: {}
                }
            }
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
            return {
                "error": true, "valor": {
                    msj: `Error al hacer get en ${COLECCION_TRANSACCIONES}, id: ${lotesNuevos} y estado A. Lotes actuales A: ${rtaGet.length - 1} != ${lotesNuevos.length}`,
                    data: {}
                }
            }
        }


        const creadoEl = await getCreadoEl()


        // Luego verificamos si tiene facturas asociadas ese lote
        consulta = {
            'data.idTransaccion': idTransaccion
        }
        rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_FACTURA, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si ocurre un error se retorna el mismo
        if (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error') {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            return {
                "error": true,
                "valor": {
                    msj: `Error al hacer get en ${COLECCION_FACTURA} con data.idTransaccionOrigen: ${idTransaccion}`,
                    data: {}
                }
            }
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
                    return {
                        "error": true,
                        "valor": {
                            msj: `Error, la factura ${rtaGet[i]._id} ya fue procesada`,
                            data: {}
                        }
                    }
                }

                // De lo contrario se cambia el estado de la factura a B
                const dataUpdate = { estado: 'B' }
                const rtaPut = await putColeccion(COLECCION_FACTURA, rtaGet[i]._id, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                if (rtaPut && rtaPut.error) {
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return {
                        "error": true, "valor": {
                            msj: `error al hacer put en ${COLECCION_FACTURA}, id: ${rtaGet[i]._id}`,
                            data: {}
                        }
                    }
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
            const rtaPut = await putColeccion(COLECCION_TRANSACCIONES, idLoteNuevo, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) {
                await mongoClient.session.abortTransaction();
                await mongoClient.session.endSession();
                return {
                    "error": true, "valor": {
                        msj: `error al hacer put en ${COLECCION_TRANSACCIONES}, id: ${idLoteNuevo}`,
                        data: {}
                    }
                }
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
            const rtaPut = await putColeccion(COLECCION_TRANSACCIONES, idLoteProcesado, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) {
                await mongoClient.session.abortTransaction();
                await mongoClient.session.endSession();
                return {
                    "error": true, "valor": {
                        msj: `error al hacer put en ${COLECCION_TRANSACCIONES}, id: ${idLoteProcesado}`,
                        data: {}
                    }
                }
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
        const rtaPut = await putColeccion(COLECCION_REVERSION_PROCESOS, idReversionProcesos, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            return {
                "error": true, "valor": {
                    msj: `error al hacer put en ${COLECCION_REVERSION_PROCESOS}, id: ${idReversionProcesos}`,
                    data: {}
                }
            }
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



        return {
            "error": false, "valor": {
                msj: 'ok', datosDeOperacionesRealizadas, data: {
                    idReversionProcesos
                }
            }
        }

    } catch (error) {
        console.log(error);
        return {
            "error": true,
            "valor": {
                msj: `Error en catch, revisar logs del servidor para mas detalle: ${error}`,
                data: {}
            }
        }
    }
}