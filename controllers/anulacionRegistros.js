// Controller encargado de anulacion de registos
const { armaReturn, getCreadoEl } = require("../helpers/funciones");
const { postColeccion, getColeccionKey, putColeccion } = require('../dataBase/coleccion');
const getFechaServer = require('../funciones/obtieneFechaServer').function;
const mongodb = require('../dataBase/conexionMongo')
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");

const ESTADOS = {
    APROBADO: 'A',
    PREAPROBADO: 'E',
    BLOQUEADO: 'B'
}
const COLECCIONES = {
    COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR: 'usuarioAdministracion',
    COLECCION_AUDITORIA: 'historialAuditoria',
    USUARIO: 'usuario',
    PLANTA_PROCESAMIENTO: 'plantaProcesamiento',
    PARTIDA_INMOBILIARIA: 'partidaInmobiliaria',
    DEPOSITO: 'deposito',
    INFORME_AUDITORIAS: 'informeAuditorias',
    NUEVO_CONTRIBUYENTE_ATM: 'nuevoContribuyenteATM'
}

const MOTIVO_ANULACION = "Anulación del registro por parte del usuario";
const ESTADO_INICIAL_COLECCION_AUDITORIA = 'A';


/**
 * Funcion encargada de agregar la respuesta del usuario en la auditoria y cambiar el estado del registro auditado
 * @param {string} idHistorialAuditoria - id del historial de auditoria
 * @param {string} respuestaUsuario - respuesta del usuario
 * @param {object} sesionLog - sesion del usuario
 * @param {string} urlMongo - url de la base de datos
 * @param {object} mongoClient - cliente de mongo
 * @param {string} idUser - id del usuario
 * @param {object} bodyOriginal - body original de la peticion
 * @param {string} frontendVersion - version del frontend
 * @return {Promise<object>} - objeto con el resultado de la operacion
 */
const validarEntrada = (idRegistroAAnular, observacionUsuario) => {
    if (typeof idRegistroAAnular !== 'string' || typeof observacionUsuario !== 'string') {
        return { valido: false, mensaje: 'Los parámetros deben ser strings' };
    }
    // Valida la cantidad de caracteres de la observación del usuario
    if (observacionUsuario.length > 500) {
        return { valido: false, mensaje: 'La observación es demasiado larga' };
    }
    return { valido: true };
};

/**
 * Función encargada de anular un registro cambiando su estado a bloqueado y creando un historial de auditoría
 * @param {string} idRegistroAAnular - ID del registro que se va a anular
 * @param {string} observacionUsuario - Observaciones del usuario que anula el registro
 * @param {object} sesionLog - Sesión del usuario que realiza la operación
 * @param {string} urlMongo - URL de la base de datos MongoDB
 * @param {object} mongoClient - Cliente de conexión a MongoDB con sesión de transacción
 * @param {string} idUser - ID del usuario que está anulando el registro
 * @param {object} bodyOriginal - Cuerpo original de la petición HTTP
 * @param {string} frontendVersion - Versión del frontend que realiza la petición
 * @param {string} [coleccionDeRegistroAANular=COLECCIONES.PARTIDA_INMOBILIARIA] - Nombre de la colección donde está el registro a anular
 * @returns {Promise<object>} Objeto con el resultado de la operación: {ok: boolean, msj: string, datosDeOperacionesRealizadas?: array}
 */
const anulaRegistro = async ({ idRegistroAAnular, observacionUsuario, sesionLog, urlMongo, mongoClient, idUser, bodyOriginal, frontendVersion, coleccionDeRegistroAANular = COLECCIONES.PARTIDA_INMOBILIARIA }) => {
    try {
        // Validar entrada
        const validacion = validarEntrada(idRegistroAAnular, observacionUsuario, idUser);
        if (!validacion.valido) {
            return {
                ok: false,
                msj: validacion.mensaje,
            };
        }

        let creadoEl = await getCreadoEl();
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Primero buscamos el registro que se busca auditar, si este esta en estado bloqueado
        // y si data.IdUsuario es el mismo que el id del usuario del token
        let consultaGet = {
            _id: idRegistroAAnular, 
            estado: { $in: [ESTADOS.APROBADO, ESTADOS.PREAPROBADO] }, 
            'data.idUsuario': idUser
        }

        let registroAAnular = await getColeccionKey(JSON.stringify(consultaGet), coleccionDeRegistroAANular, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra el registro se retorna error
        if ((registroAAnular && registroAAnular.length == 0) || (registroAAnular && typeof registroAAnular[0] == 'string' && registroAAnular[0] == 'error')) {
            return {
                ok: false,
                msj: `No se encontro el registro a anular.`,
            }
        }

        // Obtenemos la fecha
        const fechaAlta = await getFechaServer();
        if (fechaAlta.error) {
            return {
                ok: false,
                msj: `Error al obtener la fecha del servidor.`,
            }
        }

        // Una vez que tengamos el registro a anular, debemos crear un historial de auditoria con el estado de anulado
        const dataColeccionAuditoria = {
            coleccionAuditoria: coleccionDeRegistroAANular,
            idRegistro: idRegistroAAnular,
            fecha: fechaAlta.valor,
            estadoAuditoria: ESTADOS.BLOQUEADO,
            responsable: '', // Este campo se deja vacio ya que no hay un auditor responsable de la anulacion
            motivo: MOTIVO_ANULACION, 
            observaciones: observacionUsuario, // Observaciones del usuario que anula el registro
            idUsuario: idUser,
        }
        const rtaDataPost = await postColeccion(COLECCIONES.COLECCION_AUDITORIA, dataColeccionAuditoria, creadoEl, ESTADO_INICIAL_COLECCION_AUDITORIA, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        // Si no puede guardar la coleccion se retorna error
        if (!rtaDataPost || !rtaDataPost[0]._id) return { ok: false, msj: `Ocurrio un error interno al guardar la coleccion auditoria` }
        datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.COLECCION_AUDITORIA, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })


        // Luego debemos pasar el registro que se esta auditando a un estado X
        const dataToUpdate = { 'estado': ESTADOS.BLOQUEADO }
        rtaPut = await putColeccion(coleccionDeRegistroAANular, idRegistroAAnular, null, { data: dataToUpdate }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) {
            return {
                ok: false,
                msj: `No se pudo actualizar el estado del registro`,
            }
        }
        datosDeOperacionesRealizadas.push({
            coleccion: coleccionDeRegistroAANular,
            operacion: 'PUT',
            id: idRegistroAAnular,
            rtaOperacion: rtaPut.data
        })

        return {
            ok: true,
            msj: 'ok',
            datosDeOperacionesRealizadas
        }

    } catch (error) {
        console.log('Error en agregaComentarioYCambiaEstadoRegistro: ', error);
        return {
            ok: false,
            msj: `Error interno en el servidor`,
        }
    }
}

// Controller encargado de la anulacion de un registro
const anulaRegistroController = async (req, res) => {
    let mongoClient = {}
    try {
        const { idRegistroAAnular, observacionUsuario, sesionLog, sesionToken } = req.body;
        if (!idRegistroAAnular || !observacionUsuario || !sesionLog || !sesionToken) {
            res.status(400)
            return res.json(await armaReturn(400, 'Faltan datos para realizar la operacion.', ''))
        }

        // Validaciones adicionales de entrada
        if (typeof idRegistroAAnular !== 'string' || typeof observacionUsuario !== 'string') {
            res.status(400)
            return res.json(await armaReturn(400, 'Tipos de datos inválidos.', ''))
        }


        // Obtengo el id del usuario el cual esta anulando el registro
        const idUser = sesionLog._id
        const urlMongo = sesionToken.urlMongo


        // Crea una session de mongo y ejecuta el proceso atomico
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { level: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });


        // Llamamos a la funcion encargada de anular el registro y crear el historial de auditoria
        const rta = await anulaRegistro({
            idRegistroAAnular,
            observacionUsuario,
            sesionLog,
            urlMongo,
            mongoClient,
            idUser,
            bodyOriginal: req.body.bodyOriginal,
            frontendVersion: req.body.frontendVersion,
        })

        if (!rta.ok) {
            await mongoClient.session.abortTransaction();
            mongoClient.session.endSession();
            res.status(400)
            return res.json(await armaReturn(400, rta.msj, ''))
        }

        // Luego hacemos un commit de la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();
        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: rta.datosDeOperacionesRealizadas })
        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: rta.datosDeOperacionesRealizadas, urlMongo })

        res.status(200)
        const rtaReturn = await armaReturn(200, 'Registro anulado correctamente', '')
        return res.json(rtaReturn)

    } catch (error) {
        console.log('Error en agregaRespuestaAuditoria: ', error);
        await mongoClient.session.abortTransaction();
        mongoClient.session.endSession();
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


module.exports = { anulaRegistroController };