const _ = require('lodash');
const mongodb = require('../dataBase/conexionMongo');
const { postColeccion, getColeccionKey, putColeccionEstado, putColeccion, getColeccion, findAndUpdate } = require('../dataBase/coleccion');
const { getCreadoEl, replaceAsync, preparaDatosPut, buscaFunciones, validaDataOriginal, remplazarValoresComodinesEsquemaSocket } = require('./funciones');
const { SocketConexion } = require('../helpers/newSocket');
const { eliminaCacheKeys } = require('../dataBase/redisChache');
const COLECCION_ESQUEMAS_COLECCIONES = 'colecciones'; // Coleccion con los esquemas de las colecciones
const COLECCION_PILA_DE_OPERACIONES_ATOMICAS = 'pilaOperacionesAtomicas'; // Coleccion encargada de guardar la pila de operaciones atomicas
const COLECCION_PROCESOS_ATOMICOS = 'procesosAtomicos'; // Coleccion encargada de guardar los procesos atomicos que se deben realizar

const ESTADO_ESPERA = 'W';
const ESTADO_EJECUCION = 'R'
const ESTADO_FINALIZADO = 'F';
const ESTADO_ERROR = 'E';

/**
 * Esta funcion se encarga de guardar la operacion atomica en la base de datos y gestionar las operaciones pendientes
 * @param {Object} {body, id, method}
 * @returns {Object} {ok:Boolean, msj:String, idOperacion:String}
 */
const operacionAtomicaPut = async ({ body, id, metodo }) => {
    try {
        // Primero guarda la operacion a realizar en la base de datos
        const operacion = await guardaOperacionAtomica({ body, id, metodo });
        if (!operacion.ok) return { ok: false, msj: 'Error al guardar la operacion' }
        gestionaOperacionesPendientes({ urlMongo: body.sesionToken.urlMongo }) // Gestiona las operaciones pendientes
        return { ok: true, msj: 'Operacion en proceso', idOperacion: operacion.idOperacion }
    } catch (error) {
        return { ok: false, msj: 'Error al realizar la operacion' }
    }
}


/**
 * Guarda la operacion atomica en la base de datos en estado W (espera), y retorna el id de la operacion
 * @param {Object} {body, id, urlMongo, sesionLog} 
 * @returns {Object} {ok:Boolean, msj:String, idOperacion:String}
 */
const guardaOperacionAtomica = async ({ body, id, metodo }) => {
    try {
        const urlMongo = body.sesionToken.urlMongo;
        const sesionLog = body.sesionLog;
        const creadoEl = await getCreadoEl();
        const data = {
            id: id,
            body: body,
            metodo: metodo,
            resultadoOperacion: {
                ok: false,
                msj: ''
            }
        }

        const rtaPost = await postColeccion(COLECCION_PILA_DE_OPERACIONES_ATOMICAS, data, creadoEl, ESTADO_ESPERA, urlMongo, sesionLog, body, '0.0')

        if (!rtaPost || !rtaPost[0]._id) return { ok: false, msj: 'Error al guardar la operacion', idOperacion: '' }

        return { ok: true, msj: 'Operacion guardada', idOperacion: rtaPost[0]._id }

    } catch (error) {

        return { ok: false, msj: 'Error al guardar la operacion', idOperacion: '' }
    }
}



/**
 * Gestiona las operaciones atomicas
 * @param {Object} {urlMongo} 
 */
const gestionaOperacionesPendientes = async ({ urlMongo }) => {
    try {
        while (true) {
            // Primero consulta si existen operaciones en ejecucion
            const consulta = { estado: ESTADO_EJECUCION }
            const orden = { creadoEl: 1 } // ordena por creadoEl mas antiguo al mas nuevo
            const operacionesEnEjecucion = await getColeccionKey(JSON.stringify(consulta), COLECCION_PILA_DE_OPERACIONES_ATOMICAS, JSON.stringify(orden), 1, 0, null, null, null, urlMongo);
            // Si ya existen operaciones en ejecucion se sale de la funcion
            if (!operacionesEnEjecucion || operacionesEnEjecucion.length > 0) return

            // De lo contrario busca las operaciones en espera
            consulta.estado = ESTADO_ESPERA
            
            // Busca si existe, si el el caso ya la cambia a estado ejecucion y la devuelve la opeacion con el nuevo estado 
            const operacionesEnEspera = await findAndUpdate({
                coleccion: COLECCION_PILA_DE_OPERACIONES_ATOMICAS,
                consulta,
                sort: orden,
                dataToSet: { estado: ESTADO_EJECUCION },
                urlMongo
            })
            
            
            // Si no existen operaciones en espera se sale de la funcion
            if (!operacionesEnEspera || operacionesEnEspera.length === 0) return

            // De lo contrario se debe tomar la operacion y realizarla
            const operacion = operacionesEnEspera[0]
            const idOperacion = operacion._id

            let { body, id: idColeccion, metodo } = operacion.data // Se obtiene el body de la operacion
            
            const sesionLog = body.sesionLog


            // Se ejecuta la operacion
            const {datosDeOperecionDesencadenante, ...rtaOperacion} = await ejecutaOperacion({ body, sesionLog, idColeccion, metodo, urlMongo })

            const idRegistroDesencadenante = datosDeOperecionDesencadenante[0]._id
            const coleccionOperacionDesencadenante = body.coleccion


            // Si la operacion fue exitosa se debe cambiar el estado de la operacion a F (finalizada) de lo contrario se debe cambiar el estado a R (error)
            const nuevoEstado = rtaOperacion.ok ? ESTADO_FINALIZADO : ESTADO_ERROR
            await putColeccionEstado(urlMongo, COLECCION_PILA_DE_OPERACIONES_ATOMICAS, idOperacion, nuevoEstado, false)
            
            // Una vez cambiado de estado cambia el resultado de la operacion
            const creadoEl = await getCreadoEl();

            // Para guardar el resultado de la operacion primero obtengo el objeto del resultado de la operacion desencadenante
            // con eso creo el esquema que va a ser enviado por socket. Este esquema lo debo guardar en "data.resultadoOperacion.data"
            const esquemaANotificarSocket = await obtieneEsquemaSocketAEnviar({coleccion: coleccionOperacionDesencadenante, urlMongo, dataOperacion: datosDeOperecionDesencadenante})
        
            // Agrega el esquema en la propiedad data de rtaOperacion
            rtaOperacion.data = esquemaANotificarSocket
        
            const rtaPilaAtomica = await putColeccion(COLECCION_PILA_DE_OPERACIONES_ATOMICAS, idOperacion, null, { data: { 'data.resultadoOperacion': rtaOperacion, 'data.id':idRegistroDesencadenante } }, creadoEl, urlMongo, sesionLog, {}, null)
            
            // Notifica a la coleccion de pilaAtomica
            notificaAColeccionesAfectadas({
                operaciones:[{
                    coleccion:COLECCION_PILA_DE_OPERACIONES_ATOMICAS,
                    rtaOperacion: rtaPilaAtomica.data
                }],
                urlMongo
            })
        
            
            // Notifica por socket al id de la operacion el esquema de la coleccion desencadenante
            SocketConexion.notificaACanalColeccion(idOperacion, esquemaANotificarSocket)

        }
    } catch (error) {
        console.log("error en gestionaOperacionesPendientes: ", error);
        
        return
    }
}

/**
 * Ejecuta el put o post tradicional y ejecuta las operaciones atomicas de la operacion.
 * Al finalizar la operacion se realiza la notificacion por socket a las colecciones afectadas y se elimina la cache de las colecciones afectadas
 * @param {Object} {body, sesionLog, idColeccion, metodo, urlMongo}
 * @returns {Object} {ok:Boolean, msj:String, idRegistroDesencadenante:String}
 */
const ejecutaOperacion = async ({ body, sesionLog, idColeccion, metodo, urlMongo }) => {
    let mongoClient = {}
    try {
        // Obtiene los datos necesarios para realizar la operacion
        let { coleccion, bodyOriginal, esquemaFunction = null, frontendVersion } = body; // Este es el body enviado al momento de hacer el POST o PUT
        
        // Lo primero es busca el array de operaciones a realizar
        const consulta = JSON.stringify({
            estado: 'A',
            _id: esquemaFunction
        })

        // Busca el esquema con las operaciones atomicas a realizar
        const rtaOperacionesARealizar = await getColeccionKey(consulta, COLECCION_PROCESOS_ATOMICOS, null, 1, 0, null, null, null, urlMongo);        

        if (!rtaOperacionesARealizar || rtaOperacionesARealizar.length === 0 || (typeof rtaOperacionesARealizar[0] == 'string' && rtaOperacionesARealizar[0] == 'error')) return { ok: false, msj: 'No se encontro el esquema de la funcion', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
        let operacionesARealizar = rtaOperacionesARealizar[0].data.operaciones // Array de operaciones a realizar

        // Filtra las operaciones a realizar segun el metodo y el estado A
        operacionesARealizar = operacionesARealizar.filter(op => 
            (op.ejecutaAccionEn.toUpperCase() === metodo.toUpperCase() || op.ejecutaAccionEn.toUpperCase() === "ALL") &&
            op.estado == 'A'
        );

        // Obtenemos una session de mongo para hacer la transaccion
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        const creadoEl = await getCreadoEl();
        const resultadoOperaciones = [] // Array donde se van guardando los resultados de las operaciones
        const datosDeOperacionesRealizadas = [] // Array donde se guardan los datos de las operaciones realizadas
        const operacionesAfterFunction = [] // Array donde se guardan las operaciones de tipo afterFunction, es decir la que seran ejecutadas una vez terminado el commit de la transaccion
        // Realizamos la peticion Original segun el metodo
        switch (metodo) {
            case 'PUT':
                const { bodyDataPut } = body // Obtiene el body del put

                // Antes de continuar valida la data original

                // Primero verifica si el idColeccion existe en la coleccion, si existe obtiene la data actual
                const rtaGetColeccion = await getColeccion(coleccion, idColeccion, urlMongo);
                if (!rtaGetColeccion || rtaGetColeccion.length == 0) {
                    // aborta transaccion y retorna el error
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return { ok: false, msj: 'No existe el registro con ese id', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                }
                const dataOriginal = JSON.parse(body.dataOriginal)

                // Con la data actual, valida si la data original es igual a la data actual
                const validacionDataOriginal = await validaDataOriginal(rtaGetColeccion, bodyDataPut, dataOriginal)
                if (!validacionDataOriginal || validacionDataOriginal.error) {
                    // aborta transaccion y retorna el error
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return { ok: false, msj: validacionDataOriginal.msj, datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                }


                // Preparamos los datos para realizar el put
                const rtaDataPut = await preparaDatosPut(bodyDataPut)

                if (!rtaDataPut.ok || !rtaDataPut.data) {
                    // aborta transaccion y retorna el error
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return { ok: false, msj: 'Error al preparar los datos para el put', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                }

                const { dataSet, dataPush, arrayItems } = rtaDataPut.data // Obtiene los datos a setear y a push para realizar el put tradicional

                // Actualiza los sets
                let rta = null
                if (Object.keys(dataSet).length > 0) {
                    const rtaPutColeccion = await putColeccion(coleccion, idColeccion, "set", { data: dataSet, arrayItems }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
                    if (!rtaPutColeccion || rtaPutColeccion.error) {
                        // aborta transaccion y retorna el error
                        await mongoClient.session.abortTransaction();
                        await mongoClient.session.endSession();
                        return { ok: false, msj: rtaPutColeccion?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar datosSet.', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                    }
                    rta = rtaPutColeccion.data
                }

                // Actualiza los push
                if (Object.keys(dataPush).length > 0) {
                    let rtaPutColeccion = await putColeccion(coleccion, idColeccion, "push", dataPush, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
                    if (!rtaPutColeccion || rtaPutColeccion.error) {
                        // aborta transaccion y retorna el error
                        await mongoClient.session.abortTransaction();
                        await mongoClient.session.endSession();
                        return { ok: false, msj: rtaPutColeccion?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar datosPush.', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                    }
                    rta = rtaPutColeccion.data
                }

                const indiceArrayPut = resultadoOperaciones.push(rta)
                datosDeOperacionesRealizadas.push({ coleccion, operacion: 'PUT', id: idColeccion, rtaOperacion:resultadoOperaciones[indiceArrayPut-1] })


                break;

            case 'POST':
                const { data, estadoInicial } = body
                const rtaDataPost = await postColeccion(coleccion, data, creadoEl, estadoInicial, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                if (!rtaDataPost || !rtaDataPost[0]._id) {
                    // aborta transaccion y retorna el error
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return { ok: false, msj: 'Coleccion no guardada, ocurrio un error al guardar.', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                }
                const indiceArrayPost = resultadoOperaciones.push(rtaDataPost)
                datosDeOperacionesRealizadas.push({ coleccion, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion:resultadoOperaciones[indiceArrayPost-1] })
                break;

            default:
                // aborta transaccion y retorna el error si el metodo no es permitido
                await mongoClient.session.abortTransaction();
                await mongoClient.session.endSession();
                return { ok: false, msj: 'Metodo no permitido', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
        }

        // Si hay operaciones atomicas a realizar se iteran y se realizan. De lo contrario se realiza el commit de la transaccion con la operacion original
        if (operacionesARealizar.length > 0) {
            // Realiza las operaciones atomicas
            for (let i = 0; i < operacionesARealizar.length; i++) {
                let { tipo, bodyOperacion } = operacionesARealizar[i] // Obtiene el tipo de operacion y el body de la operacion

                // Busca los valores comodines en el body y los reemplaza por los valores correspondientes
                bodyOperacion = JSON.parse(bodyOperacion)
                // Si el tipo es get podriamos parsear la consulta y demas parametros para poder cambiar los valores comodines (si es necesario) y despues de remplazar
                // los valores comodines se vuelve a convertir a string (actualmente no se hace)
                bodyOperacion = await remplazaValoresComodines(bodyOperacion, bodyOriginal, resultadoOperaciones)

                if (!bodyOperacion) {
                    // aborta transaccion y retorna el error
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return { ok: false, msj: 'Error al reemplazar los valores comodines', datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                }

                let rta = null
                tipo = tipo.toLowerCase() // Se convierte el tipo a minuscula
                const datosOperacion = {
                    coleccion:'',
                    operacion:'',
                    id:'',
                    rtaOperacion:''
                }
                
                let estadoResultado = ESTADO_FINALIZADO
                switch (tipo) {
                    case 'get':
                        rta = await getColeccionKey(bodyOperacion.consulta, bodyOperacion.coleccion, bodyOperacion.ordenar, bodyOperacion.limit, bodyOperacion.skip, bodyOperacion.concatenar, bodyOperacion.sample, bodyOperacion.project, urlMongo, mongoClient);
                        if ((rta && rta.length == 0) || (rta && typeof rta[0] == 'string' && rta[0] == 'error')) estadoResultado = ESTADO_ERROR
                        datosOperacion.coleccion = bodyOperacion.coleccion
                        datosOperacion.operacion = 'GET'
                        datosOperacion.id = ''
                        break;
                    case 'put':
                        rta = await putColeccion(bodyOperacion.coleccion, bodyOperacion.idColeccion, null, { data: bodyOperacion.data }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                        if (rta && rta.error) estadoResultado = ESTADO_ERROR
                        if (rta && !rta.error) rta = rta.data
                        datosOperacion.coleccion = bodyOperacion.coleccion
                        datosOperacion.operacion = 'PUT'
                        datosOperacion.id = bodyOperacion.idColeccion
                        break;
                    case 'post':
                        rta = await postColeccion(bodyOperacion.coleccion, bodyOperacion.data, creadoEl, bodyOperacion.estadoInicial, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                        if (!rta || !rta[0]._id) estadoResultado = ESTADO_ERROR
                        datosOperacion.coleccion = bodyOperacion.coleccion
                        datosOperacion.operacion = 'POST'
                        datosOperacion.id = ''
                        break;
                    case 'putarray':
                    case 'postarray':
                        rta = await operacionArray({ bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, tipo, mongoClient });
                        datosDeOperacionesRealizadas.push(...rta.datosDeOperacionesRealizadas)
                        rta = rta.rta
                        if (!rta) estadoResultado = ESTADO_ERROR
                        break;
                    case 'funcion':
                        const parametros = {
                            bodyOperacion,
                            bodyOriginal,
                            resultadoOperaciones,
                            creadoEl,
                            urlMongo,
                            sesionLog,
                            body,
                            metodo,
                            mongoClient
                        }
                        rta = await buscaFunciones(bodyOperacion.esquemaFunction, [parametros], null)
                        if (!rta || rta.error) estadoResultado = ESTADO_ERROR
                        if (rta && !rta.error) {
                            rta = rta.valor
                            datosDeOperacionesRealizadas.push(...rta.datosDeOperacionesRealizadas)
                        } 
                        break;
                    case 'afterfunction': // Son funciones que se ejecutan despues de realizar las operaciones y hacer el commit
                        operacionesAfterFunction.push(bodyOperacion) // Guarda la operacion para ejecutarla despues de hacer el commit
                        continue // Continua con la siguiente operacion
                    default:
                        break;
                }
                if (estadoResultado == ESTADO_ERROR) {
                    // aborta transaccion y retorna el error
                    await mongoClient.session.abortTransaction();
                    await mongoClient.session.endSession();
                    return { ok: false, msj: `Error al realizar la operacion: ${i}. Respuesta:${JSON.stringify(rta)}`, datosDeOperecionDesencadenante: [{_id:idColeccion}] }
                }
                const indicePush = resultadoOperaciones.push(rta) // Guarda el resultado de la operacion
                // Guarda los datos de la operacion realizada. 
                //Si es (funcion, putarray, postarray ) no guarda el resultado de la operacion ya se guarda despues de ejecutar funcion
                if (tipo != 'funcion' || tipo != 'putarray' || tipo != 'postarray') {
                    datosOperacion.rtaOperacion = resultadoOperaciones[indicePush-1]
                    datosDeOperacionesRealizadas.push(datosOperacion)    
                }
                
            }
        }

        // Si todo fue exitoso, se realiza el commit de la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();


        // Si se realizo de manera correcta el commit de la operacion, recorre las operaciones de tipo afterFunction y las ejecuta
        for (let i = 0; i < operacionesAfterFunction.length; i++) {            
            // Se arma el objeto de parametros para la funcion y la ejecuta
            const bodyOperacion = operacionesAfterFunction[i] // Obtiene el el body de la operacion
            const parametros = {
                bodyOperacion,
                bodyOriginal,
                resultadoOperaciones,
                creadoEl,
                urlMongo,
                sesionLog,
                body,
                metodo,
                mongoClient
            }
            buscaFunciones(bodyOperacion.esquemaFunction, [parametros], null)
        }


        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({operaciones:datosDeOperacionesRealizadas})

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({operaciones:datosDeOperacionesRealizadas, urlMongo})

        // Manda que la operacion se completo de forma exitosa y obtiene el id del registro desencadenante (POST o PUT)
        return { ok: true, msj: 'Operacion exitosa', datosDeOperecionDesencadenante: datosDeOperacionesRealizadas[0].rtaOperacion }
    } catch (error) {
        console.log(error);
        
        if (mongoClient.session) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
        }
        return { ok: false, msj: `Error interno inesperado al actualizar: ${error}`, datosDeOperecionDesencadenante: [{_id:idColeccion}] }
    }
}


/**
 * Esta funcion esta encargada de buscar en el objeto algun valor comodin que sean con #body..# o #operaciones..# y reemplazarlo por el valor correspondiente
 * @param {Object} obj Objeto a recorrer
 * @param {Object} bodyConsulta Objeto que contiene la data original del body
 * @param {Array} resultadoOperaciones Array que contiene los resultados de las operaciones realizadas
 */
async function remplazaValoresComodines(obj, bodyConsulta, resultadoOperaciones, itemArray = null) {
    try {
        // Creamos una copia profunda del objeto original para no modificarlo
        let copiaObj = JSON.parse(JSON.stringify(obj));

        // Recorremos la copia del objeto en busca de valores comodines
        for (let key in copiaObj) {
            if (copiaObj.hasOwnProperty(key)) {
                let value = copiaObj[key];
                // Si el valor es un objeto, llamamos recursivamente a la función
                if (typeof value === 'object' && value !== null) {
                    const rta = await remplazaValoresComodines(value, bodyConsulta, resultadoOperaciones, itemArray);
                    //if ( value == null || typeof value == 'undefined')
                    if (rta == null || typeof rta == 'undefined') throw new Error(`No se encontró el valor para reemplazar`);
                    // Remplazamos el valor en la copia del objeto
                    copiaObj[key] = rta
                }
                // Si es un string, verificamos si contiene $body o $operaciones
                else if (typeof value === 'string') {
                    // Expresión regular para buscar los valores comodines, si viene un itemArray busca únicamente #itemArray..# y se reemplaza
                    // por los valores correspondientes en el objeto
                    const regex = itemArray ? /#(itemArray)(.*?)#/ : /#(body|operaciones)(.*?)#/;
                    const data = { body: bodyConsulta, operaciones: resultadoOperaciones, itemArray: itemArray }; // Objeto con los datos disponibles para reemplazar
                    // Verificar si todo el valor coincide con la expresión regular
                    const match = value.match(regex);
                    // Si el valor coincide con la expresión regular de forma completa (es decir, no hay nada más en el valor) reemplazamos el valor por el 
                    // valor correspondiente en el objeto con su tipo de dato
                    if (match && match[0] === value) {
                        const [_match, p1, p2] = match;
                        let obj = data[p1]; // Obtenemos el objeto correspondiente de donde tenemos que sacar el valor

                        let path = p2.trim(); // Obtenemos la ruta del valor que queremos obtener
                        if (path.startsWith('.')) path = path.substring(1); // Si la ruta empieza con un punto, lo eliminamos para que la ruta sea correcta

                        const val = await _.get(obj, path, undefined); // Obtenemos el valor de la ruta
                        if (val === undefined) throw new Error(`No se encontró el valor para la ruta ${path}`);
                        value = val;
                    } else {
                        // Si el valor no coincide con la expresión regular de forma completa, reemplazamos los valores comodines por los valores correspondientes
                        // y lo dejamos de tipo string esto sirve por ejemplo para la consulta del getKey (ya que es un JSON)
                        value = await replaceAsync(value, regex, async (match, p1, p2) => {
                            let obj = data[p1]; // Obtenemos el objeto correspondiente de donde tenemos que sacar el valor

                            let path = p2.trim();
                            if (path.startsWith('.')) path = path.substring(1);

                            const val = await _.get(obj, path, undefined); // Obtenemos el valor de la ruta
                            if (val === undefined) throw new Error(`No se encontró el valor para la ruta ${path}`);

                            return val
                        })
                    }
                    if (value == null || typeof value == 'undefined') throw new Error(`No se encontró el valor para reemplazar`);
                    // Remplazamos el valor en la copia del objeto
                    copiaObj[key] = value;
                }
            }
        }
        return copiaObj; // Devolvemos la copia del objeto actualizada
    } catch (error) {
        console.log(error);
        return null; // Si ocurre un error inesperado, devolvemos null
    }
}




/**
 * Funcion que realiza operaciones de tipo putArray o postArray
 * @param {Object} {bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, tipo, mongoClient}
 * @returns {Promise<Array | null>} Array con los resultados de las operaciones o null si ocurre un error
 */
const operacionArray = async ({ bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, tipo, mongoClient }) => {
    try {
        let rta = null
        const arrayRtaItems = [] // Array donde se guardan los resultados de los items
        const arrayAIterar = bodyOperacion.arrayAIterar // Obtiene el array a iterar
        const datosDeOperacionesRealizadas = [] // Array donde se guardan los datos de las operaciones realizadas

        // Recorre el array de items a iterar        
        for (let i = 0; i < arrayAIterar.length; i++) {
            const itemArray = arrayAIterar[i];  // Obtiene el item a iterar
            // Remplaza los valores comodines #itemArray..# en el body de la operacion
            const bodyItemOperacion = await remplazaValoresComodines(bodyOperacion, bodyOriginal, resultadoOperaciones, itemArray)
            // Realiza la operacion correspondiente segun el tipo
            switch (tipo) {
                case 'putarray':
                    rta = await putColeccion(bodyItemOperacion.coleccion, bodyItemOperacion.idColeccion, null, { data: bodyItemOperacion.data }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                    if (rta && rta.error || !rta) rta = null
                    if (rta && !rta.error) rta = rta.data
                    datosDeOperacionesRealizadas.push(
                        {
                            coleccion: bodyItemOperacion.coleccion,
                            operacion: 'PUT', 
                            id: bodyItemOperacion.idColeccion, 
                            rtaOperacion: rta 
                        }
                    )
                    break;
                case 'postarray':
                    rta = await postColeccion(bodyItemOperacion.coleccion, bodyItemOperacion.data, creadoEl, bodyItemOperacion.estadoInicial, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                    if (!rta || !rta[0]._id) rta = null
                    datosDeOperacionesRealizadas.push(
                        {
                            coleccion: bodyItemOperacion.coleccion,
                            operacion: 'POST', 
                            id: '', 
                            rtaOperacion: rta 
                        }
                    )
                    break;
                default:
                    rta = null // Si no es un tipo permitido se aborta la transaccion
                    break;
            }

            // Si ocurre un error en alguna de las operaciones se aborta la transaccion
            if (!rta) {
                rta = null
                break
            }
            // Si todo fue exitoso se guarda el item
            rta = rta
            arrayRtaItems.push(rta)

        }
        if (rta) rta = arrayRtaItems // Si todo fue exitoso, se guarda el array de items
        return {rta, datosDeOperacionesRealizadas}

    } catch (error) {
        return null
    }
}



/**
 * Notifica por socket a las colecciones afectadas de la operacion atomica.
 * Una vez que se realiza la operacion se debe notificar por socket a los usuarios los cambios en todas las colecciones.
 * Se busca en mongo el esquema de la coleccion y se obtiene el esquema de notificacion.
 * @param {Object} {operaciones, urlMongo} {}
 * @returns {Promise<void>}
 */
const notificaAColeccionesAfectadas = async ({ operaciones, urlMongo }) => {
    try {
        // Recorre las colecciones afectadas
        for (let i = 0; i < operaciones.length; i++) {

            const { coleccion, rtaOperacion } = operaciones[i];

            // Obtenemos el esquema de notificacion para enviar por socket
            const esquemaANotificar = await obtieneEsquemaSocketAEnviar({coleccion: coleccion, urlMongo, dataOperacion: rtaOperacion})

            // Notifica al canal de la coleccion los cambios
            SocketConexion.notificaACanalColeccion(coleccion, esquemaANotificar)
        }

    } catch (error) {
        console.log('error en notificaAColeccionesAfectadas: ', error);
        return
    }

}


/**
 * Obtiene el esquema de notificacion y remplaza los valores comodines por los valores correspondientes
 * @param {String} coleccion Coleccion a notificar
 * @param {String} urlMongo Url de la base de datos
 * @param {Array} dataOperacion Datos de la operacion (se usara la posicion 0)
 * @returns {Object} Esquema de notificacion con los valores comodines remplazados
 */
const obtieneEsquemaSocketAEnviar = async ({ coleccion, urlMongo, dataOperacion }) => {
    try {
        // Obtenemos el esquema de la coleccion
        const consulta = {
            'data.coleccion': coleccion
        }

        const rtaColeccion = await getColeccionKey(JSON.stringify(consulta), COLECCION_ESQUEMAS_COLECCIONES, null, 1, 0, null, null, null, urlMongo);

        if (!rtaColeccion || rtaColeccion.length === 0) return null

        // Obtenemos el esquema
        const esquemaColeccion = JSON.parse(rtaColeccion[0].data.esquema)

        const esquemaSocketNotifica = esquemaColeccion.socket // Obtiene el esquema de notificacion

        // Si no existe el esquema de notificacion o no es un objeto o no tiene keys se salta la iteracion
        if (!esquemaSocketNotifica || typeof esquemaSocketNotifica != 'object' ||
            Object.keys(esquemaSocketNotifica).length == 0
        ) return null

        const esquemaANotificar = await remplazarValoresComodinesEsquemaSocket(esquemaSocketNotifica, dataOperacion[0])
        return esquemaANotificar

    } catch (error) {
        console.log('error en obtieneEsquemaSocketAEnviar: ', error);
        return null
    }

}



/**
 * Elimina la cache de las colecciones afectadas por la operacion atomica
 * @param {Array<{}>} {operaciones} {coleccion, operacion, id}[]
 * @returns {Promise<void>}
 */
const eliminaCacheAColeccionesAfectadas = async({operaciones}) => {
    try {

        const cacheColeccionesAEliminar = new Set()
        const cacheRegistrosAEliminar = new Set()

        for (let i = 0; i < operaciones.length; i++) {
            const {coleccion, operacion, id} = operaciones[i];
            if (operacion.toUpperCase() == 'PUT') {
                cacheRegistrosAEliminar.add(id)
                continue
            }
            cacheColeccionesAEliminar.add(coleccion)
        }

        // Elimina la cache de las colecciones
        eliminaCacheKeys({ colecciones: Array.from(cacheColeccionesAEliminar), ids: Array.from(cacheRegistrosAEliminar) })

    } catch (error) {
        console.log('error en eliminaCacheAColeccionesAfectadas: ', error);
        return
    }
}

module.exports = {
    operacionAtomicaPut,
    notificaAColeccionesAfectadas,
    eliminaCacheAColeccionesAfectadas
}