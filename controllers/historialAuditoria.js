// Controller encargado de Realizar la auditoria de diferentes registros
const { armaReturn, getCreadoEl } = require("../helpers/funciones");
const mongodb = require('../dataBase/conexionMongo')
const { postColeccion, getColeccionKey, putColeccion } = require('../dataBase/coleccion');
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");
const { sendEmailValidaCorreo } = require("./enviaEmailValidacion");
const { sendEmailAuditoria } = require("../funciones/enviaEmailAuditoria");
const { contribuyenteNuevo } = require("./trazabilidadym");
const { cargaActividadesEnATM } = require("./registroUsuario");
const { generaCSVInforme } = require("../funciones/generaPdfInformeAuditoria");
const { isAppClienteTest } = require("../funciones/determinaAppClienteTest");


let objectID = require('mongodb').ObjectId;

const ESTADOS_AUDITORIA = {
    PENDIENTE: 'P',
    BLOQUEADO: 'B',
    APROBADO: 'A',
    REVISION: 'R',
    PREAPROBADO: 'E',
    SUPERVISION: 'S',
    AREVISION: 'X'
}

const CAMPO_ID_USUARIO_AUDITOR = 'data.idUsuarioAuditoria'

const CAMPO_POR_DEFECTO_ID_USUARIO_AUDITOR = '#SA#'

const ESTADO_INICIAL_COLECCION_AUDITORIA = 'A'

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

const GRUPOS_AUDITORIA = {
    PENDIENTES: 'pendientes',
    BLOQUEADOS: 'bloqueados',
    MIS_AUDITORIAS: 'misAuditorias'
}

const MOTIVO_CANCELACION_AUDITORIA = "Cancelacion de auditoria por parte del auditor"

const MOTIVO_RESPUESTA_AUDITORIA = "Respuesta de auditoria por parte del usuario"

const COLECCIONES_PARA_AUDITAR = [COLECCIONES.PLANTA_PROCESAMIENTO, COLECCIONES.PARTIDA_INMOBILIARIA, COLECCIONES.DEPOSITO, COLECCIONES.USUARIO]

const CAMPOS_USUARIO_CON_RELACION = {
    tipoDocumento: {
        coleccion: 'tipoDocumento',
        campoConRelacion: (dataUsuario) => dataUsuario.data.idTipoDocumento,
        campoAExtraer: (dataMongo) => dataMongo.data.codigoATM,
    },
    codProvincia: {
        coleccion: 'provincia',
        campoConRelacion: (dataUsuario) => dataUsuario.data.direccion.idProvincia,
        campoAExtraer: (dataMongo) => dataMongo.data.codigoProvinciaATM,
    },
    codDepartamento: {
        coleccion: 'departamento',
        campoConRelacion: (dataUsuario) => dataUsuario.data.direccion.idDepartamento,
        campoAExtraer: (dataMongo) => dataMongo.data.codigoDepartamentoATM,
    },
    codLocalidad: {
        coleccion: 'localidad',
        campoConRelacion: (dataUsuario) => dataUsuario.data.direccion.idLocalidad,
        campoAExtraer: (dataMongo) => dataMongo.data.codigoLocalidadATM,
    }

}


function parseSafeInt(value) {
    const parsed = parseInt(value, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
}

const armaEsquemaDatosAtm = async ({ dataUsuario, urlMongo, mongoClient }) => {
    try {
        const dataToSendATM = {
            'cuit': dataUsuario.data.cuit,
            'denominacion': dataUsuario.data.denominacion,
            'tipoDomicilio': "1", // Tipo Fiscal
            'numeroDocumento': `${dataUsuario.data.nroDocumento}`,
            'codPostal': dataUsuario.data.direccion.codigoPostal,
            'domCalle': dataUsuario.data.direccion.calle,
            'domNumero': parseSafeInt(dataUsuario.data.direccion.numero),
            'email': dataUsuario.data.email,
            'telefono': dataUsuario.data.telefono,
        }

        const keysACargar = Object.keys(CAMPOS_USUARIO_CON_RELACION)

        for (let i = 0; i < keysACargar.length; i++) {
            const keyACargar = keysACargar[i];
            const { coleccion, campoConRelacion, campoAExtraer } = CAMPOS_USUARIO_CON_RELACION[keyACargar]
            // Buscamos el campo con relacion
            const consultaGet = { _id: campoConRelacion(dataUsuario) }
            let dataMongo = await getColeccionKey(JSON.stringify(consultaGet), coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
            // Si no se encuentra el registro se retorna error
            if ((dataMongo && dataMongo.length == 0) || (dataMongo && typeof dataMongo[0] == 'string' && dataMongo[0] == 'error')) {
                return {
                    ok: false,
                    data: null,
                    msj: `Error al obtener el campo a cargar ${keyACargar} del usuario para cargarlo en ATM`
                }
            }
            dataMongo = dataMongo[0] // Registro a auditar
            // Obtenemos el campo a cargar
            const campoAExtraerData = campoAExtraer(dataMongo)
            // Si el campo no existe se retorna error
            if (!campoAExtraerData) {
                return {
                    ok: false,
                    data: null,
                    msj: `Error al obtener el campo a cargar ${keyACargar} del usuario para cargarlo en ATM`
                }
            }

            // Si el campo existe lo cargamos en el objeto
            dataToSendATM[keyACargar] = campoAExtraerData
        }


        return {
            ok: true,
            data: dataToSendATM,
            msj: 'ok'
        }

    } catch (error) {
        console.log('Error en armaEsquemaDatosAtm: ', error);
        return {
            ok: false,
            data: null,
            msj: 'Error al armar el esquema de datos para ATM'
        }
    }
}



/**
 * Funcion encargada de crear o actualizar el informe de auditoria
 * @param {registroEnAudicion}
 */
const creaOActualizaInformeAuditoria = async ({ registroEnAudicion, coleccionAuditoria, idAuditor, fechaAuditoria, estadoFinAuditoria = null, creadoEl, body, urlMongo, mongoClient }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Primero obtenemos el id del registro a auditar
        const idRegistroAAuditar = registroEnAudicion._id.toString() // id del registro a auditar

        // Luego validamos si tenemos un estadoFinAuditoria, esto determinara si debemos hacer un put o un post
        if (estadoFinAuditoria != null && typeof estadoFinAuditoria != 'undefined') {
            // Si ya tenemos un estadoFinAuditoria, significa que debemos hacer un put, para ello buscamos en la coleccion de informeAuditorias
            // El ultimo registro que tenga el idAuditor y el idRegistroAAuditar
            const consulta = {
                $and: [
                    { 'data.idAuditor': idAuditor },
                    { 'data.idRegistro': idRegistroAAuditar }
                ]
            }
            const ordenar = { 'creadoEl': -1 } // Ordenamos por creadoEl descendente

            let registroInforme = await getColeccionKey(JSON.stringify(consulta), COLECCIONES.INFORME_AUDITORIAS, JSON.stringify(ordenar), 1, null, null, null, null, urlMongo, mongoClient);
            // Si no se encuentra el registro se retorna error
            if ((registroInforme && registroInforme.length == 0) || (registroInforme && typeof registroInforme[0] == 'string' && registroInforme[0] == 'error')) {
                return {
                    ok: false,
                    data: null,
                    msj: `Error al buscar el informe de auditoria`
                }
            }
            // Obtenemos el id del registro de informe auditoria
            const { _id: idRegistroInforme } = registroInforme[0] // Registro de informe auditoria

            // Una vez que obtuvimos el registro de informe auditoria, debemos hacer un put para actualizarlo
            // Creamos la data para el informe de auditoria
            const dataToUpdate = {
                'data.estadoFin': estadoFinAuditoria, // Actualizamos el estado Fin
                'data.fechaFin': fechaAuditoria, // Actualizamos la fecha Fin
            }

            const rtaPut = await putColeccion(COLECCIONES.INFORME_AUDITORIAS, idRegistroInforme, null, { data: dataToUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) return { ok: false, data: null, msj: `error al hacer put en ${COLECCIONES.INFORME_AUDITORIAS}, id: ${idRegistroInforme}` }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCIONES.INFORME_AUDITORIAS,
                operacion: 'PUT',
                id: idRegistroInforme,
                rtaOperacion: rtaPut.data
            })
        } else {
            // Si no tenemos un estadoFinAuditoria, significa que debemos hacer un post
            // Creamos la data para el informe de auditoria
            const descripcion = coleccionAuditoria == COLECCIONES.USUARIO ? registroEnAudicion.data.denominacion : registroEnAudicion.data.descripcion
            const dataInformeAuditoria = {
                coleccion: coleccionAuditoria,
                descripcion,
                estadoInicio: registroEnAudicion.estado,
                estadoFin: '',
                fechaInicio: fechaAuditoria,
                fechaFin: '',
                idAuditor,
                idRegistro: idRegistroAAuditar,
            }

            // Guardamos el informe de auditoria
            const rtaDataPost = await postColeccion(COLECCIONES.INFORME_AUDITORIAS, dataInformeAuditoria, creadoEl, ESTADO_INICIAL_COLECCION_AUDITORIA, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            // Si no puede guardar la coleccion se retorna error
            if (!rtaDataPost || !rtaDataPost[0]._id) return { ok: false, data: null, msj: `Ocurrio un error al guardar el informe de auditoria.` }
            datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.INFORME_AUDITORIAS, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })
        }


        return {
            ok: true,
            data: { datosDeOperacionesRealizadas },
            msj: 'ok'
        }

    } catch (error) {
        console.log("Error al crear o actualizar el informe de auditoria: ", error);
        return {
            ok: false,
            data: null,
            msj: `Error al crear o actualizar el informe de auditoria`
        }
    }
}

// Funcion encargada de verificar si existe una auditoria anterior
const analizaSiExisteAuditoriaAnterior = async ({ data, estadoAntesAuditar, creadoEl, estadoInicial, urlMongo, sesionLog, body, mongoClient }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Primero buscamos si el registro actual ya fue auditado con anterioridad, debe tener cualquier estado diferente a R
        const consultaGet = { 'data.idRegistro': data.idRegistro, 'data.estadoAuditoria': { "$ne": 'R' } }
        let registroAAuditar = await getColeccionKey(JSON.stringify(consultaGet), COLECCIONES.COLECCION_AUDITORIA, null, "2", null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra el registro se retorna error
        if (!registroAAuditar || (registroAAuditar && typeof registroAAuditar[0] == 'string' && registroAAuditar[0] == 'error')) return { "ok": false, "msj": `Error al hacer get en ${COLECCIONES.COLECCION_AUDITORIA} buscando audirias anteriores.` }

        // Si no existe ningun registro anterior se debe cargar uno, con el estado inicial 
        // del registro (esto servira si el auditor cancela la auditoria y debe volver al estado anterior)
        if (registroAAuditar.length == 0) {
            const dataColeccionAuditoria = {
                ...data,
                estadoAuditoria: estadoAntesAuditar,
            }
            // Tambien debemos guardar un registro de esto en historialAuditoria del cambio realizado en el usuario
            // Guardamos la auditorioa en la coleccion de auditoria
            const rtaDataPost = await postColeccion(COLECCIONES.COLECCION_AUDITORIA, dataColeccionAuditoria, creadoEl, estadoInicial, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            // Si no puede guardar la coleccion se retorna error
            if (!rtaDataPost || !rtaDataPost[0]._id) return { "ok": false, "msj": `Error al guardar en ${COLECCIONES.COLECCION_AUDITORIA} con el estado original.` }
            datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.COLECCION_AUDITORIA, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })
        }


        return {
            ok: true,
            data: {
                datosDeOperacionesRealizadas
            },
            msj: 'ok'
        }

    } catch (error) {
        console.log("Error al analizar si existe auditoria anterior: ", error);

        return {
            ok: false,
            msj: 'Error al analizar si existe auditoria anterior'
        }
    }
}


// Funciones encargadas de administracion de estados de auditoria
const administraAuditoria = async ({ creadoEl, urlMongo, sesionLog, body, mongoClient }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas
        const { coleccion, data, estadoInicial } = body;

        // Primero buscamos el registro el cual se quiere auditar
        const consultaGet = { _id: data.idRegistro }
        let registroAAuditar = await getColeccionKey(JSON.stringify(consultaGet), data.coleccionAuditoria, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra el registro se retorna error
        if ((registroAAuditar && registroAAuditar.length == 0) || (registroAAuditar && typeof registroAAuditar[0] == 'string' && registroAAuditar[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${data.coleccionAuditoria}, id: ${data.idRegistro}` }

        registroAAuditar = registroAAuditar[0] // Registro a auditar

        // Verificamos si el registro a auditar no esta bloqueado, o si el estado del registro a auditar es igual al estadoAuditoria que se quiere asignar
        if (registroAAuditar.estado == ESTADOS_AUDITORIA.BLOQUEADO || registroAAuditar.estado == data.estadoAuditoria) {
            const isBloqueado = registroAAuditar.estado == ESTADOS_AUDITORIA.BLOQUEADO
            const valor = isBloqueado ? `El registro se encuentra bloqueado no se puede volver a auditar` : {
                msj: `El registro ya se encuentra en el estado ${data.estadoAuditoria}, no se puede volver a auditar`,
                datosDeOperacionesRealizadas
            }
            return { "error": isBloqueado, "valor": valor }
        }

        // Si se trata de la coleccion usuario toma el _id del mismo, de lo contrario lo busca dentro de data
        const idUsuarioRelacionado = data.coleccionAuditoria == COLECCIONES.USUARIO ? registroAAuditar._id.toString() : registroAAuditar.data.idUsuario // idUsuario del registro a auditar

        // Verificamos si el registro a auditar tiene el campo idUsuario
        if (!idUsuarioRelacionado) {
            return { "error": true, "valor": `Error al obtener el idUsuario del registro a auditar` }
        }

        let cambiaEstadoUsuarioATM = false // Variable que indica si se debe cambiar el estado en ATM
        let contribuyenteNuevoCreado = false // Variable que indica si se creo el contribuyente nuevo en ATM

        // Antes de realizar el proceso remplazamos la fecha enviada por el cliente por una fecha del servidor
        const ISOFechaArgentina = obtieneFechaArgentina()
        data.fecha = ISOFechaArgentina ? new Date(ISOFechaArgentina) : new Date()


        // Primero se debe Verificar a que estado se quiere cambiar el registro

        // Si se quiere cambiar a estado a Revision se debe si el usuario esta disponible para hacer la revision
        // Si es el caso pasamos al usuario en estado Revision con nuestro id
        if (data.estadoAuditoria == ESTADOS_AUDITORIA.REVISION) {
            // Verificamos si el usuario no esta en revision, O si esta en revision con nuestro id
            const consultaRevision = {
                $and: [
                    { _id: idUsuarioRelacionado },
                    {
                        $or: [
                            {
                                estado: {
                                    $ne: ESTADOS_AUDITORIA.REVISION
                                }
                            },
                            { estado: ESTADOS_AUDITORIA.REVISION, "data.idUsuarioAuditoria": body.sesionLog._id }

                        ]
                    }
                ]
            }

            const rtaRevision = await getColeccionKey(JSON.stringify(consultaRevision), COLECCIONES.USUARIO, null, null, null, null, null, null, urlMongo, mongoClient);

            // Si no se encuentra el usuario arrojo un error
            if ((rtaRevision && rtaRevision.length == 0) || (rtaRevision && typeof rtaRevision[0] == 'string' && rtaRevision[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${COLECCIONES.USUARIO}, id: ${idOperacion}` }

            // Si encontramos el usuario analizamos si esta en estado Revision, si no, lo debemos cambiar a ese estado y cargar el idUsuarioAuditoria
            // Y si la coleccion es usuario no se hace nada ya que el codigo siguiente lo cambiara
            if (rtaRevision[0].estado != ESTADOS_AUDITORIA.REVISION && data.coleccionAuditoria != COLECCIONES.USUARIO) {
                // Actualizamos el estado del usuario a Revision y lo vinculamos con nuestro id
                const dataUpdateUsuario = { estado: ESTADOS_AUDITORIA.REVISION, [CAMPO_ID_USUARIO_AUDITOR]: body.sesionLog._id }
                const rtaPut = await putColeccion(COLECCIONES.USUARIO, idUsuarioRelacionado, null, { data: dataUpdateUsuario }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${COLECCIONES.USUARIO}, id: ${idUsuarioRelacionado}` }
                datosDeOperacionesRealizadas.push({
                    coleccion: COLECCIONES.USUARIO,
                    operacion: 'PUT',
                    id: idUsuarioRelacionado,
                    rtaOperacion: rtaPut.data
                })

                const dataColeccionAuditoria = {
                    ...data,
                    estadoAuditoria: ESTADOS_AUDITORIA.REVISION,
                    coleccionAuditoria: COLECCIONES.USUARIO,
                    idRegistro: idUsuarioRelacionado,
                }
                // Tambien debemos guardar un registro de esto en historialAuditoria del cambio realizado en el usuario
                // Guardamos la auditorioa en la coleccion de auditoria
                const rtaDataPost = await postColeccion(COLECCIONES.COLECCION_AUDITORIA, dataColeccionAuditoria, creadoEl, estadoInicial, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                // Si no puede guardar la coleccion se retorna error
                if (!rtaDataPost || !rtaDataPost[0]._id) return { "error": true, "valor": `Coleccion no guardada, ocurrio un error al guardar.` }
                datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.COLECCION_AUDITORIA, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })

                // Luego analizamos si es la primera vez que auditamos el registro, si es el caso se guarda un registro en la coleccion de auditoria
                // con el estado original
                const rtaAnalizaAuditoriasAnteriores = await analizaSiExisteAuditoriaAnterior({
                    data: dataColeccionAuditoria,
                    estadoAntesAuditar: rtaRevision[0].estado,
                    creadoEl,
                    estadoInicial,
                    urlMongo,
                    sesionLog,
                    body,
                    mongoClient
                })
                if (!rtaAnalizaAuditoriasAnteriores.ok) return { "error": true, "valor": rtaAnalizaAuditoriasAnteriores.msj }

                // Si salio todo ok se agrega el registro al array de operaciones realizadas
                datosDeOperacionesRealizadas.push(...rtaAnalizaAuditoriasAnteriores.data.datosDeOperacionesRealizadas)

                // Ademas guardamos el informe de auditoria
                const postInformeAuditoria = await creaOActualizaInformeAuditoria({
                    body,
                    coleccionAuditoria: COLECCIONES.USUARIO,
                    creadoEl,
                    fechaAuditoria: data.fecha,
                    idAuditor: body.sesionLog._id,
                    mongoClient,
                    registroEnAudicion: rtaRevision[0],
                    urlMongo,
                    estadoFinAuditoria: null, // Ya que el estado es Revision no se guarda
                })
                if (!postInformeAuditoria.ok) return { "error": true, "valor": postInformeAuditoria.msj }

                datosDeOperacionesRealizadas.push(...postInformeAuditoria.data.datosDeOperacionesRealizadas) // Agregamos los datos de las operaciones realizadas al array

            }

            // Luego analizamos si es la primera vez que auditamos el registro a auditar, si es el caso se guarda un registro en la coleccion de auditoria
            // con el estado original
            const rtaAnalizaAuditoriasAnteriores = await analizaSiExisteAuditoriaAnterior({
                data: data,
                estadoAntesAuditar: registroAAuditar.estado,
                creadoEl,
                estadoInicial,
                urlMongo,
                sesionLog,
                body,
                mongoClient
            })
            if (!rtaAnalizaAuditoriasAnteriores.ok) return { "error": true, "valor": rtaAnalizaAuditoriasAnteriores.msj }

            // Si salio todo ok se agrega el registro al array de operaciones realizadas
            datosDeOperacionesRealizadas.push(...rtaAnalizaAuditoriasAnteriores.data.datosDeOperacionesRealizadas)


        } else {
            // Si el estado no es Revision, verificamos si ese registro a auditar tiene mi idDeUsuarioAuditoria
            if (registroAAuditar.data.idUsuarioAuditoria != body.sesionLog._id) {
                return { "error": true, "valor": `Error: No tienes permiso para cambiar el estado de este registro.` }
            }

            // Analizamos si es la coleccion usuarios
            if (data.coleccionAuditoria == COLECCIONES.USUARIO) {
                // Aqui debemos verificar si queda algo pendiendte por auditar con ese usuario en estado R y tu id
                // Si es el caso no dejamos cambiar el estado del usuario. Primero se debe auditar todo lo pendiente

                for (let i = 0; i < COLECCIONES_PARA_AUDITAR.length; i++) {
                    if (COLECCIONES_PARA_AUDITAR[i] == COLECCIONES.USUARIO) continue;
                    // Buscamos si hay algo pendiente por auditar
                    const consultaPendiente = {
                        $and: [
                            { "data.idUsuario": idUsuarioRelacionado },
                            { estado: ESTADOS_AUDITORIA.REVISION },
                            { "data.idUsuarioAuditoria": body.sesionLog._id }
                        ]
                    }
                    const rtaPendiente = await getColeccionKey(JSON.stringify(consultaPendiente), COLECCIONES_PARA_AUDITAR[i], null, null, null, null, null, null, urlMongo, mongoClient);



                    // Si encuentra algo pendiente arroja error
                    if ((rtaPendiente && rtaPendiente.length > 0 && typeof rtaPendiente[0] != 'string' && rtaPendiente[0] != 'error')) return { "error": true, "valor": `Error: No puedes cambiar el estado de este usuario, tienes registros pendientes por auditar.` }
                }


                // Si el estado al cual se le quiere pasar es estado A, se debe verificar si el usuario tiene el correo validado
                if (data.estadoAuditoria == ESTADOS_AUDITORIA.APROBADO) {
                    // Si el usuario no tiene el correo validado se reenvia el correo al usuario y se arroja un error
                    if (registroAAuditar.data.email_V != 'S') {
                        // Vuelve a enviar email de validacion
                        await sendEmailValidaCorreo({
                            idUsuario: registroAAuditar._id.toString(),
                            email: registroAAuditar.data.email,
                            idAppCliente: body.sesionLog.idAppCliente,
                            denominacion: registroAAuditar.data.denominacion
                        })
                        //return { "error": true, "valor": `Error: El usuario no tiene su correo electrónico validado. Se ha enviado un email para completar la validación.` }
                    }

                    // Analizamos si el usuario se encuentra en ATM
                    if (registroAAuditar.data.usuarioEnATM != 'S') {
                        // Si no se encuentra en ATM se debe llamar al endpoint en ATM para que se agregue el usuario
                        // Primero buscamos todos los campos con relacion del usuario

                        // TODO ATM - Aqui llamar al metodo y poner cambiaEstadoUsuarioATM en true. Tengo el sesionLog
                        const isAppTest = isAppClienteTest({
                            appClienteId: body.sesionLog.idAppCliente,
                        })
                        // Si no es app test llamamos a ATM
                        if (!isAppTest) {
                            const rtaEsquema = await armaEsquemaDatosAtm({ dataUsuario: registroAAuditar, urlMongo, mongoClient })
                            if (!rtaEsquema.ok) {
                                return { "error": true, "valor": `${rtaEsquema.msj}` }
                            }


                            // Enviamos el esquema a ATM
                            const rtaContribuyenteNuevo = await contribuyenteNuevo(rtaEsquema.data)

                            body.yerbaLog = Array.isArray(body.yerbaLog) ? body.yerbaLog : [];
                            body.yerbaLog.push({
                                metodoLlamado: 'contribuyenteNuevo',
                                bodySend: rtaEsquema.data,
                                bodyResponse: rtaContribuyenteNuevo,
                            });


                            if (!rtaContribuyenteNuevo.ok || rtaContribuyenteNuevo.error) {
                                // Si viene un error preguntamos si es un error de usuario existente, en ese caso cambiamos el estado de la variable
                                if (rtaContribuyenteNuevo.error && rtaContribuyenteNuevo.error.errors
                                    && typeof rtaContribuyenteNuevo.error.errors == 'string'
                                    && (rtaContribuyenteNuevo.error.errors.toLowerCase().includes('contribuyente existente') ||
                                        rtaContribuyenteNuevo.error.errors.toLowerCase().includes('contribuyente se encuentra vigente'))) {

                                    cambiaEstadoUsuarioATM = true // Cambiamos el estado de la variable para que se cambie el estado en la coleccion de auditoria        

                                } else {
                                    // De lo contrario retornamos el error
                                    return { "error": true, "valor": rtaContribuyenteNuevo }
                                }
                            } else {
                                // Si no hay error, significa que se cargo el usuario en ATM, por lo tanto debemos guardar ese usuario en la coleccion nuevoContribuyente
                                contribuyenteNuevoCreado = true
                            }

                            cambiaEstadoUsuarioATM = true // Cambiamos el estado de la variable para que se cambie el estado en la coleccion de auditoria
                        } else {
                            // De lo contrario si es app test ponemos que se cargo el usuario en ATM
                            cambiaEstadoUsuarioATM = true
                        }


                    }

                }

            }
        }


        // Antes de hacer el post a la coleccion de auditoria, debemos guardar el informe de auditoria
        const postInformeAuditoria = await creaOActualizaInformeAuditoria({
            body,
            coleccionAuditoria: data.coleccionAuditoria,
            creadoEl,
            fechaAuditoria: data.fecha,
            estadoFinAuditoria: data.estadoAuditoria == ESTADOS_AUDITORIA.REVISION ? null : data.estadoAuditoria,
            idAuditor: body.sesionLog._id,
            mongoClient,
            registroEnAudicion: registroAAuditar,
            urlMongo
        })

        // Si sale mal el post del informe salimos con error
        if (!postInformeAuditoria.ok) return { "error": true, "valor": postInformeAuditoria.msj }

        datosDeOperacionesRealizadas.push(...postInformeAuditoria.data.datosDeOperacionesRealizadas) // Agregamos los datos de las operaciones realizadas al array

        // Luego guardamos la auditoria en la coleccion de auditoria
        const rtaDataPost = await postColeccion(coleccion, data, creadoEl, estadoInicial, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        // Si no puede guardar la coleccion se retorna error
        if (!rtaDataPost || !rtaDataPost[0]._id) return { "error": true, "valor": `Coleccion no guardada, ocurrio un error al guardar.` }
        datosDeOperacionesRealizadas.push({ coleccion, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })

        // Luego buscamos el registro recien insertado o modificado en la coleccion de historialAuditoria
        const idOperacion = rtaDataPost[0]._id; // id de la operacion
        const consulta = { _id: idOperacion };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), body.coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra la operacion se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${body.coleccion}, id: ${idOperacion}` }

        // Obtenemos del registro el array de idOrigen
        const historialAuditoria = rtaGet[0] // Registro de historialAuditoria

        // Obtenemos los datos necesarios para actualizar el estado de la coleccion que está siendo auditada
        const { idRegistro, estadoAuditoria, coleccionAuditoria } = historialAuditoria.data

        if (!idRegistro || !estadoAuditoria || !coleccionAuditoria) return { "error": true, "valor": `Error al obtener el datos del historialAuditoria` }

        // Si se esta auditando un usuario y el mismo se creo en ATM, debemos guardar el mismo en nuevaContribuyente
        if (coleccionAuditoria == COLECCIONES.USUARIO && contribuyenteNuevoCreado) {
            // Guardamos el usuario en NUEVO_CONTRIBUYENTE_ATM
            const dataToInsert = {
                idUsuario: idUsuarioRelacionado,
                fechaCreacionContribuyente: data.fecha,
                idAuditoria: idOperacion,
            }
            const rtaDataPost = await postColeccion(COLECCIONES.NUEVO_CONTRIBUYENTE_ATM, dataToInsert, creadoEl, 'A', urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            // Si no puede guardar la coleccion se retorna error
            if (!rtaDataPost || !rtaDataPost[0]._id) return { "error": true, "valor": `No se pudo guardar la coleccion ${COLECCIONES.NUEVO_CONTRIBUYENTE_ATM}, ocurrio un error al guardar.` }

            datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.NUEVO_CONTRIBUYENTE_ATM, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })

        }




        const idAuditorToSave = estadoAuditoria == ESTADOS_AUDITORIA.REVISION ? body.sesionLog._id : CAMPO_POR_DEFECTO_ID_USUARIO_AUDITOR

        // Debemos pasar el usuario y el registro auditar, a estado Revision, cargar el idUsuarioAuditoria
        const dataUpdate = { estado: estadoAuditoria, [CAMPO_ID_USUARIO_AUDITOR]: idAuditorToSave }

        // Si cambiaEstadoUsuarioATM es true, significa que el usuario se encuentra en ATM y debemos cambiar su estado
        if (cambiaEstadoUsuarioATM && coleccionAuditoria == COLECCIONES.USUARIO) {
            dataUpdate['data.usuarioEnATM'] = 'S'
        }


        // Actualizamos el estado de la coleccionAuditoria (coleccion auditada)  al estadoAuditoria (nuevo estado)
        const rtaPut = await putColeccion(coleccionAuditoria, idRegistro, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${coleccionAuditoria}, id: ${idRegistro}` }
        datosDeOperacionesRealizadas.push({
            coleccion: coleccionAuditoria,
            operacion: 'PUT',
            id: idRegistro,
            rtaOperacion: rtaPut.data
        })

        // Si se aprueba el usuario, llamamos a la funcion que carga las actividades en ATM
        if (coleccionAuditoria == COLECCIONES.USUARIO && data.estadoAuditoria == ESTADOS_AUDITORIA.APROBADO) {
            const rtaAdministraPerfilesUsuario = await cargaActividadesEnATM({ body, creadoEl, idUsuario: idUsuarioRelacionado, mongoClient, urlMongo })
            if (!rtaAdministraPerfilesUsuario.ok) return { "error": true, "valor": `${rtaAdministraPerfilesUsuario.msj}` }
            if (rtaAdministraPerfilesUsuario.data && rtaAdministraPerfilesUsuario.data.datosDeOperacionesRealizadas) datosDeOperacionesRealizadas.push(...rtaAdministraPerfilesUsuario.data.datosDeOperacionesRealizadas)
        }

        // Analizamos si data.estadoAuditoria es diferente a R mandamos un email que se hicieron cambios
        if (data.estadoAuditoria != ESTADOS_AUDITORIA.REVISION) {
            const consultaUsuario = { _id: idUsuarioRelacionado }
            const rtaUser = await getColeccionKey(JSON.stringify(consultaUsuario), COLECCIONES.USUARIO, null, null, null, null, null, null, urlMongo, mongoClient);
            // Si no se encuentra el usuario arrojo un error
            if ((rtaUser && rtaUser.length == 0) || (rtaUser && typeof rtaUser[0] == 'string' && rtaUser[0] == 'error')) {

            } else {
                const user = rtaUser[0] // Registro de usuario    
                sendEmailAuditoria({
                    email: user.data.email,
                    denominacion: user.data.denominacion,
                    motivo: data.motivo,
                    observacion: data.observaciones
                })
            }
        }



        return { "error": false, "valor": { msj: 'ok', datosDeOperacionesRealizadas } }
    } catch (error) {
        console.log(error);
        return { "error": true, "valor": `Error interno en el servidor` }
    }
}


const asignaAuditoriaPendiendte = async ({ creadoEl, urlMongo, sesionLog, body, mongoClient }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas
        const { data, coleccionesAAuditar, idUsuarioAAuditar } = body;
        let idUsuarioRelacionado = idUsuarioAAuditar // Aqui se almacenara el id del usuario de los registros a auditar

        // Si no viene un usuario lo debemos asignar de forma aleatoria
        if (!idUsuarioRelacionado) {
            // Hacemos una llamada a obtieneUsuariosConRegistroParaAuditar
            const rtaUsuarios = await obtieneUsuariosConRegistroParaAuditar({
                urlMongo,
                idUsuarioAuditor: body.sesionLog._id,
                skip: 0,
                limit: 25,
                grupos: [GRUPOS_AUDITORIA.PENDIENTES],
                coleccionesParaAuditar: coleccionesAAuditar,
                sesionLog,
            });

            // Si ocurrio un error al obtener los usuarios se retorna error
            if (!rtaUsuarios.ok) {
                return {
                    ok: false,
                    msj: `Error al obtener usuarios disponibles para auditar`,
                }
            }
            const pendientes = rtaUsuarios.data.pendientes; // Array de usuarios pendientes
            if (!pendientes || pendientes.length == 0) {
                return {
                    ok: false,
                    msj: `No hay usuarios disponibles para auditar`,
                }
            }
            // Obtenemos la lista de ids de los pendientes
            const idsPendientes = pendientes.map(p => new objectID(p._id.toString()));

            // Hacemos un findOneAndUpdate para asignar un usuario aleatorio
            // Buscamos un usuario que no tenga un idUsuarioAuditoria asignado
            for (let i = 0; i < idsPendientes.length; i++) {
                const idAProbar = idsPendientes[i];
                const consulta = {
                    $and: [
                        { _id: idAProbar },
                        {
                            $or: [
                                { "data.idUsuarioAuditoria": { $in: ["", "#SA#"] } },
                                { "data.idUsuarioAuditoria": null },
                                { "data.idUsuarioAuditoria": { $exists: false } }
                            ]
                        }
                    ]
                };
                // Luego hacemos un findOneAndUpdate para asignar un usuario aleatorio
                // el findOneAndUpdate toma el registro y no deja que otro lo tome
                // Para tomarlo solo asignamos nuestro id de auditor, no cambiamos el estado ya que de eso
                // se encarga la funcion administraAuditoria
                const rtaFindUpdate = await mongoClient.db.collection(COLECCIONES.USUARIO).findOneAndUpdate(
                    consulta,
                    {
                        $set: {
                            [CAMPO_ID_USUARIO_AUDITOR]: body.sesionLog._id, // Carga el id del auditor
                        }
                    },
                    {
                        returnDocument: 'after', // Retorna el documento actualizado
                        session: mongoClient.session // Agrega la session para transacciones
                    }
                )

                // Si no se encuentra el usuario disponible para auditar y es el ultimo id en el array, se retorna error
                if (!rtaFindUpdate || !rtaFindUpdate.value || !rtaFindUpdate.value._id) {
                    if (i == idsPendientes.length - 1) {
                        return {
                            ok: false,
                            msj: `No se encontro un usuario disponible para asignar.`,
                        }
                    }
                    continue
                }

                datosDeOperacionesRealizadas.push({
                    coleccion: COLECCIONES.USUARIO,
                    operacion: 'PUT',
                    id: rtaFindUpdate.value._id.toString(),
                    rtaOperacion: rtaFindUpdate.value
                })

                idUsuarioRelacionado = rtaFindUpdate.value._id.toString(); // Asignamos el id del usuario relacionado
                break; // Salimos del bucle ya que encontramos un usuario disponible
            }
        }

        // Una vez tenemos un usuario relacionado, debemos obtener todos los registos que tiene para auditar
        // Para ello iteramos las colecciones a auditar y realizamos un get a cada una de ellas
        const consultaGetPendientesBase = {
            estado: { $nin: ["A", "B", "S"] },
            $or: [
                { "data.idUsuarioAuditoria": { $in: ["", "#SA#"] } },
                { "data.idUsuarioAuditoria": { $exists: false } },
                { "data.idUsuarioAuditoria": body.sesionLog._id }
            ]
        };

        const registrosAsignados = {} // Objeto con los registros asignados
        for (let i = 0; i < coleccionesAAuditar.length; i++) {
            const coleccion = coleccionesAAuditar[i]; // Coleccion a auditar
            // Dependiendo de la coleccion, se asigna el campo id a filtrar
            const campoId = coleccion == COLECCIONES.USUARIO ? '_id' : 'data.idUsuario'

            let registroAAuditar = await getColeccionKey(JSON.stringify({
                ...consultaGetPendientesBase,
                [campoId]: idUsuarioRelacionado // Filtramos por el id del usuario relacionado
            }), coleccion, null, null, null, null, null, null, urlMongo, mongoClient);

            // Si ocurre un error al obtener los registros se retorna error
            if (registroAAuditar && typeof registroAAuditar[0] == 'string' && registroAAuditar[0] == 'error') return { "ok": false, "msj": `Error al obtener registros para auditar` }

            // Eliminamos el ultimo registro del array, ya que es el total
            if (registroAAuditar && registroAAuditar.length > 0) registroAAuditar.pop()
            // Iteramos los registros encontrados, para ello recorremos el array y enviamos a la funcion administraAuditoria
            for (let j = 0; j < registroAAuditar.length; j++) {
                // Tomamos la data enviada por el cliente como base para modificar agregando los campos del registro a auditar
                const datosToSend = {
                    ...data,
                    coleccionAuditoria: coleccion, // Asignamos la coleccion a auditar
                    idRegistro: registroAAuditar[j]._id.toString(), // Asignamos el id del registro a auditar
                    estadoAuditoria: ESTADOS_AUDITORIA.REVISION, // Asignamos el estado de auditoria a Revision
                    idUsuario: idUsuarioRelacionado, // Asignamos el id del usuario relacionado
                    responsable: body.sesionLog._id, // Asignamos el id del auditor
                }
                // Llamamos a la funcion administraAuditoria para asignar la auditoria
                const rtaAdministraAuditoria = await administraAuditoria({
                    creadoEl,
                    urlMongo,
                    sesionLog,
                    body: {
                        ...body,
                        data: datosToSend, // Asignamos los datos a enviar
                    },
                    mongoClient
                });
                // Si hay un error se retorna el error
                if (rtaAdministraAuditoria.error) {
                    return {
                        ok: false,
                        msj: rtaAdministraAuditoria.valor,
                    }
                }

                datosDeOperacionesRealizadas.push(...rtaAdministraAuditoria.valor.datosDeOperacionesRealizadas) // Agregamos los datos de las operaciones realizadas al array

                // Si todo sale bien, se agrega el registro al array de registros asignados
                registrosAsignados[coleccion] = registrosAsignados[coleccion] ? [...registrosAsignados[coleccion], registroAAuditar[j]._id.toString()] : [registroAAuditar[j]._id.toString()];
            }
        }

        // Si no se asignaron registros se retorna error
        if (Object.keys(registrosAsignados).length == 0) {
            return {
                ok: false,
                msj: `No se encontraron registros para asignar auditoria`,
            }
        }

        // Si se asignaron registros, se retorna el objeto con los registros asignados
        return {
            ok: true,
            msj: 'Auditoria asignada correctamente',
            data: {
                registrosAsignados,
                datosDeOperacionesRealizadas,
                idUsuarioRelacionado
            }
        }
    } catch (error) {
        console.log("error en asignaAuditoriaPendiendte: ", error);
        return {
            ok: false,
            msj: `Error interno en el servidor al asignar auditoria`,
        }
    }
}


const asignaAuditoriaController = async (req, res) => {
    let mongoClient = {}
    try {
        const { coleccion, coleccionesAAuditar } = req.body;
        // Si la coleccion no es la COLECCION_AUDITORIA se retorna error
        if (coleccion !== COLECCIONES.COLECCION_AUDITORIA) {
            res.status(400)
            const rtaReturn = await armaReturn(400, 'Error: Coleccion no permitida.', '')
            res.json(rtaReturn)
        }

        // Prepara el array de colecciones a buscar
        let coleccionesParaAuditar = [...coleccionesAAuditar]

        // Si se envia un all se auditan todas las colecciones
        if (coleccionesAAuditar.includes('ALL')) {
            coleccionesParaAuditar = COLECCIONES_PARA_AUDITAR
        } else if (coleccionesAAuditar.length == 0 || coleccionesAAuditar[0] == "") {
            // Si no se envia nada o un string vacio se audita la coleccion de usuarios
            coleccionesParaAuditar = [COLECCIONES.USUARIO]
        } else {
            // Analizamos si todas las colecciones enviadas son validas
            const coleccionesValidas = coleccionesParaAuditar.every(coleccion => COLECCIONES_PARA_AUDITAR.includes(coleccion))
            if (!coleccionesValidas) {
                return res.status(400).json(await armaReturn(105, 'Error: Coleccion no valida.', ''))
            }
        }


        const urlMongo = req.body.sesionToken.urlMongo

        // Crea una session de mongo y ejecuta el proceso atomico
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        const creadoEl = await getCreadoEl();

        // Realiza la auditoria
        const rtaAuditoria = await asignaAuditoriaPendiendte({
            body: {
                ...req.body,
                coleccionesAAuditar: coleccionesParaAuditar
            },
            creadoEl,
            mongoClient,
            sesionLog: req.body.sesionLog,
            urlMongo: urlMongo
        })

        // Si arrora error se retorna el mismo y se cierra la conexion
        if (!rtaAuditoria.ok) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400)
            const rtaReturn = await armaReturn(400, rtaAuditoria.msj, '')
            return res.json(rtaReturn)
        }

        // Si todo sale bien hace el commit de la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: rtaAuditoria.data.datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: rtaAuditoria.data.datosDeOperacionesRealizadas, urlMongo })

        res.status(200)
        const rtaReturn = await armaReturn(200, rtaAuditoria.msj, [
            {
                idUsuarioAsignado: rtaAuditoria.data.idUsuarioRelacionado,
            }
        ])
        return res.json(rtaReturn)

    } catch (error) {
        console.log('Error en auditoriaUsuarios: ', error);
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}



const historialAuditoria = async (req, res) => {
    let mongoClient = {}
    try {
        const { coleccion } = req.body;
        // Si la coleccion no es la COLECCION_AUDITORIA se retorna error
        if (coleccion !== COLECCIONES.COLECCION_AUDITORIA) {
            res.status(400)
            const rtaReturn = await armaReturn(400, 'Error: Coleccion no permitida.', '')
            res.json(rtaReturn)
        }

        const urlMongo = req.body.sesionToken.urlMongo

        // Crea una session de mongo y ejecuta el proceso atomico
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        const creadoEl = await getCreadoEl();

        // Realiza la auditoria
        const rtaAuditoria = await administraAuditoria({
            body: req.body,
            creadoEl,
            mongoClient,
            sesionLog: req.body.sesionLog,
            urlMongo: urlMongo
        })

        // Si arrora error se retorna el mismo y se cierra la conexion
        if (rtaAuditoria.error) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(500)
            const rtaReturn = await armaReturn(500, rtaAuditoria.valor, '')
            return res.json(rtaReturn)
        }

        // Si todo sale bien hace el commit de la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: rtaAuditoria.valor.datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: rtaAuditoria.valor.datosDeOperacionesRealizadas, urlMongo })

        res.status(200)
        const rtaReturn = await armaReturn(200, 'Auditoria realizada correctamente', '')
        res.json(rtaReturn)

    } catch (error) {
        console.log('Error en auditoriaUsuarios: ', error);
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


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
const agregaComentarioYCambiaEstadoRegistro = async ({ idHistorialAuditoria, respuestaUsuario, sesionLog, urlMongo, mongoClient, idUser, bodyOriginal, frontendVersion }) => {
    try {
        let creadoEl = await getCreadoEl();
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Primero buscamos el registro que se busca auditar, si este esta en estado bloqueado
        // y si data.IdUsuario es el mismo que el id del usuario del token
        let consultaGet = { _id: idHistorialAuditoria, 'data.estadoAuditoria': ESTADOS_AUDITORIA.SUPERVISION, 'data.idUsuario': idUser }
        let registroAAuditar = await getColeccionKey(JSON.stringify(consultaGet), COLECCIONES.COLECCION_AUDITORIA, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra el registro se retorna error
        if ((registroAAuditar && registroAAuditar.length == 0) || (registroAAuditar && typeof registroAAuditar[0] == 'string' && registroAAuditar[0] == 'error')) {
            return {
                ok: false,
                msj: `Error al tratar de encontrar registro para auditar`,
            }
        }

        registroAAuditar = registroAAuditar[0] // Obtenemos el registro a auditar

        // Luego buscamos ese registro para saber si sigue en estado bloqueado
        consultaGet = { _id: registroAAuditar.data.idRegistro, estado: ESTADOS_AUDITORIA.SUPERVISION }
        let registroAuditado = await getColeccionKey(JSON.stringify(consultaGet), registroAAuditar.data.coleccionAuditoria, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra el registro se retorna error
        if ((registroAuditado && registroAuditado.length == 0) || (registroAuditado && typeof registroAuditado[0] == 'string' && registroAuditado[0] == 'error')) {
            return {
                ok: false,
                msj: `Error: No se encontro el registro a auditar en el estado asociado al historial`,
            }
        }
        registroAuditado = registroAuditado[0] // Obtenemos el registro que se audito

        // Luego debemos hacer un put al histoial auditoria
        let dataToUpdate = { 'data.respuestaUsuario': respuestaUsuario } // Agregamos la respuesta del usuario
        let rtaPut = await putColeccion(COLECCIONES.COLECCION_AUDITORIA, idHistorialAuditoria, null, { data: dataToUpdate }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) {
            return {
                ok: false,
                msj: `Error: No se pudo actualizar la respuesta del usuario`,
            }
        }
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCIONES.COLECCION_AUDITORIA,
            operacion: 'PUT',
            id: idHistorialAuditoria,
            rtaOperacion: rtaPut.data
        })


        // Luego hacemos un Post a historial auditoria para guardar el estado nuevo (X)
        const dataColeccionAuditoria = {
            ...registroAAuditar.data,
            estadoAuditoria: ESTADOS_AUDITORIA.AREVISION,
            motivo: MOTIVO_RESPUESTA_AUDITORIA,
            observaciones: ''
        }

        creadoEl = await getCreadoEl(); // Volvemos a crear la fecha de creadoEl para que carge como un registro nuevo

        const rtaDataPost = await postColeccion(COLECCIONES.COLECCION_AUDITORIA, dataColeccionAuditoria, creadoEl, ESTADO_INICIAL_COLECCION_AUDITORIA, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        // Si no puede guardar la coleccion se retorna error
        if (!rtaDataPost || !rtaDataPost[0]._id) return { "error": true, "valor": `Coleccion auditoria no guardada, ocurrio un error al guardar.` }
        datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.COLECCION_AUDITORIA, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })


        // Luego debemos pasar el registro que se esta auditando a un estado X
        dataToUpdate = { 'estado': ESTADOS_AUDITORIA.AREVISION }
        rtaPut = await putColeccion(registroAAuditar.data.coleccionAuditoria, registroAAuditar.data.idRegistro, null, { data: dataToUpdate }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) {
            return {
                ok: false,
                msj: `Error: No se pudo actualizar el estado del registro auditado`,
            }
        }
        datosDeOperacionesRealizadas.push({
            coleccion: registroAAuditar.data.coleccionAuditoria,
            operacion: 'PUT',
            id: registroAAuditar.data.idRegistro,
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



/**
 * Controller encargado de agregar la respuesta del usuario en la auditoria y cambiar el estado del registro auditado
 */
const agregaRespuestaAuditoria = async (req, res) => {
    let mongoClient = {}
    try {
        const { idHistorialAuditoria, respuestaUsuario, sesionLog, sesionToken } = req.body;
        if (!idHistorialAuditoria || !respuestaUsuario) {
            res.status(400)
            const rtaReturn = await armaReturn(400, 'Error: Faltan datos para realizar la operacion.', '')
            return res.json(rtaReturn)
        }


        // Obtengo el id del usuario el cual esta agregando la respuesta
        const idUser = sesionLog._id
        const urlMongo = sesionToken.urlMongo


        // Crea una session de mongo y ejecuta el proceso atomico
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });


        // Agregamos el comantario y modificacion del registro
        const rta = await agregaComentarioYCambiaEstadoRegistro({
            idHistorialAuditoria,
            respuestaUsuario,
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
        const rtaReturn = await armaReturn(200, 'Respuesta agregada correctamente', '')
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




// Funciones encargadas de las busquedas de registros para auditar.
const preparaPipeline = (coleccion, gruposAuditoria, skip, limit, idUsuariosConRegistrosExternos, idUsuarioAuditor, match = {}) => {
    // grupos Coleccion usuarios:
    // - bloqueados: Estados == B y idUsuarioAuditoria == '' o #SA# o null. O los id obtenidos de los registros externos bloqueados
    // - pendientes: Estados != A y != B y idUsuarioAuditoria == '' o #SA# o null. O los id obtenidos de los registros externos pendientes
    // -misAuditorias: Estados == R y idUsuarioAuditoria == idUsuarioAuditor

    // grupos otras colecciones:
    // - bloqueados: Estados == B y idUsuarioAuditoria == '' o #SA# o null
    // - pendientes: Estados != A y != B y idUsuarioAuditoria == '' o #SA# o null
    try {
        const branches = []
        const facet = {}

        for (let i = 0; i < gruposAuditoria.length; i++) {
            const grupo = gruposAuditoria[i];
            switch (grupo) {
                case GRUPOS_AUDITORIA.PENDIENTES:
                    if (coleccion == COLECCIONES.USUARIO) {
                        branches.push({
                            case: {
                                $or: [
                                    {
                                        $and: [
                                            { $ne: ["$estado", "A"] },
                                            { $ne: ["$estado", "B"] },
                                            { $ne: ["$estado", "S"] },
                                            {
                                                $or: [
                                                    { $in: ["$data.idUsuarioAuditoria", ["", "#SA#"]] },
                                                    { $eq: ["$data.idUsuarioAuditoria", null] },
                                                    { $not: [{ $ifNull: ["$data.idUsuarioAuditoria", false] }] }
                                                ]
                                            }
                                        ]
                                    },
                                    {
                                        $and: [
                                            { $in: ["$_id", [...Array.from(idUsuariosConRegistrosExternos.pendientes).map(id => new objectID(id))]] },
                                            { $ne: ["$estado", "B"] },
                                            {
                                                $or: [
                                                    { $in: ["$data.idUsuarioAuditoria", ["", "#SA#"]] },
                                                    { $eq: ["$data.idUsuarioAuditoria", null] },
                                                    { $not: [{ $ifNull: ["$data.idUsuarioAuditoria", false] }] },
                                                    { $eq: ["$data.idUsuarioAuditoria", idUsuarioAuditor] }
                                                ]
                                            }
                                        ]
                                    }
                                ]
                            },
                            then: GRUPOS_AUDITORIA.PENDIENTES
                        })
                    } else {
                        branches.push({
                            case: {
                                $and: [
                                    { $ne: ["$estado", "A"] },
                                    { $ne: ["$estado", "B"] },
                                    { $ne: ["$estado", "S"] },
                                    {
                                        $or: [
                                            { $in: ["$data.idUsuarioAuditoria", ["", "#SA#"]] },
                                            { $eq: ["$data.idUsuarioAuditoria", null] },
                                            { $not: [{ $ifNull: ["$data.idUsuarioAuditoria", false] }] }
                                        ]
                                    }
                                ]
                            },
                            then: GRUPOS_AUDITORIA.PENDIENTES
                        })
                    }
                    break;

                case GRUPOS_AUDITORIA.BLOQUEADOS:
                    if (coleccion == COLECCIONES.USUARIO) {
                        branches.push({
                            case: {
                                $or: [
                                    {
                                        $and: [
                                            { $eq: ["$estado", "B"] },
                                            {
                                                $or: [
                                                    { $in: ["$data.idUsuarioAuditoria", ["", "#SA#"]] },
                                                    { $eq: ["$data.idUsuarioAuditoria", null] },
                                                    { $not: [{ $ifNull: ["$data.idUsuarioAuditoria", false] }] }
                                                ]
                                            }
                                        ]
                                    },
                                    {
                                        $in: ["$_id", [...Array.from(idUsuariosConRegistrosExternos.bloqueados).map(id => new objectID(id))]]
                                    }
                                ]

                            },
                            then: GRUPOS_AUDITORIA.BLOQUEADOS
                        })
                    } else {
                        branches.push({
                            case: {
                                $and: [
                                    { $eq: ["$estado", "B"] },
                                    {
                                        $or: [
                                            { $in: ["$data.idUsuarioAuditoria", ["", "#SA#"]] },
                                            { $eq: ["$data.idUsuarioAuditoria", null] },
                                            { $not: [{ $ifNull: ["$data.idUsuarioAuditoria", false] }] }
                                        ]
                                    }
                                ]
                            },
                            then: GRUPOS_AUDITORIA.BLOQUEADOS
                        })
                    }
                    break;

                case GRUPOS_AUDITORIA.MIS_AUDITORIAS:
                    if (coleccion == COLECCIONES.USUARIO) {
                        branches.push({
                            case: {
                                $and: [
                                    { $eq: ["$estado", "R"] },
                                    { $eq: ["$data.idUsuarioAuditoria", idUsuarioAuditor] }
                                ]
                            },
                            then: GRUPOS_AUDITORIA.MIS_AUDITORIAS
                        })
                    } else {
                        continue
                    }
                    break;
                default:
                    continue
                    break;
            }

            // Arma el Facet
            if (coleccion == COLECCIONES.USUARIO) {

                let innerFacet = [
                    { $skip: skip },
                    { $limit: limit }
                ]
                // Si el grupo es pendientes y no hay ningun filtro, se hace un sample
                if (grupo == GRUPOS_AUDITORIA.PENDIENTES && Object.keys(match).length == 0) {
                    innerFacet = [
                        {
                            $sample: { size: limit }
                        }
                    ]
                }

                facet[grupo] = [
                    { $match: { grupo: grupo } },
                    ...innerFacet,
                    {
                        $project: {
                            _id: 1,
                            estado: 1,
                            "data.email": 1,
                            "data.denominacion": 1,
                            "data.cuit": 1,
                            "data.perfilUsuario": 1,
                            "data.fechaAlta": 1,
                        }
                    }
                ]
            } else {
                facet[grupo] = [
                    { $match: { grupo: grupo } },
                    {
                        $group: {
                            _id: null,
                            idUsuarios: { $addToSet: "$data.idUsuario" },
                            total: { $sum: 1 }
                        }
                    }
                ]
            }
        }


        // Carga el facet de totales
        facet['totales'] = [
            {
                "$group": {
                    "_id": "$grupo",
                    "total": { "$sum": 1 }
                }
            }
        ]


        const pipeline = [
            {
                $addFields: {
                    grupo: {
                        $switch: {
                            branches: branches,
                            default: "otros"
                        }
                    }
                }
            },
            {
                $match: match
            },
            {
                $match: {
                    grupo: { $in: [...gruposAuditoria] }
                }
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

/**
 * Funcion encargada de obtener los usuarios con registros para auditar
 * @param {String} urlMongo - Url de la base de datos
 * @param {String} idUsuarioAuditor - Id del usuario que esta auditando
 * @param {Number} skip - Cantidad de registros a saltar
 * @param {Number} limit - Cantidad de registros a obtener
 * @param {Array} grupos - Array de grupos a auditar
 * @param {Object} match - Objeto de filtro para la consulta
 * @returns {Object} - Retorna un objeto con los usuarios que tienen registros para auditar
 */
const obtieneUsuariosConRegistroParaAuditar = async ({ urlMongo, idUsuarioAuditor, skip, limit, grupos, match = {}, coleccionesParaAuditar }) => {
    try {

        const idUsuariosConRegistrosExternos = {
            pendientes: new Set(),
            bloqueados: new Set(),
            misAuditorias: null
        }

        let db = await new mongodb.MongoConexion().initDb(urlMongo);
        // Analiza si solo se va a buscar Mis auditorias, en ese caso solo hacemos un array con las coleccion usuarios
        const coleccionesAAuditar = grupos.length == 1 && grupos[0] == GRUPOS_AUDITORIA.MIS_AUDITORIAS ? [COLECCIONES.USUARIO] : coleccionesParaAuditar

        for (let i = 0; i < coleccionesAAuditar.length; i++) {
            const coleccion = coleccionesAAuditar[i]; //Obtengo la colecceiona a auditar

            // Prepara el pipeline. Pasando unicamente a la coleccion usuarios el match
            const pipeline = preparaPipeline(coleccion, grupos, skip, limit, idUsuariosConRegistrosExternos, idUsuarioAuditor, coleccion == COLECCIONES.USUARIO ? match : {})
            if (!pipeline.ok) {
                return {
                    ok: false,
                    msj: 'Ocurrio un error al preparar la consulta'
                }
            }
            // Se ejecuta la consulta
            const resultado = await db.collection(coleccion).aggregate(pipeline.data).toArray();

            // Si hay resultados los guardamos en el objeto idUsuariosConRegistrosExternos
            if (resultado.length > 0 && coleccion != COLECCIONES.USUARIO) {
                const datos = resultado[0]; // el único objeto con todos los grupos

                // Recorro los resultados y guardo los idUsuarios en el objeto idUsuariosConRegistrosExternos
                if (datos.pendientes && datos.pendientes.length > 0) {
                    datos.pendientes[0].idUsuarios.forEach((id) => {
                        idUsuariosConRegistrosExternos.pendientes.add(id);
                    });
                }

                if (datos.bloqueados && datos.bloqueados.length > 0) {
                    datos.bloqueados[0].idUsuarios.forEach((id) => {
                        idUsuariosConRegistrosExternos.bloqueados.add(id);
                    });
                }
            }

            // Si la coleccion es usuario guardamos los resultados en el objeto idUsuariosConRegistrosExternos
            if (coleccion == COLECCIONES.USUARIO) idUsuariosConRegistrosExternos.misAuditorias = resultado[0]

        }

        // Valida que existan totales
        if (idUsuariosConRegistrosExternos.misAuditorias.totales && idUsuariosConRegistrosExternos.misAuditorias.totales.length > 0) {
            // Mapea los totales y los convierte en un objeto
            idUsuariosConRegistrosExternos.misAuditorias.totales = idUsuariosConRegistrosExternos.misAuditorias.totales.map((total) => {
                return {
                    [total._id]: total.total
                }
            }).reduce((acc, total) => {
                return {
                    ...acc,
                    ...total
                }
            })


        }

        // Mandamos los resultados de los usuarios con registros para auditar
        return {
            ok: true,
            data: idUsuariosConRegistrosExternos.misAuditorias
        }


    } catch (error) {
        console.log("error: ", error);
        return {
            ok: false,
            msj: 'Ocurrio un error al obtener los usuarios con registros para auditar'
        }

    }
}


const getRegistrosParaAuditar = async (req, res) => {
    try {
        const {
            skip = 0,
            limit = 25,
            grupos = [GRUPOS_AUDITORIA.BLOQUEADOS, GRUPOS_AUDITORIA.PENDIENTES, GRUPOS_AUDITORIA.MIS_AUDITORIAS],
            match = {},
            colecciones = []
        } = req.body
        const { coleccion: coleccionDelUsuarioAuditor } = req.body.sesionToken
        //  Lo primero que hacemos es verificar si el usuario tiene permisos para auditar
        //  Para ello si o si tiene que ser un usuario de la coleccion COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR 
        if (coleccionDelUsuarioAuditor !== COLECCIONES.COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR) {
            return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para obtener registros.', ''))
        }

        // verifica que todos los grupos esten en GRUPOS_AUDITORIA
        const gruposValidos = grupos.every(grupo => Object.values(GRUPOS_AUDITORIA).includes(grupo))
        if (!gruposValidos) {
            return res.status(400).json(await armaReturn(105, 'Error: Grupo no permitido.', ''))
        }

        // Prepara el array de colecciones a buscar
        let coleccionesParaAuditar = [...colecciones]
        // Si se envia un all se auditan todas las colecciones
        if (colecciones.includes('ALL')) {
            coleccionesParaAuditar = COLECCIONES_PARA_AUDITAR
        } else if (colecciones.length == 0 || colecciones[0] == "") {
            // Si no se envia nada o un string vacio se audita la coleccion de usuarios
            coleccionesParaAuditar = [COLECCIONES.USUARIO]
        } else {
            // Analizamos si todas las colecciones enviadas son validas
            const coleccionesValidas = coleccionesParaAuditar.every(coleccion => COLECCIONES_PARA_AUDITAR.includes(coleccion))
            if (!coleccionesValidas) {
                return res.status(400).json(await armaReturn(105, 'Error: Coleccion no valida.', ''))
            }
        }



        // Luego obtenemos los registro para auditar que esten disponibles
        const rta = await obtieneUsuariosConRegistroParaAuditar({
            urlMongo: req.body.sesionToken.urlMongo,
            idUsuarioAuditor: req.body.sesionToken._id,
            limit: limit,
            skip: skip,
            grupos: grupos,
            match: match,
            coleccionesParaAuditar
        })

        if (!rta.ok) {
            return res.status(400).json(await armaReturn(400, rta.msj, ''))
        }
        res.status(200)
        res.json(await armaReturn(200, 'ok', rta.data))

    } catch (error) {
        console.log('Error en getRegistrosParaAuditar: ', error);
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}



// Esta funcion es la replica de funcion que usan del lado del cliente Flutter para guardar una fecha
function obtieneFechaArgentina() {
    const nowUtc = new Date();

    // Obtener la diferencia horaria de Argentina en minutos
    // Argentina tiene una diferencia horaria de -3 con respecto a UTC
    const offsetArgentina = -180; // -3 * 60

    // Convertir la hora UTC a la hora de Argentina
    let fechaString = new Date(nowUtc.getTime() + offsetArgentina * 60 * 1000).toISOString();
    // Expresión regular para detectar formato ISODate
    const isoRegex = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    if (isoRegex.test(fechaString)) {
        return fechaString;
    }

    // Expresión regular para validar formato DD/MM/YYYY
    const dateRegex = /^(\d{2})\/(\d{2})\/(\d{4})$/;
    const match = fechaString.match(dateRegex);

    if (match) {
        const day = parseInt(match[1], 10);
        const month = parseInt(match[2], 10);
        const year = parseInt(match[3], 10);

        // Crear objeto Date en UTC (mes - 1 porque en JS los meses van de 0 a 11)
        const date = new Date(Date.UTC(year, month - 1, day));

        // Validar que la fecha generada coincida con los valores originales
        if (
            date.getUTCFullYear() === year &&
            date.getUTCMonth() === month - 1 &&
            date.getUTCDate() === day
        ) {
            return date.toISOString(); // YYYY-MM-DDTHH:MM:SS.sssZ
        } else {
            console.log(`La fecha no es válida: ${fechaString}`);
            return null;
        }
    } else {
        console.log(`La fecha no cumple con el formato DD/MM/YYYY: ${fechaString}`);
        return null;
    }
}



const administraCancelacionesAuditoria = async ({ idUsuarioAuditado, creadoEl, urlMongo, sesionLog, body, mongoClient }) => {
    try {

        const idUsuarioAuditor = body.sesionLog._id // id del usuario que se está auditando y se quiere cancelar la auditoria
        const coleccionesConElementosAuditados = {}
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas 
        // Primero debemos recorrer todas las colecciones a auditar y buscar los registros que tengan el idUsuarioAuditor, esten en R
        // y con el usuario indicado
        for (let i = 0; i < COLECCIONES_PARA_AUDITAR.length; i++) {
            // Buscamos si hay algo pendiente por auditar
            // usuario es _id
            const campoId = COLECCIONES_PARA_AUDITAR[i] == COLECCIONES.USUARIO ? '_id' : 'data.idUsuario'
            const consultaPendiente = {
                $and: [
                    { [campoId]: campoId == '_id' ? new objectID(idUsuarioAuditado) : idUsuarioAuditado },
                    { estado: ESTADOS_AUDITORIA.REVISION },
                    { "data.idUsuarioAuditoria": idUsuarioAuditor }
                ]
            }


            const rtaPendiente = await getColeccionKey(JSON.stringify(consultaPendiente), COLECCIONES_PARA_AUDITAR[i], null, null, null, null, null, null, urlMongo, mongoClient);
            // Si encuentra algo pasa a la siguiente coleccion
            if (!rtaPendiente || (rtaPendiente.length > 0 && typeof rtaPendiente[0] == 'string' && rtaPendiente[0] == 'error')) {
                return { error: true, valor: `Error al buscar registros pendientes en ${COLECCIONES_PARA_AUDITAR[i]}` }
            }

            // Si encuentra algo pendiente guarda esos ids en el objeto coleccionesConElementosAuditados
            if (rtaPendiente && rtaPendiente.length > 0) {
                rtaPendiente.pop() // eliminamos el ultimo registro de get pendientes ya que es el total
                coleccionesConElementosAuditados[COLECCIONES_PARA_AUDITAR[i]] = rtaPendiente.map(elemento => elemento._id.toString())
            }
        }

        // Analizamos si tenemos algo para en estado de audicion de ese ususario
        const keysColeccionesConElementosAuditados = Object.keys(coleccionesConElementosAuditados)
        if (keysColeccionesConElementosAuditados.length == 0) {
            return { error: true, valor: 'No hay registros para cancelar auditoria' }
        }


        // Con los ids de esos registros debo buscar cual fue su ultimo estado de historial auditoria que no sea en R


        // Obtenemos los ids de los registros auditados
        const idsRegistrosAuditados = Object.values(coleccionesConElementosAuditados).flat();

        // Preparamos la consulta para historial auditoria
        const consultaHistorialAuditoria = {
            $and: [
                { 'data.idRegistro': { $in: idsRegistrosAuditados } },
                { 'data.estadoAuditoria': { $ne: ESTADOS_AUDITORIA.REVISION } }
            ]
        }

        const ordenar = { creadoEl: -1 } // Ordenamos por creadoEl descendente

        // Buscamos los ultimos estados de los registros auditados antes de realizar la auditoria y pasarlos a R
        const rtaAuditoriasEstadoAnterior = await mongoClient.db.collection(COLECCIONES.COLECCION_AUDITORIA).aggregate([
            {
                $match: consultaHistorialAuditoria
            },
            {
                $sort: ordenar
            },
            {
                $group: {
                    _id: "$data.idRegistro",
                    doc: { $first: "$$ROOT" }
                }
            },
            {
                $replaceRoot: { newRoot: "$doc" }
            }
        ], { session: mongoClient.session }).toArray();




        // Si no se encuentra nada se retorna error
        if (rtaAuditoriasEstadoAnterior.length == 0) {
            return { error: true, valor: 'No se encontraron auditorias anteriores.' }
        }

        // Analizamos si hay un registro por cada idAuditoria
        if (rtaAuditoriasEstadoAnterior.length != idsRegistrosAuditados.length) {
            return { error: true, valor: 'No se encontraron auditorias anteriores para todos los registros.' }
        }


        // Si todo sale bien, comenzamos a hacer el proceso de cancelacion, obtenemos el estado de cada registro anterior y lo pasamos a su estado anterior
        for (let i = 0; i < rtaAuditoriasEstadoAnterior.length; i++) {
            const auditoria = rtaAuditoriasEstadoAnterior[i];
            const { idRegistro, estadoAuditoria, coleccionAuditoria } = auditoria.data

            // Primero vamos y eliminamos ese idRegistro del array idsRegistrosAuditados
            if (idsRegistrosAuditados.indexOf(idRegistro) != -1) {
                idsRegistrosAuditados.splice(idsRegistrosAuditados.indexOf(idRegistro), 1)
            } else {
                // Arrojamos un error ya que significa que ya fue cancelado y no se puede volver a cancelar
                return { error: true, valor: `Ocurrio un error al cancel` }
            }

            // Luego debemos hacer un put al registro auditado con el estado anterior
            const dataToUpdate = { estado: estadoAuditoria, [CAMPO_ID_USUARIO_AUDITOR]: CAMPO_POR_DEFECTO_ID_USUARIO_AUDITOR } // Agregamos el estado anterior y el idUsuarioAuditor por defecto
            const rtaPut = await putColeccion(coleccionAuditoria, idRegistro, null, { data: dataToUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${coleccionAuditoria}, id: ${idRegistro}` }
            datosDeOperacionesRealizadas.push({
                coleccion: coleccionAuditoria,
                operacion: 'PUT',
                id: idRegistro,
                rtaOperacion: rtaPut.data
            })

            const ISOFechaArgentina = obtieneFechaArgentina()
            const fechaCancelacion = ISOFechaArgentina ? new Date(ISOFechaArgentina) : new Date() // Fecha de cancelacion
            // Luego hacemos un Post a historial auditoria para guardar el estado anterior
            const dataColeccionAuditoria = {
                ...auditoria.data,
                fecha: fechaCancelacion,
                responsable: idUsuarioAuditor,
                motivo: MOTIVO_CANCELACION_AUDITORIA,
                observaciones: ''
            }

            const rtaDataPost = await postColeccion(COLECCIONES.COLECCION_AUDITORIA, dataColeccionAuditoria, creadoEl, ESTADO_INICIAL_COLECCION_AUDITORIA, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            // Si no puede guardar la coleccion se retorna error
            if (!rtaDataPost || !rtaDataPost[0]._id) return { "error": true, "valor": `Coleccion auditoria no guardada, ocurrio un error al guardar.` }
            datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.COLECCION_AUDITORIA, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })

            // Ademas agregamos el informe 
            // Ademas guardamos el informe de auditoria
            const postInformeAuditoria = await creaOActualizaInformeAuditoria({
                body,
                coleccionAuditoria: coleccionAuditoria,
                creadoEl,
                fechaAuditoria: fechaCancelacion,
                idAuditor: idUsuarioAuditor,
                mongoClient,
                registroEnAudicion: rtaPut.data[0],
                urlMongo,
                estadoFinAuditoria: '', // Se aplica estado en blanco, quiere decir que la auditoria fue cancelada
            })
            if (!postInformeAuditoria.ok) return { "error": true, "valor": postInformeAuditoria.msj }

            datosDeOperacionesRealizadas.push(...postInformeAuditoria.data.datosDeOperacionesRealizadas) // Agregamos los datos de las operaciones realizadas al array
        }

        // Antes de salir validamos que el array idsRegistrosAuditados este vacio, significa que se cancelaron todas las auditorias
        if (idsRegistrosAuditados.length != 0) {
            return { error: true, valor: 'No se encontraron auditorias anteriores para todos los registros.' }
        }

        // Si todo sale bien, retornamos el resultado
        return { error: false, valor: { msj: 'ok', datosDeOperacionesRealizadas } }

    } catch (error) {
        console.log('Error en administraCancelacionesAuditoria: ', error);
        return { error: true, valor: `Error al administrar la cancelación.` }
    }
}


const cancelarAuditoria = async (req, res) => {
    let mongoClient = {}

    try {
        const { idUsuario } = req.body // Obtenemos el id
        const { coleccion: coleccionDelUsuarioAuditor, urlMongo } = req.body.sesionToken

        // Analizamos si el usuario tiene permisos para auditar, 
        if (coleccionDelUsuarioAuditor !== COLECCIONES.COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR || !idUsuario) {
            return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para cancelar auditoria.', ''))
        }


        // Crea una session de mongo y ejecuta el proceso atomico
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        const creadoEl = await getCreadoEl();

        const rtaCancelaAuditorias = await administraCancelacionesAuditoria({
            idUsuarioAuditado: idUsuario,
            creadoEl,
            urlMongo,
            sesionLog: req.body.sesionLog,
            body: req.body,
            mongoClient
        })

        // Si arrora error se retorna el mismo y se cierra la conexion
        if (rtaCancelaAuditorias.error) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(500)
            const rtaReturn = await armaReturn(500, rtaCancelaAuditorias.valor, '')
            return res.json(rtaReturn)
        }

        // Si todo sale bien hace el commit de la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: rtaCancelaAuditorias.valor.datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: rtaCancelaAuditorias.valor.datosDeOperacionesRealizadas, urlMongo })

        res.status(200)
        const rtaReturn = await armaReturn(200, 'Las auditorías pendientes fueron canceladas correctamente', '')
        res.json(rtaReturn)


    } catch (error) {
        console.log('Error en cancelarAuditoria: ', error);
        await mongoClient.session.abortTransaction();
        mongoClient.session.endSession();
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}



// Objeto con los facets para los informes de auditoria
const facetsInformesAuditoria = {
    datos: (modificadores) => [
        ...modificadores,
        {
            $project: {
                usuarioId: 1,
                descripcion: 1,
                usuarioNombre: 1,
                fechaInicio: 1,
                fechaFin: 1,
                coleccion: 1,
                estadoFin: 1,
                minutosTranscurridos: 1
            }
        }
    ],
    estadisticas: () => [
        /* Agrupar por usuario + estado */
        {
            $group: {
                _id: { usuarioId: "$usuarioId", estadoFin: "$estadoFin" },
                total: { $sum: 1 },
                promedioMinutosEstado: { $avg: "$minutosTranscurridos" },
                usuarioNombre: { $first: "$usuarioNombre" },
            }
        },
        /* Volver a agrupar solo por usuario */
        {
            $group: {
                _id: "$_id.usuarioId",
                usuarioNombre: { $first: "$usuarioNombre" },
                estados: {
                    $push: {
                        estadoFin: "$_id.estadoFin",
                        total: "$total",
                        promedioMinutos: { $round: ["$promedioMinutosEstado", 2] }
                    }
                },
                promedioMinutosTotal: { $avg: "$promedioMinutosEstado" }
            }
        },
        /* Asegurar orden consistente de los estados ("" → "A" → "S" …) */
        {
            $addFields: {
                estados: {
                    $sortArray: {
                        input: "$estados",
                        sortBy: { estadoFin: 1 }
                    }
                }
            }
        },
        /* Proyección de salida final */
        {
            $project: {
                _id: 0,
                usuarioNombre: 1,
                usuarioId: "$_id",
                estados: 1,
                promedioMinutosTotal: { $round: ["$promedioMinutosTotal", 2] }
            }
        }
    ],
}

const obtieneInformeAuditoria = async ({ idAuditores, fechaDesde, fechaHasta, limit = null, skip, urlMongo, gruposABuscar = Object.keys(facetsInformesAuditoria) }) => {
    try {
        const paginado = skip > 0 ? skip * limit : 0; // Calculamos el paginado
        // Preparmos el pipeline para obtener los registros de auditoria
        // Por defecto preguntamos si los key de fechas existen y no esten vacíos
        const matchPipeline = {
            "data.fechaInicio": { $exists: true, $ne: "" },
            "data.fechaFin": { $exists: true, $ne: "" }
        }
        // Si se envian fechas, las agregamos al matchPipeline
        if (fechaDesde) {
            matchPipeline["data.fechaFin"] = {
                ...matchPipeline["data.fechaFin"],
                $gte: new Date(fechaDesde)
            };
        }
        if (fechaHasta) {
            // Seteamos la fecha hasta como el final del día
            matchPipeline["data.fechaFin"] = {
                ...matchPipeline["data.fechaFin"],
                $lte: new Date(fechaHasta)
            };
        }
        // Si se envian idAuditores, los agregamos al matchPipeline
        if (idAuditores && idAuditores.length > 0) {
            matchPipeline["data.idAuditor"] = { $in: idAuditores };
        }

        // Arranamos los modificadores para el facet
        const modificadores = [
            { $sort: { fechaInicio: -1 } }, // Ordenamos por fecha de inicio descendente
            { $skip: paginado },
        ]
        // Si se envía un limit, lo agregamos al pipeline
        if (limit) {
            modificadores.push({ $limit: limit }); // Si se envía un limit, lo agregamos al pipeline
        }

        const facet = {}


        // Recorremos los grupos a buscar y armamos el facet
        gruposABuscar.forEach(grupo => {
            // Si el grupo no existe en facetsInformesAuditoria, lo ignoramos
            if (!facetsInformesAuditoria[grupo]) return;
            // Agregamos el grupo al facet
            facet[grupo] = facetsInformesAuditoria[grupo](modificadores)
        });


        // Preparamos el pipeline de agregación
        const pipeline = [
            // Filtro inicial por auditoría
            {
                $match: matchPipeline
            },
            // Proyección inicial para extraer campos relevantes
            {
                $project: {
                    _id: 0,
                    coleccion: "$data.coleccion",
                    descripcion: "$data.descripcion",
                    estadoFin: "$data.estadoFin",
                    usuarioId: "$data.idAuditor",
                    fechaInicioRaw: "$data.fechaInicio",
                    fechaFinRaw: "$data.fechaFin"
                }
            },
            {
                $addFields: {
                    fechaInicio: { $toDate: "$fechaInicioRaw" },
                    fechaFin: { $toDate: "$fechaFinRaw" },
                    // Calculamos los minutos transcurridos entre fechaInicio y fechaFin
                    minutosTranscurridos: {
                        $divide: [
                            { $subtract: [{ $toDate: "$fechaFinRaw" }, { $toDate: "$fechaInicioRaw" }] },
                            60_000       // milisegundos → minutos
                        ]
                    }
                }
            },
            // Concatenamos el nombre del usuario auditor
            {
                $lookup: {
                    from: "usuarioAdministracion",
                    let: { auditorId: { $toObjectId: "$usuarioId" } },
                    pipeline: [
                        { $match: { $expr: { $eq: ["$_id", "$$auditorId"] } } },
                        {
                            $project: {
                                _id: 0,
                                nombre: "$data.nombre",
                                apellido: "$data.apellido"
                            }
                        },
                        {
                            $addFields: {      // Creamos el campo fullName con el nombre y apellido
                                fullName: {
                                    $trim: {
                                        input:
                                        {
                                            $concat: [
                                                { $ifNull: ["$nombre", ""] },
                                                " ",
                                                { $ifNull: ["$apellido", ""] }
                                            ]
                                        }
                                    }
                                }
                            }
                        }
                    ],
                    as: "auditor"
                }
            },
            { $set: { usuarioNombre: { $ifNull: [{ $arrayElemAt: ["$auditor.fullName", 0] }, "—"] } } }, // Si no hay auditor, ponemos un guion
            { $unset: "auditor" }, // Eliminamos el campo auditor ya que no lo necesitamos

            // Redondeamos los minutos transcurridos a 2 decimales
            { $set: { minutosTranscurridos: { $round: ["$minutosTranscurridos", 2] } } },

            // Creamos los dos keys que va a responder el facet
            {
                $facet: {

                    ...facet,

                    totalItems: [
                        { $count: "total" }
                    ]
                }
            },
            {
                $project: {
                    datos: 1,
                    estadisticas: 1,
                    // $arrayElemAt saca el primer elemento de totalItems.total
                    totalItems: {
                        // Si totalItems está vacío, dejamos 0 en vez de null
                        $ifNull: [
                            { $arrayElemAt: ["$totalItems.total", 0] },
                            0
                        ]
                    }
                }
            }
        ];

        let db = await new mongodb.MongoConexion().initDb(urlMongo);

        const resultado = await db.collection(COLECCIONES.INFORME_AUDITORIAS).aggregate(pipeline).toArray();


        return {
            ok: true,
            data: resultado,
            msj: 'Informe de auditoria generado correctamente'
        }
    } catch (error) {
        console.log("Error en obtieneInformeAuditoria: ", error);
        return {
            ok: false,
            msj: 'Ocurrió un error al generar el informe de auditoría',
            data: null
        }


    }
}


const validaPermisosInformeAuditoria = async ({ sesionToken }) => {
    try {
        const { urlMongo, coleccion, _id } = sesionToken

        // Analizamos si esa coleccion del token tiene permisos para auditar
        if (coleccion !== COLECCIONES.COLECCION_USUARIO_PERMITIDO_PARA_AUDITAR) {
            return {
                ok: false,
                msj: 'Error: No tienes permiso para obtener informes de auditoria.',
            }
        }

        // Obtenemos el usuario que esta realizando la peticion
        const consultaGet = { _id: _id, 'data.tipoUsuario': { $in: ['A', 'R'] } }
        const usuarioAdministrador = await getColeccionKey(JSON.stringify(consultaGet), coleccion, null, '1', null, null, null, null, urlMongo);
        // Si no se encuentra el registro se retorna error
        if ((usuarioAdministrador && usuarioAdministrador.length == 0) || (usuarioAdministrador && typeof usuarioAdministrador[0] == 'string' && usuarioAdministrador[0] == 'error')) {
            return {
                ok: false,
                msj: 'Error: No tienes permiso para obtener informes de auditoria.',
            }
        }

        return {
            ok: true,
            msj: 'Permisos validados correctamente'
        }

    } catch (error) {
        return {
            ok: false,
            msj: 'Error al validar permisos para obtener informes de auditoria',
        }
    }
}


// Controller que obtiene el informe de auditoria
const getInformeAuditoria = async (req, res) => {
    try {
        const { idAuditores, fechaDesde, fechaHasta, limit = 25, skip = 0 } = req.body
        const { urlMongo } = req.body.sesionToken

        // Verificamos si el usuario tiene permisos para obtener el informe de auditoria
        const rtaValidaPermisos = await validaPermisosInformeAuditoria({ sesionToken: req.body.sesionToken })
        if (!rtaValidaPermisos.ok) {
            return res.status(400).json(await armaReturn(105, rtaValidaPermisos.msj, ''))
        }

        // De lo contrario realizamos el informe de auditoria
        const rtaInformeAuditoria = await obtieneInformeAuditoria({
            idAuditores,
            fechaDesde,
            fechaHasta,
            limit,
            skip,
            urlMongo
        })

        if (!rtaInformeAuditoria.ok) {
            return res.status(400).json(await armaReturn(400, rtaInformeAuditoria.msj, ''))
        }

        res.status(200)
        res.json(await armaReturn(200, rtaInformeAuditoria.msj, rtaInformeAuditoria.data))
    } catch (error) {
        console.log('Error en getInformeAuditoria: ', error);
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


// Genera el csv del informe de auditoria
const generaPdfInformeController = async (req, res) => {
    try {
        const { idAuditores, fechaDesde, fechaHasta, gruposABuscar } = req.body
        const { urlMongo } = req.body.sesionToken

        if (!fechaDesde || !fechaHasta) {
            return res.status(400).json(await armaReturn(105, 'Debe enviar las fechas desde y hasta para generar el informe', ''))
        }

        if (gruposABuscar) {
            // Validamos que los grupos a buscar sean validos
            const gruposValidos = gruposABuscar.every(grupo => Object.keys(facetsInformesAuditoria).includes(grupo))
            if (!gruposValidos) {
                return res.status(400).json(await armaReturn(105, 'Error: Grupo no permitido.', ''))
            }
        }

        // Verificamos si el usuario tiene permisos para obtener el informe de auditoria
        const rtaValidaPermisos = await validaPermisosInformeAuditoria({ sesionToken: req.body.sesionToken })
        if (!rtaValidaPermisos.ok) {
            return res.status(400).json(await armaReturn(105, rtaValidaPermisos.msj, ''))
        }

        // Obtiene los datos para generar el informe de auditoria
        const rtaInformeAuditoria = await obtieneInformeAuditoria({
            idAuditores,
            fechaDesde,
            fechaHasta,
            skip: 0,
            urlMongo,
            gruposABuscar
        })

        if (!rtaInformeAuditoria.ok) {
            return res.status(400).json(await armaReturn(400, rtaInformeAuditoria.msj, ''))
        }

        // Verificamos que tengamos datos para generar el informe
        if (!rtaInformeAuditoria.data || rtaInformeAuditoria.data.length === 0 ||
            ((!rtaInformeAuditoria.data[0].datos || rtaInformeAuditoria.data[0].datos.length == 0) &&
                (!rtaInformeAuditoria.data[0].estadisticas || rtaInformeAuditoria.data[0].estadisticas.length == 0))) {
            return res.status(400).json(await armaReturn(400, 'No hay datos para generar el informe de auditoría', ''))
        }


        await generaCSVInforme({ res, datosCSV: rtaInformeAuditoria.data[0] })

    } catch (error) {
        console.log('Error al generar PDF del informe de auditoría: ', error);
        res.status(500).json({ ok: false, msj: 'Error al generar PDF', error });
    }
}

module.exports = {
    historialAuditoria,
    getRegistrosParaAuditar,
    agregaRespuestaAuditoria,
    cancelarAuditoria,
    obtieneFechaArgentina,
    getInformeAuditoria,
    generaPdfInformeController,
    asignaAuditoriaController
}