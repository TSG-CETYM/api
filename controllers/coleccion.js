
const crypto = require('crypto');
const { getCreadoEl, armaReturn, buscaFunciones, validaDataOriginal, analizaHashCreadoEl, agregaAutoGenerados, remplazarValoresComodinesEsquemaSocket } = require("../helpers/funciones");
const { SocketConexion } = require('../helpers/newSocket');
const { operacionAtomicaPut } = require('../helpers/operacionesAtomicas');
const _ = require('lodash');

const { getScope } = require('../dataBase/scope');
const { newKeyRedis, findRedis, putRedis, eliminaCacheKeys } = require('../dataBase/redisChache');


const {
    getColeccion,
    getColeccionKey,
    postColeccion,
    putColeccion,
    putColeccionEstado,
    postColeccionValidaData,
    putColeccionValidaData,
    getColeccionValidaData,
    getColeccionValidaDataIdValidacion,
    getColeccionValidaDataPendientes,
    getColeccionGetSesionesActivas,
    deleteColeccionSesionActiva,
    getColeccionSesionAppCliente,
    putColeccionAtomico,
    getPorGrupos
} = require("../dataBase/coleccion");


const FUNCTION_TYPE_ATOMIC = 'atomic' // Tipo de funcion que devuelve un 203 y carga la operacion en la cola de operaciones atomicas
const FUNCTION_TYPE_SYNC = 'sync' // Tipo de funcion que se ejecuta sincronamente
const FUNCTION_TYPE_ASYNC = 'async' // Tipo de funcion que se ejecuta asincronamente







const coleccionPost = async (req = request, res = response) => {
    let rtaReturn
    try {

        const { coleccion, data, estadoInicial, dataNoSoportada, bodyOriginal, camposNotificaSocket, esquemaSocketNotifica } = req.body;
        const frontendVersion = req.headers['frontend-version']

        
        
        // Analiza si viene un esquemaFunction de tipo atomico
        if (req.body.esquemaFunction && req.body.esquemaFunctionType == FUNCTION_TYPE_ATOMIC) {
            // Guarda la operacion y la pone en espera
            const rtaOperacionAtomica = await operacionAtomicaPut({ body: req.body, id: '', metodo: req.method })
            // Si ocurre un error lo retorna al cliente de lo contrario envia un 203 con el id de la operacion
            if (!rtaOperacionAtomica.ok) {
                res.status(400);
                let rtaReturn = await armaReturn(400, rtaOperacionAtomica?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar.', '', '', dataNoSoportada)
                return res.json(rtaReturn)
            }
            res.status(203);
            let rtaReturn = await armaReturn(203, rtaOperacionAtomica.msj, { _id: rtaOperacionAtomica.idOperacion })
            return res.json(rtaReturn)
        }

        // Si no es atomico, se hace un post normal
        const creadoEl = await getCreadoEl();
        const rtaPostColeccion = await postColeccion(coleccion, data, creadoEl, estadoInicial, req.body.sesionToken.urlMongo, req.body.sesionLog, bodyOriginal, frontendVersion);
        if (!rtaPostColeccion) {
            res.status(500);
            rtaReturn = await armaReturn(512, 'coleccion no guardada, error interno en el servidor', '')
            return res.json(rtaReturn)
        }
        // existe error de indice duplicado
        if (!rtaPostColeccion[0]._id) {
            res.status(500);
            rtaReturn = await armaReturn(512, 'coleccion no guardada, error datos duplicados', '',
                [], dataNoSoportada, [rtaPostColeccion[0].data])
            return res.json(rtaReturn)
        }

        rtaReturn = await armaReturn(200, 'ok', { _id: rtaPostColeccion[0]._id }, [], dataNoSoportada)

        //verifica si tiene que ejecutar una funcion luego de post
        if (req.body.esquemaFunction) {
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_SYNC) {
                let rta = await buscaFunciones(req.body.esquemaFunction, ['coleccionPost', rtaPostColeccion[0]._id], req.body)
            }
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_ASYNC) {
                let rta = buscaFunciones(req.body.esquemaFunction, ['coleccionPost', rtaPostColeccion[0]._id], req.body)
            }
        }


        // Logica anterior //
        // informa al servidor se socket que se modifico la coleccion
        // Recorro todos los campos camposNotificaSocket y busco en rtaPostColeccion[0]
        //if (camposNotificaSocket && Array.isArray(camposNotificaSocket)) {
        //    camposNotificaSocket.forEach((campo) => {
        //        const valor = _.get(rtaPostColeccion[0], campo)
        //        if (typeof valor != 'undefined' && valor != null) {
        //            SocketConexion.notificaColeccionV1('notifica',coleccion,valor, rtaPostColeccion[0]._id)
        //        }
        //    });
        //}
        // Fin Logica anterior //

        // Analiza si viene esquemaSocketNotifica con el esquema a notificar en el socket
        if (typeof esquemaSocketNotifica == 'object' && Object.keys(esquemaSocketNotifica).length > 0 &&
            rtaPostColeccion && rtaPostColeccion.length > 0) {
            // buscamos en el esquemaSocketNotifica valores comodines para remplazar. Comodin ${valor...}
            const esquemaANotificar = await remplazarValoresComodinesEsquemaSocket(esquemaSocketNotifica, rtaPostColeccion[0])
            
            // Notifica al canal de la coleccion los cambios
            SocketConexion.notificaACanalColeccion(coleccion, esquemaANotificar)
        }


        eliminaCacheKeys({ colecciones: [coleccion] })

        return res.json(rtaReturn)

    } catch (error) {
        rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}

const coleccionPut = async (req = request, res = response) => {
    try {

        let { coleccion, versionColeccion, bodyDataPut, dataIndice, dataOriginal, dataNoSoportada, requiereValidacion, bodyOriginal, camposNotificaSocket, esquemaSocketNotifica, containsKeysAutoGenerate, esquemaDeLaColeccion } = req.body;

        const frontendVersion = req.headers['frontend-version']
        let rtaMsj = 'Coleccion actualizada'
        const { _id } = req.params;
        let datosError = []
        let dataEnviar = { _id }
        let rtaValor = null
        const creadoEl = await getCreadoEl();

        // Primero verifica si el _id existe en la coleccion, si existe obtiene la data actual
        const rtaGetColeccion = await getColeccion(coleccion, _id, req.body.sesionToken.urlMongo);
        if (!rtaGetColeccion || rtaGetColeccion.length == 0) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'el _id enviado es inexistente', '')
            return res.json(rtaReturn)
        }
        dataOriginal = JSON.parse(dataOriginal)

        // Con la data actual, valida si la data original es igual a la data actual
        const validacionDataOriginal = await validaDataOriginal(rtaGetColeccion, bodyDataPut, dataOriginal)
        if (!validacionDataOriginal || validacionDataOriginal.error) {
            res.status(400);
            let rtaReturn = await armaReturn(110, validacionDataOriginal.msj, '')
            return res.json(rtaReturn)
        }

        // En este punto analiza si contiene campos autogenerados para crearlos en el bodyDataPut
        if (containsKeysAutoGenerate && esquemaDeLaColeccion) {
            const resultadoAutoGenerados = await agregaAutoGenerados(bodyDataPut, rtaGetColeccion[0].data, esquemaDeLaColeccion, req.body)
            if (!resultadoAutoGenerados.ok) {
                res.status(400);
                let rtaReturn = await armaReturn(400, resultadoAutoGenerados.msj, '')
                return res.json(rtaReturn)
            }
            bodyDataPut = resultadoAutoGenerados.data
        }

        // Si la coleccion requiere validacion, se hace un post de validacion de la data
        if (requiereValidacion === "S") {
            const rtaPostColeccionValidaData = await postColeccionValidaData(coleccion, _id, versionColeccion, bodyDataPut, 'W', creadoEl, req.body.sesionToken.urlMongo, req.body.sesionLog, frontendVersion, bodyOriginal);
            if (!rtaPostColeccionValidaData) {
                res.status(500);
                let rtaReturn = await armaReturn(511, 'Coleccion no guardada, no su puede gurdar la data a ser modificada', '', '', dataNoSoportada)
                return res.json(rtaReturn)
            }
            res.status(200);
            let rtaReturn = await armaReturn(203, 'Coleccion actualizada requiere Verificación', dataEnviar)
            return res.json(rtaReturn)
        }


        // Analiza si viene un esquemaFunction de tipo atomico
        if (req.body.esquemaFunction && req.body.esquemaFunctionType == FUNCTION_TYPE_ATOMIC) {
            // Guarda la operacion y la pone en espera
            const rtaOperacionAtomica = await operacionAtomicaPut({ body: req.body, id: req.params._id, metodo: req.method })
            // Si ocurre un error lo retorna al cliente de lo contrario envia un 203 con el id de la operacion
            if (!rtaOperacionAtomica.ok) {
                res.status(400);
                let rtaReturn = await armaReturn(400, rtaOperacionAtomica?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar.', '', '', dataNoSoportada)
                return res.json(rtaReturn)
            }
            res.status(203);
            let rtaReturn = await armaReturn(203, rtaOperacionAtomica.msj, { _id: rtaOperacionAtomica.idOperacion })
            return res.json(rtaReturn)
        }
        

        // Si no requiere validacion y no es atomico, se hace un put de la data normalmente
        const lengthPutSet = bodyDataPut.set.length
        const lengthPutPush = bodyDataPut.push.length
        //si solo es una modificacion trabaja normalmente
        if ((lengthPutSet == 1 && lengthPutPush == 0) || (lengthPutPush == 1 && lengthPutSet == 0)) {
            for (const itemMongo of bodyDataPut.set) {
                const rtaPutColeccion = await putColeccion(coleccion, _id, "set", itemMongo, creadoEl, req.body.sesionToken.urlMongo, req.body.sesionLog, bodyOriginal, frontendVersion);
                if (!rtaPutColeccion || rtaPutColeccion.error) {
                    res.status(400);
                    let rtaReturn = await armaReturn(400, rtaPutColeccion?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar.', '', dataNoSoportada, itemMongo)
                    return res.json(rtaReturn)
                }
                if (rtaPutColeccion.msj != 'Coleccion actualizada') {
                    rtaMsj = rtaPutColeccion.msj
                }
                rtaValor = rtaPutColeccion.data
            }
            for (const itemMongo of bodyDataPut.push) {
                let rtaPutColeccion = await putColeccion(coleccion, _id, "push", itemMongo, creadoEl, req.body.sesionToken.urlMongo, req.body.sesionLog, bodyOriginal, frontendVersion);
                if (!rtaPutColeccion || rtaPutColeccion.error) {
                    res.status(400);
                    let rtaReturn = await armaReturn(400, rtaPutColeccion?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar.', '', dataNoSoportada, itemMongo)
                    return res.json(rtaReturn)
                }
                if (rtaPutColeccion.msj != 'Coleccion actualizada') {
                    rtaMsj = rtaPutColeccion.msj
                }
                rtaValor = rtaPutColeccion.data
            }
        } else { // si es mas de una modificacion se hace un put atomico
            const rtaPutColeccionAtomico = await putColeccionAtomico(coleccion, _id, req.body.sesionToken.urlMongo, req.body.sesionLog, creadoEl, frontendVersion, bodyOriginal, bodyDataPut);
            // si devuelve un error lo retorna al cliente
            if (rtaPutColeccionAtomico.error) {
                res.status(rtaPutColeccionAtomico.status);
                let rtaReturn = await armaReturn(rtaPutColeccionAtomico.inStatus, rtaPutColeccionAtomico.msj, '', dataNoSoportada, rtaPutColeccionAtomico.valor ?? [])
                return res.json(rtaReturn)
            }
            rtaMsj = rtaPutColeccionAtomico.msj
            rtaValor = rtaPutColeccionAtomico.valor.data
        }

        req.body.frontendVersion = frontendVersion
        if (req.body.esquemaFunction) {
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_SYNC) {
                let rta = await buscaFunciones(req.body.esquemaFunction, ['coleccionPut', _id], req.body)
            }
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_ASYNC) {
                let rta = buscaFunciones(req.body.esquemaFunction, ['coleccionPut', _id], req.body)
            }
        }

        // logica de notificacion anterior //
        // informa al servidor se socket que se modifico la coleccion
        // Recorro todos los campos camposNotificaSocket y busco en rtaPostColeccion[0]
        //if (rtaValor && Array.isArray(rtaValor) && rtaValor.length > 0 && camposNotificaSocket && Array.isArray(camposNotificaSocket)) {
        //    camposNotificaSocket.forEach((campo) => {
        //        const valor = _.get(rtaValor[0], campo)
        //        if (typeof valor != 'undefined' && valor != null) {
        //            SocketConexion.notificaColeccionV1('notifica',coleccion,valor, rtaValor[0]._id)
        //        }
        //    });
        //}
        // Fin logica de notificacion anterior //


        // Analiza si viene esquemaSocketNotifica con el esquema a notificar en el socket
        if (typeof esquemaSocketNotifica == 'object' && Object.keys(esquemaSocketNotifica).length > 0 &&
            rtaValor && Array.isArray(rtaValor) && rtaValor.length > 0) {
            // buscamos en el esquemaSocketNotifica valores comodines para remplazar. Comodin ${valor...}
            const esquemaANotificar = await remplazarValoresComodinesEsquemaSocket(esquemaSocketNotifica, rtaValor[0])
            
            // Notifica al canal de la coleccion los cambios
            SocketConexion.notificaACanalColeccion(coleccion, esquemaANotificar)
        }



        eliminaCacheKeys({ ids: [_id] })


        //SocketConexion.notificaColeccionV1('notifica',coleccion,_id)
        let rtaReturn = await armaReturn(200, rtaMsj, dataEnviar, '', dataNoSoportada, datosError)

        //verifica si tiene que ejecutar una funcion luego de post

        return res.json(rtaReturn)
    } catch (error) {
        console.log(error);
        res.status(500);
        let rtaReturn = await armaReturn(500, error.toString(), '')
        return res.json(rtaReturn)

    }
}



const PutValidaDataId = async (req = request, res = response) => {
    try {
        //const { coleccion } = req.body;
        const { idValidacion } = req.params;
        const { coleccion, _id, estado, resultado, camposNotificaSocket, esquemaSocketNotifica } = req.body;
        const frontendVersion = req.headers['frontend-version']
        let rtaValor = null

        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviada', '')
            return res.json(rtaReturn)
        }
        if (!_id) {
            res.status(400);
            let rtaReturn = await armaReturn(400, '_id no enviada', '')
            return res.json(rtaReturn)
        }
        // verifica si el estado esta en 'A' aprobado , trata de actualizar la data solicitada
        if (estado === 'A') {
            //++++++++++++++++++++++++++++++++++++++++++++++++++++++++
            // busca el registro de validacion para ser actualizado
            const rtaGetColeccionValidaDataIdValidacion = await getColeccionValidaDataIdValidacion(coleccion, _id, idValidacion, req.body.sesionToken.urlMongo);
            if (!rtaGetColeccionValidaDataIdValidacion) {
                res.status(400);
                let rtaReturn = await armaReturn(410, 'el idValidacion enviado es inexistente', '')
                return res.json(rtaReturn)
            }
            const data = rtaGetColeccionValidaDataIdValidacion[0].data;
            req.body.bodyDataPut = data
            const creadoEl = await getCreadoEl();
            // itera la data para hacer el put
            for (const itemMongo of data.set) {
                const rtaPutColeccion = await putColeccion(coleccion, _id, "set", itemMongo, creadoEl, req.body.sesionToken.urlMongo, req.body.sesionLog, rtaGetColeccionValidaDataIdValidacion[0].body, frontendVersion);
                if (!rtaPutColeccion || rtaPutColeccion.error) {
                    res.status(500);
                    let rtaReturn = await armaReturn(512, rtaPutColeccion?.msj ?? 'Coleccion no actualizada, ocurrio un error al actualizar.', '')
                    return res.json(rtaReturn)
                }
                rtaValor = rtaPutColeccion.data
            }

            for (const itemMongo of data.push) {
                const rtaPutColeccion = await putColeccion(coleccion, _id, "push", itemMongo, creadoEl, req.body.sesionToken.urlMongo, req.body.sesionLog, rtaGetColeccionValidaDataIdValidacion[0].body, frontendVersion);
                if (!rtaPutColeccion || rtaPutColeccion.error) {
                    res.status(500);
                    let rtaReturn = await armaReturn(512, rtaPutColeccion?.msj ?? 'Coleccion no actualizada, ocurrio un error al actualizar.', '')
                    return res.json(rtaReturn)
                }
                rtaValor = rtaPutColeccion.data
            }
        }
        const rtaPutColeccionValidaData = await putColeccionValidaData(coleccion, _id, idValidacion, estado, resultado, req.body.sesionToken.urlMongo);
        if (!rtaPutColeccionValidaData) {
            res.status(500);
            let rtaReturn = await armaReturn(510, 'no se pudo actualizar la data a validar', '')
            return res.json(rtaReturn)
        }

        req.body.frontendVersion = frontendVersion
        //verifica si tiene que ejecutar una funcion luego de post
        if (req.body.esquemaFunction) {
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_SYNC) {
                let rta = await buscaFunciones(req.body.esquemaFunction, ['coleccionPut', _id], req.body)
            }
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_ASYNC) {
                let rta = buscaFunciones(req.body.esquemaFunction, ['coleccionPut', _id], req.body)
            }
        }

        // Logica de notificacion anterior //
        // informa al servidor se socket que se modifico la coleccion
        // Recorro todos los campos camposNotificaSocket y busco en rtaPostColeccion[0]
        //if (rtaValor && Array.isArray(rtaValor) && rtaValor.length > 0 && camposNotificaSocket && Array.isArray(camposNotificaSocket)) {
        //    camposNotificaSocket.forEach((campo) => {
        //        const valor = _.get(rtaValor[0], campo)
        //        if (typeof valor != 'undefined' && valor != null) {
        //            SocketConexion.notificaColeccionV1('notifica',coleccion,valor, rtaValor[0]._id)
        //        }
        //    });    
        //}
        // Fin Logica de notificacion anterior //

        // Analiza si viene esquemaSocketNotifica con el esquema a notificar en el socket
        if (typeof esquemaSocketNotifica == 'object' && Object.keys(esquemaSocketNotifica).length > 0 &&
            rtaValor && Array.isArray(rtaValor) && rtaValor.length > 0) {
            // buscamos en el esquemaSocketNotifica valores comodines para remplazar. Comodin ${valor...}
            const esquemaANotificar = await remplazarValoresComodinesEsquemaSocket(esquemaSocketNotifica, rtaValor[0])
            // Notifica al canal de la coleccion los cambios
            SocketConexion.notificaACanalColeccion(coleccion, esquemaANotificar)
        }





        eliminaCacheKeys({ ids: [_id, idValidacion] })




        //await notificaColeccionV1('notifica',coleccion,_id)
        //SocketConexion.notificaColeccionV1('notifica',coleccion,_id)
        res.status(200);
        let rtaReturn = await armaReturn(200, 'data validada actualizada', { _id })
        return res.json(rtaReturn)
    } catch (error) {

        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


const coleccionPutEstado = async (req = request, res = response) => {
    try {
        const { coleccion, _id, estado, camposNotificaSocket, esquemaSocketNotifica } = req.body;
        let usaSesionMongo = false
        if (req.body.esquemaFunction && req.body.esquemaFunctionType == FUNCTION_TYPE_SYNC) {
            usaSesionMongo = true
        }
        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if (!estado) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'estado no enviado', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'estado no enviado'});
        }

        // analiza data entrante para la coleccion entrante
        const rtaputColeccionEstado = await putColeccionEstado(req.body.sesionToken.urlMongo, coleccion, _id, estado, usaSesionMongo);
        if (!rtaputColeccionEstado) {
            res.status(500);
            let rtaReturn = await armaReturn(510, 'no se pudo actualizar el estado de la coleccion', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:510,msg: 'no se pudo actualizar el estado de la coleccion'});           
        }

        //verifica si tiene que ejecutar una funcion luego de post

        if (req.body.esquemaFunction) {
            let rtaEsquemaFunction = null
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_SYNC) {
                rtaEsquemaFunction = await buscaFunciones(req.body.esquemaFunction, ['coleccionPutEstado', _id, rtaputColeccionEstado[0].dbMongo, rtaputColeccionEstado[0].sessionMongo], req.body)
                if (rtaEsquemaFunction.error) {
                    res.status(400);
                    let rtaReturn = await armaReturn(400, rtaEsquemaFunction.valor, '')
                    return res.json(rtaReturn)
                }
            }
            if (req.body.esquemaFunctionType == FUNCTION_TYPE_ASYNC) {
                rtaEsquemaFunction = buscaFunciones(req.body.esquemaFunction, ['coleccionPutEstado', _id], req.body)
            }

        }
        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', { _id })



        // Logica de notificacion anterior //
        //if (rtaputColeccionEstado && rtaputColeccionEstado.length > 0 ) {
        //    camposNotificaSocket.forEach((campo) => {
        //        const valor = _.get(rtaputColeccionEstado[0], campo)
        //        if (typeof valor != 'undefined' && valor != null) {
        //            SocketConexion.notificaColeccionV1('notifica',coleccion,valor, rtaputColeccionEstado[0]._id)
        //        }
        //    });
        //}
        //SocketConexion.notificaColeccion(coleccion,coleccion,rtaReturn)
        // Fin Logica de notificacion anterior //

        // Analiza si viene esquemaSocketNotifica con el esquema a notificar en el socket
        if (typeof esquemaSocketNotifica == 'object' && Object.keys(esquemaSocketNotifica).length > 0 &&
            rtaputColeccionEstado && rtaputColeccionEstado.length > 0) {
            // buscamos en el esquemaSocketNotifica valores comodines para remplazar. Comodin ${valor...}
            const esquemaANotificar = await remplazarValoresComodinesEsquemaSocket(esquemaSocketNotifica, rtaputColeccionEstado[0])
            // Notifica al canal de la coleccion los cambios
            SocketConexion.notificaACanalColeccion(coleccion, esquemaANotificar)
        }



        eliminaCacheKeys({ ids: [_id], colecciones: [coleccion] })


        return res.json(rtaReturn)

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, `error interno en el servidor, ${error.toString()}`, '')
        return res.json(rtaReturn)
        //res.json({
        //    inStatus:500,
        //    msg: 'error interno en el servidor'
        //});

    }
}

const coleccionDelete = async (req = request, res = response) => {
    try {
        //const rta = await deleteSesionCDM_DB(req.body.appCliente.sesionCdm);

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}



const coleccionGet = async (req = request, res = response) => {
    try {
        //const { coleccion } = req.body;
        const { _id } = req.params;
        const coleccion = req.headers['coleccion'];

        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if (!_id) {
            res.status(400);
            let rtaReturn = await armaReturn(400, '_id no enviado', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'idColeccion no enviada'});
        }
        // verifica que el idColeccion Existe y si existe si esta en estado activo para poder modificarla 
        const rtaGetColeccion = await getColeccion(coleccion, _id, req.body.sesionToken.urlMongo);
        if (!rtaGetColeccion) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:410,msg: 'el idColeccion enviado es inexistente'});           
        }
        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', rtaGetColeccion)

        return res.json(rtaReturn)
        //return res.json({coleccion:rtaGetColeccion});
    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //res.json({
        //    inStatus:500,
        //    msg: 'error interno en el servidor'
        //});

    }
}



const coleccionGetKey = async (req = request, res = response) => {
    try {
        const { consulta, coleccion, ordenar, limit, skip, concatenar } = req.headers
        //const {consulta, coleccion, ordenar, limit, skip, concatenar} = req.body
        //const coleccion = req.headers['coleccion'];
        //const valorKey = req.headers['valorkey'];
        //const valor = req.headers['valor'];
        //const operador = req.headers['operador'];
        //const tipo = req.headers['tipo'];
        //const { coleccion,valorKey,valor } = req.body;
        if (!consulta) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'consulta no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviado', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        // verifica que el idColeccion Existe y si existe si esta en estado activo para poder modificarla 
        const rtaGetColeccion = await getColeccionKey(consulta, coleccion, ordenar, limit, skip, concatenar);

        if (!rtaGetColeccion) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:410,msg: 'data inexistente '});           
        }
        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', rtaGetColeccion)
        return res.json(rtaReturn)
        //return res.json({inStatus:200,data:rtaGetColeccion});
    } catch (error) {

        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}

const coleccionPostKey = async (req = request, res = response) => {

    try {
        const { consulta, coleccion, ordenar, limit, skip, concatenar, sample, hash, project } = req.body

        // Crea el key para luego buscarlo en redis
        let newKeyRedisAdd = await newKeyRedis([consulta, coleccion, ordenar, limit, skip, concatenar, sample, project], req.body.sesionToken.idAppCliente);
        let rtafindRedis = await findRedis(newKeyRedisAdd);


        if (rtafindRedis) {
            // Analiza el hash que envio el cliente para ver si tiene la ultima data
            const rtaAnalizaHash = analizaHashCreadoEl(rtafindRedis, hash)
            if (rtaAnalizaHash) {
                res.status(200);
                let rtaReturn = await armaReturn(200, 'no data', [{ 'total': rtafindRedis[rtafindRedis.length - 1].total }])
                return res.json(rtaReturn)
            }
            const rtaReturn = await armaReturn(200, 'ok', rtafindRedis)
            return res.json(rtaReturn);
        }

        if (!consulta) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'consulta no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviado', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }

        // verifica que el idColeccion Existe y si existe si esta en estado activo para poder modificarla 
        const rtaGetColeccion = await getColeccionKey(consulta, coleccion, ordenar, limit, skip, concatenar, sample, project, req.body.sesionToken.urlMongo);
        if (!rtaGetColeccion) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:410,msg: 'data inexistente '});           
        } else {
            if (rtaGetColeccion[0] == "error") {
                res.status(400);
                let rtaReturn = await armaReturn(400, rtaGetColeccion[1], '')
                return res.json(rtaReturn)

            }
        }

        
        // Solo guarda el cache cuando existen resultados (esto se hace ya que si cambia un valor en la base de datos no se puede eliminar los cache de los valores sin datos)
        if (rtaGetColeccion.length > 0) {
            // Obtiene las colecciones relacionadas a la coleccion
            const coleccionesUsadas = [coleccion]
            if (concatenar) {
                const concatenarJson = JSON.parse(concatenar)
                if (!Array.isArray(concatenarJson)) concatenarJson = [concatenarJson]
                coleccionesUsadas.push(...concatenarJson.map((item) => item.from))
            }
            // Guarda en redis la data obtenida
            putRedis(newKeyRedisAdd, "coleccionPostKey", rtaGetColeccion, coleccionesUsadas); // guarda en redis la data
        }


        // Analiza el hash que envio el cliente para ver si tiene la ultima data
        const rtaAnalizaHash = analizaHashCreadoEl(rtaGetColeccion, hash)
        if (rtaAnalizaHash) {
            res.status(200);
            const rtaReturn = await armaReturn(200, 'no data', [{ 'total': rtaGetColeccion[rtaGetColeccion.length - 1].total }])
            return res.json(rtaReturn)
        }
        const rtaReturn = await armaReturn(200, 'ok', rtaGetColeccion)
        res.status(200);
        return res.json(rtaReturn)

    } catch (error) {
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


const getKeyAdvanced = async (req = request, res = response) => {
    try {
        const { coleccion, operaciones } = req.body
        if (!coleccion || !operaciones) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion o operaciones no enviadas', '')
            return res.json(rtaReturn)
        }
        const result = await getPorGrupos(req.body.sesionToken.urlMongo, coleccion, operaciones)
        if (!result) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
            return res.json(rtaReturn)
        }
        const rtaReturn = await armaReturn(200, 'ok', result)
        res.status(200);
        return res.json(rtaReturn)

    } catch (error) {
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


const coleccionGetValidaDataPendientes = async (req = request, res = response) => {
    try {
        //const { coleccion } = req.body;
        //const { idColeccion } = req.params;
        const coleccion = req.headers['coleccion'];
        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        // verifica que el idColeccion Existe y si existe si esta en estado activo para poder modificarla 
        const rtaGetColeccionValidaDataPendientes = await getColeccionValidaDataPendientes(req.body.sesionToken.urlMongo, coleccion);
        if (!rtaGetColeccionValidaDataPendientes) {
            res.status(500);
            let rtaReturn = await armaReturn(510, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:410,msg: 'coleccion enviado es inexistente'});           
        }

        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', rtaGetColeccionValidaDataPendientes)
        return res.json(rtaReturn)
        //return res.json({coleccion:rtaGetColeccionValidaDataPendientes});
    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //res.json({
        //    inStatus:500,
        //    msg: 'error interno en el servidor'
        //});
    }
}

const coleccionGetValidaData = async (req = request, res = response) => {
    try {
        const { _id } = req.params;
        const coleccion = req.headers['coleccion'];

        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if (!_id) {
            res.status(400);
            let rtaReturn = await armaReturn(400, '_id no enviado', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'idColeccion no enviada'});
        }
        // verifica que el idColeccion Existe y si existe si esta en estado activo para poder modificarla 
        const rtaGetColeccionValidaData = await getColeccionValidaData(req.body.sesionToken.urlMongo, coleccion, _id);
        if (!rtaGetColeccionValidaData) {
            res.status(500);
            let rtaReturn = await armaReturn(510, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:410,msg: 'el idColeccion enviado es inexistente'});           
        }

        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', rtaGetColeccionValidaData)
        return res.json(rtaReturn)
        //return res.json({coleccion:rtaGetColeccionValidaData});
    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //res.json({
        //    inStatus:500,
        //    msg: 'error interno en el servidor'
        //});
    }
}

const coleccionGetValidaDataId = async (req = request, res = response) => {
    try {
        //const { coleccion } = req.body;
        const { idValidacion } = req.params;
        const coleccion = req.headers['coleccion'];
        const _id = req.headers['_id'];


        if (!coleccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'coleccion no enviada', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if (!_id) {
            res.status(400);
            let rtaReturn = await armaReturn(400, '_id no enviado', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'idColeccion no enviada'});
        }
        // verifica que el idColeccion Existe y si existe si esta en estado activo para poder modificarla 
        const rtaGetColeccionValidaDataIdValidacion = await getColeccionValidaDataIdValidacion(req.body.sesionToken.urlMongo, coleccion, _id, idValidacion);
        if (!rtaGetColeccionValidaDataIdValidacion) {
            res.status(500);
            let rtaReturn = await armaReturn(510, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:410,msg: 'el idColeccion enviado es inexistente'});           
        }

        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', rtaGetColeccionValidaDataIdValidacion)
        return res.json(rtaReturn)
        //return res.json({coleccion:rtaGetColeccionValidaDataIdValidacion});
    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(510, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //res.json({
        //    inStatus:500,
        //    msg: 'error interno en el servidor'
        //});
    }
}


const coleccionGetSesionesActivas = async (req = request, res = response) => {
    try {
        let coleccion = req.body.sesionToken.coleccion;
        let _id = req.body.sesionToken._id;

        const rta = await getColeccionGetSesionesActivas(req.body.sesionToken.urlMongo, coleccion, _id);
        if (!rta) {
            res.status(500);
            let rtaReturn = await armaReturn(510, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'error al obtener el scope'});           
        }
        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', rta)
        return res.json(rtaReturn)
        //return res.json({scope:rtaGetScope});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //return res.json({inStatus:500,msg: 'error interno'});           
    }
}

const coleccionCerrarSesion = async (req = request, res = response) => {
    // si se manda en el header la sesion se cierrra esa sesion , si no se cierra la sesion activa que se extrae del token
    try {
        let idSesion = req.body.sesionToken.idSesion;
        if (req.header('idSesion')) {
            idSesion = req.header('idSesion')
        }
        const rta = await deleteColeccionSesionActiva(req.body.sesionToken.urlMongo, idSesion);
        if (!rta) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'error al obtener el scope'});           
        }
        res.status(200);
        let rtaReturn = await armaReturn(200, 'ok', '')
        return res.json(rtaReturn)
        //return res.json({scope:rtaGetScope});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //return res.json({inStatus:500,msg: 'error interno'});           
    }
}


const coleccionGetSesionAppCliente = async (req = request, res = response) => {
    try {
        let coleccion = req.body.sesionToken.coleccion;
        let _id = req.body.sesionToken._id;
        let idAppCliente = null
        if (req.query.idAppCliente) { idAppCliente = req.query.idAppCliente }
        if (req.params.idAppCliente) { idAppCliente = req.params.idAppCliente }

        if (coleccion && _id && idAppCliente) {
            const rta = await getColeccionSesionAppCliente(req.body.sesionToken.urlMongo, coleccion, _id, idAppCliente);
            if (!rta) {
                res.status(500);
                let rtaReturn = await armaReturn(510, 'error interno en el servidor', '')
                return res.json(rtaReturn)
                //return res.json({inStatus:400,msg: 'error al obtener el scope'});           
            }
            res.status(200);
            let rtaReturn = await armaReturn(200, 'ok', rta)
            return res.json(rtaReturn)
            //return res.json({scope:rtaGetScope});

        }
        res.status(400);
        let rtaReturn = await armaReturn(400, 'parametros no enviados', '')
        return res.json(rtaReturn)

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
        //return res.json({inStatus:500,msg: 'error interno'});           
    }

}



const getPerfilColeccion = async (req = request, res = response) => {
    try {

        let idScopeHabilitados;
        let valorInternoScopeHabilitados;
        let valorInternoScopeHabilitadosIndice;
        let scopeHabilitadosRelacion;
        let valorInternoScopeHabilitadosRelacion;
        let scopeHabilitadosEtiqueta;

        if (req.body.sesionToken.idAppCliente !== process.env.idAppClienteLogin) {
            // actualiza el valor del id del usuaior para el codigo
            idScopeHabilitados = req.body.sesionToken.appClienteScopesAutorizados.split(',')
            valorInternoScopeHabilitados = [];
            valorInternoScopeHabilitadosIndice = [];
            scopeHabilitadosRelacion = [];
            valorInternoScopeHabilitadosRelacion = [];
            scopeHabilitadosEtiqueta = [];
            for await (idScope of idScopeHabilitados) {
                const rtaGetScope = await getScope(idScope);
                if (rtaGetScope) {
                    valorInternoScopeHabilitados.push(rtaGetScope[0].valorInterno.split('#')[0])
                    valorInternoScopeHabilitadosIndice.push(rtaGetScope[0].valorInterno.split('#')[1])
                    scopeHabilitadosRelacion.push(rtaGetScope[0].coleccionRelacion)
                    valorInternoScopeHabilitadosRelacion.push(rtaGetScope[0].valorInternoRelacion)
                    scopeHabilitadosEtiqueta.push(rtaGetScope[0].etiqueta)
                }

            }
        }
        const perfilCiudadano = await getColeccion(req.body.sesionToken.coleccion, req.body.sesionToken._id, req.body.sesionToken.urlMongo);

        let perfilCiudadanoRta;
        if (perfilCiudadano) {
            perfilCiudadanoRta = perfilCiudadano[0].data;
            // si la solicitud viene de app Ciudadano Login, debuelve todo el perfil del ciudadano
            if (req.body.sesionToken.idAppCliente !== process.env.idAppClienteLogin) {
                perfilCiudadanoRta = {};
                for (var indice = 0; indice < scopeHabilitadosEtiqueta.length; indice++) {
                    try {
                        if (scopeHabilitadosRelacion[indice] == null) {
                            Object.assign(perfilCiudadanoRta, { [scopeHabilitadosEtiqueta[indice]]: perfilCiudadano[0].data[valorInternoScopeHabilitados[indice]] });
                        } else {
                            let rtaGetColeccionRelacion = null;
                            if (valorInternoScopeHabilitadosIndice[indice] != undefined) {
                                rtaGetColeccionRelacion = await getColeccion(scopeHabilitadosRelacion[indice],
                                    perfilCiudadano[0].data[valorInternoScopeHabilitados[indice]][valorInternoScopeHabilitadosIndice[indice]], req.body.sesionToken.urlMongo);
                            } else {
                                rtaGetColeccionRelacion = await getColeccion(scopeHabilitadosRelacion[indice], perfilCiudadano[0].data[valorInternoScopeHabilitados[indice]], req.body.sesionToken.urlMongo);
                            }
                            let jsonData = {};
                            try {
                                if (rtaGetColeccionRelacion) {
                                    for (var i = 0; i < valorInternoScopeHabilitadosRelacion[indice].length; i++) {
                                        Object.assign(jsonData, { [valorInternoScopeHabilitadosRelacion[indice][i]]: rtaGetColeccionRelacion[0].data[valorInternoScopeHabilitadosRelacion[indice][i]] });
                                    }
                                }

                            } catch (error) {
                            }
                            //delete perfilCiudadano[scope];
                            Object.assign(perfilCiudadanoRta, { [scopeHabilitadosEtiqueta[indice]]: jsonData });
                        }

                    } catch (error) {
                    }

                };
            }
            res.status(200);
            let rtaReturn = await armaReturn(200, 'ok', { id: perfilCiudadano[0]._id, data: perfilCiudadanoRta })
            return res.json(rtaReturn)

            // // recupera los datos de la sesion y los agrega al perfil del ciudadano
            // const rtaGetSesionCDM = await getSesion(req.body.sesionToken.idSesion);
            // if(rtaGetSesionCDM){
            //     Object.assign(perfilCiudadanoRta, {"sesion" : rtaGetSesionCDM});
            //     res.status(200);
            //     let rtaReturn = await armaReturn(200,'ok',{id:perfilCiudadano[0].idColeccion,data: perfilCiudadanoRta})
            //     return res.json(rtaReturn)

            // }

        }
        res.status(400);
        return res.json({ inStatus: 400, msg: 'no se pudo recuperar el perfil del ciudadano' });

    } catch (error) {
        res.status(500);
        return res.json({ inStatus: 500, msg: 'no se pudo recuperar el perfil del ciudadano' });

    }
}



module.exports = {
    coleccionPost,
    coleccionPut,
    coleccionPutEstado,
    coleccionDelete,
    coleccionGet,
    coleccionPostKey,
    coleccionGetKey,
    coleccionGetValidaData,
    coleccionGetValidaDataId,
    coleccionGetValidaDataPendientes,
    PutValidaDataId,
    coleccionGetSesionesActivas,
    coleccionCerrarSesion,
    coleccionGetSesionAppCliente,
    getPerfilColeccion,
    getKeyAdvanced,
}