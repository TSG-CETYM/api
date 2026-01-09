// Controller para hace el registro de usuario
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");
const { armaReturn, getCreadoEl } = require("../helpers/funciones");
const { postColeccion, getColeccionKey, putColeccion } = require("../dataBase/coleccion");
const { generaSignature } = require("../middlewares/validacionToken");
const { sendEmailValidaCorreo } = require("./enviaEmailValidacion");
const { agregaActividadContribuyente, fetchAPI: fetchEndpointsContribuyentes } = require("./trazabilidadym");
const { generaCSVInformeNuevosContibuyentes } = require("../funciones/generaPdfInformeAuditoria");
const { isAppClienteTest } = require("../funciones/determinaAppClienteTest");


const mongodb = require('../dataBase/conexionMongo');

const METODO_ENDPOINT_OBTIENE_ACTIVIDADES = 'GET'
const ENDPOINT_OBTIENE_ACTIVIDADES = (cuit) => `/contribuyente/rentax/${cuit}`

const ENDPOINT_SERVER = {
    POST_COLECCION: 'api/coleccion/',
    POST_COLECCION_PASSWORD: 'api/coleccionPassword/',
}
const COLECCIONES = {
    USUARIO: 'usuario',
    PASSWORD: 'password',
    ACTIVIDAD_VINCULADA_ATM: 'actividadVinculadaATM',
    VALIDACION_IDENTIDAD: 'validacionIdentidad',
    NUEVO_CONTRIBUYENTE_ATM: 'nuevoContribuyenteATM',
    USUARIO_ADMINISTRACION: 'usuarioAdministracion',
}
const STATUS_OK = 200
const ESTADO_WAITING_USUARIOS = 'W'
const METODO_DE_VALIDACION_MANUAL = 'M'
const COLECCIONES_A_CARGAR = [COLECCIONES.USUARIO, COLECCIONES.PASSWORD, COLECCIONES.ACTIVIDAD_VINCULADA_ATM, COLECCIONES.VALIDACION_IDENTIDAD]




/**
 * Funcion para enviar la peticion al servidor 
 * @param {url, token, signature, method, body} param0 
 * @returns 
*/
const sendRequestToServer = async ({ url, token, signature, method, body }) => {
    try {
        const rta = await fetch(`http://localhost:${process.env.PORT}/${url}`, {
            method: method,
            headers: {
                'Content-Type': 'application/json',
                'token': token,
                'signature': signature
            },
            body: JSON.stringify(body)
        })
        return {
            status: rta.status,
            data: await rta.json()
        }
    } catch (error) {
        console.log("Error en sendRequestToServer: ", error);

        return {
            status: 500, data: {
                ...await armaReturn(500, 'error interno en el servidor', '')
            }
        }
    }
}




/**
 * Funcion para validar los datos enviados antes de hacer el registro
 * @param {colecciones, body, urlMongo} 
 * @returns {Promise<{
 * ok: boolean,
 * msj: string
 * }>}
 */
const validaDatos = async ({ colecciones, body, urlMongo }) => {
    try {
        // Itera las colecciones a validar
        for (let i = 0; i < colecciones.length; i++) {
            const coleccion = colecciones[i];
            switch (coleccion) {
                case COLECCIONES.USUARIO:
                    const db = await new mongodb.MongoConexion().initDb(urlMongo);
                    // Analiza que el body tenga los campos necesarios
                    if (!body[coleccion].data || !body[coleccion].data.email || !body[coleccion].data.cuit) return false

                    // Busca en la coleccion de usuario si ya existe un usuario con ese email o cuit
                    const consulta = {
                        '$or': [
                            { 'data.email': body[coleccion].data.email },
                            { 'data.cuit': body[coleccion].data.cuit }
                        ]
                    }

                    const resultadoMongo = await db.collection(COLECCIONES.USUARIO).find(consulta);
                    const resultadoArray = await resultadoMongo.toArray()
                    if (resultadoArray.length > 0) return {
                        ok: false,
                        msj: `Error al validar el usuario: Ya existe un usuario con el email o cuit ingresado`
                    }
                    // Si ya existe un usuario con ese email o cuit retorna el error
                    if (resultadoArray.length > 0) {
                        // Valido si sale mal por el email o por el cuit
                        if (resultadoArray[0].data.cuit == body[coleccion].data.cuit) {
                            return {
                                ok: false,
                                msj: `Error al validar el usuario: Ya existe un usuario con el cuit ingresado`
                            }
                        } else {
                            return {
                                ok: false,
                                msj: `Error al validar el usuario: Ya existe un usuario con el email ingresado`
                            }
                        }
                    }


                    break;

                case COLECCIONES.ACTIVIDAD_VINCULADA_ATM:
                    // Crea un array con todos los ids de las actividades vinculadas


                    const arrayOfIds = body[coleccion].map(actividad => actividad.data.idActividadAtm)
                    // Analizo si tengo 2 veces el mismo id. Primero hacemos un Set, eliminando duplicados,
                    // luego comparamos con el length del array original
                    if (new Set(arrayOfIds).size !== arrayOfIds.length) return {
                        ok: false,
                        msj: `Error al validar las actividades vinculadas: Existen actividades vinculadas duplicadas`
                    }
                    break;
                case COLECCIONES.VALIDACION_IDENTIDAD:
                    // Analiza que el body tenga los campos necesarios

                    if (!body[coleccion].data || !body[coleccion].data.metodoDeValidacion) return {
                        ok: false,
                        msj: `Error al validar la validacion de identidad: Faltan el datos necesarios`
                    }
                    break;
            }


        }
        return {
            ok: true,
            msj: 'ok',
            data: {}
        }
    } catch (error) {
        console.log("error: ", error);
        return {
            ok: false,
            msj: 'Error al validar datos'
        }
    }
}


/**.
 * Funcion para cambiar el estado de un usuario a W
 * @param {idUsuario, body, urlMongo}
 * @returns {Promise<{
 * ok: boolean,
 * msj: string,
 * data: { operacionRealizada: {}}}>} 
 */
const cambiaEstadoUsuario = async ({ idUsuario, body, urlMongo }) => {
    try {
        const creadoEl = await getCreadoEl()
        const dataUpdate = { estado: ESTADO_WAITING_USUARIOS }
        const rtaPut = await putColeccion(COLECCIONES.USUARIO, idUsuario, null, { data: dataUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion);
        if (rtaPut && rtaPut.error) return { ok: false, msj: 'Error al cambiar el estado del usuario' }
        return {
            ok: true,
            msj: 'ok',
            data: {
                operacionRealizada: {
                    coleccion: COLECCIONES.USUARIO,
                    operacion: 'PUT',
                    id: idUsuario,
                    rtaOperacion: rtaPut.data
                }
            }
        }
    } catch (error) {
        console.log(error);
        return { ok: false, msj: 'Error al cambiar el estado del usuario' }
    }
}

/**.
 * Funcion para cargar los nuevos perfiles de un usuario
 * @param {idUsuario, nuevosPerfiles, urlMongo, body}
 * @returns {Promise<{
 * ok: boolean,
 * msj: string,
 * data: { operacionRealizada: {}}}>} 
 */
const agregaPerfilesUsuario = async ({ idUsuario, nuevosPerfiles, urlMongo, body }) => {
    try {
        const creadoEl = await getCreadoEl()
        const dataUpdate = { 'data.perfilUsuario': nuevosPerfiles }
        const rtaPut = await putColeccion(COLECCIONES.USUARIO, idUsuario, null, { data: dataUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion);
        if (rtaPut && rtaPut.error) return { ok: false, msj: 'Error al agregar los nuevos perfiles' }
        return {
            ok: true,
            msj: 'ok',
            data: {
                operacionRealizada: {
                    coleccion: COLECCIONES.USUARIO,
                    operacion: 'PUT',
                    id: idUsuario,
                    rtaOperacion: rtaPut.data
                }
            }
        }
    } catch (error) {
        console.log(error);
        return { ok: false, msj: 'Error al agregar los nuevos perfiles' }
    }
}





// Controller encargado de realizar el registro de usuarios de la app de yerba
const registroUsuario = async (req, res) => {
    try {
        const { usuario, password, actividadVinculadaATM, validacionIdentidad } = req.body

        // Verifica que se envien todos los campos necesarios para hacer un registo
        if (!usuario || !password || !actividadVinculadaATM || !validacionIdentidad || !Array.isArray(actividadVinculadaATM) || actividadVinculadaATM.length == 0) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }

        const urlMongo = req.body.sesionToken.urlMongo
        const idSesionUser = req.body.sesionToken.idSesion // Obtiene el id de session del usuario para generar la signature
        let url = ENDPOINT_SERVER.POST_COLECCION // Url que se va a utilizar para hacer la request al server

        let debeCambiarEstadoUsuario = false // Variable que indica si se debe cambiar el estado del usuario a W
        let idUsuario = '' // id del usuario que se va a registrar
        let body = []  // Array que contendra los body a enviar al server
        let signature = [] // Array que contendra las signature a enviar al server

        // Validamos las colecciones a cargar antes de empezar a hacer el registro
        const rtaValidaDatos = await validaDatos({ colecciones: COLECCIONES_A_CARGAR, body: req.body, urlMongo })

        // Si ocurre un error en la validacion de datos devolvemos el error
        if (!rtaValidaDatos.ok) {
            res.status(400);
            const rtaReturn = await armaReturn(400, rtaValidaDatos.msj, '')
            return res.json(rtaReturn)
        }



        for (let i = 0; i < COLECCIONES_A_CARGAR.length; i++) {
            const nombreColeccion = COLECCIONES_A_CARGAR[i]; //coleccion a cargar
            url = ENDPOINT_SERVER.POST_COLECCION // URL para realizar post tradicionales
            switch (nombreColeccion) {
                case COLECCIONES.USUARIO:
                    body.push(req.body[nombreColeccion])
                    signature.push(generaSignature(JSON.stringify(req.body[nombreColeccion]), idSesionUser, 35))
                    break;
                case COLECCIONES.ACTIVIDAD_VINCULADA_ATM:
                    // Recorremos la actividadVinculadaATM
                    for (let j = 0; j < req.body[nombreColeccion].length; j++) {
                        const actividadBody = req.body[nombreColeccion][j];
                        actividadBody.data.idUsuario = idUsuario // A cada actividad le asignamos el id del usuario
                        body.push(actividadBody)
                        signature.push(generaSignature(JSON.stringify(actividadBody), idSesionUser, 35))
                    }
                    break;
                case COLECCIONES.PASSWORD:
                    url = ENDPOINT_SERVER.POST_COLECCION_PASSWORD
                    req.body[nombreColeccion]._id = idUsuario  // Asignamos el id del usuario al password
                    body.push(req.body[nombreColeccion])
                    signature.push(generaSignature(JSON.stringify(req.body[nombreColeccion]), idSesionUser, 35))
                    break;
                case COLECCIONES.VALIDACION_IDENTIDAD:
                    req.body[nombreColeccion].data.idUsuario = idUsuario // Asignamos el id del usuario

                    // Si el metodo de validacion se hace manual, cambiamos el estado del usuario a W
                    if (req.body[nombreColeccion].data.metodoDeValidacion == METODO_DE_VALIDACION_MANUAL) debeCambiarEstadoUsuario = true

                    body.push(req.body[nombreColeccion])
                    signature.push(generaSignature(JSON.stringify(req.body[nombreColeccion]), idSesionUser, 35))
                    break;
            }

            // recorremos los body a enviar al server
            for (let i = 0; i < body.length; i++) {
                const bodyToSend = body[i]; // body a enviar      
                const signatureToSend = signature[i]; // Generamos la firma de ese body
                // Hacemos la request al server
                const rta = await sendRequestToServer({ url, token: req.headers.token, signature: signatureToSend, method: 'POST', body: bodyToSend })
                // Si la respuesta no es 200, devolvemos la respuesta
                if (rta.status != STATUS_OK) {
                    res.status(rta.status)
                    return res.json(rta.data)
                }
                // Si se trata de un usuario, guardamos el id
                if (nombreColeccion == COLECCIONES.USUARIO) {
                    idUsuario = rta.data.data[0]._id.toString()
                }
            }
            // Limpia el body y la signature
            body = []
            signature = []
        }


        // Si se debe cambiar el estado del usuario a W, lo cambiamos
        if (debeCambiarEstadoUsuario) {
            const rtaCambiaEstado = await cambiaEstadoUsuario({ idUsuario, body: req.body, urlMongo })
            if (!rtaCambiaEstado.ok) {
                res.status(400);
                const rtaReturn = await armaReturn(400, 'Error al cambiar estado usuario a W', '')
                return res.json(rtaReturn)
            }

            // Elimina la cache de las colecciones afectadas
            eliminaCacheAColeccionesAfectadas({ operaciones: [rtaCambiaEstado.data.operacionRealizada] })

            // Notifica por socket a las colecciones afectadas
            notificaAColeccionesAfectadas({ operaciones: [rtaCambiaEstado.data.operacionRealizada], urlMongo: urlMongo })

        } else {
            // Si el usuario tiene un estado diferente a W, enviamos un correo de validacion
            // Obtiene un token para enviar el correo de validacion
            sendEmailValidaCorreo({
                idUsuario,
                email: req.body[COLECCIONES.USUARIO].data.email,
                idAppCliente: req.body.sesionToken.idAppCliente,
                denominacion: req.body[COLECCIONES.USUARIO].data.denominacion
            })
        }


        // Si todo sale bien devolvemos un 200
        res.status(200);
        const rtaReturn = await armaReturn(200, 'ok', '')
        return res.json(rtaReturn)

    } catch (error) {
        console.log('error: ', error);

        res.status(500);
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}





// Controller encargado de registrar nuevas actividades ATM
const registraNuevasActividades = async (req, res) => {
    try {
        const { actividadVinculadaATM, nuevosPerfiles } = req.body

        // Verifica que se envien todos los campos necesarios para hacer un registo
        if (!actividadVinculadaATM || !Array.isArray(actividadVinculadaATM) || actividadVinculadaATM.length == 0
            || !nuevosPerfiles || !Array.isArray(nuevosPerfiles) || nuevosPerfiles.length == 0) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }

        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas
        const urlMongo = req.body.sesionToken.urlMongo
        const idUser = req.body.sesionToken._id; // Obtiene el id user
        const idSesionUser = req.body.sesionToken.idSesion // Obtiene el id de session del usuario para generar la signature
        let url = ENDPOINT_SERVER.POST_COLECCION // Url que se va a utilizar para hacer la request al server

        const actividadesConError = [] // Array que contendra las actividades con error

        // Antes de realizar la iteracion de las actividades a registrar
        // Obtenemos las actividades que ya tiene el usuario
        let consultaGet = {
            "data.idUsuario": idUser,
            "estado": "A",
        }

        const actividadesVinculadasActivas = await getColeccionKey(JSON.stringify(consultaGet), COLECCIONES.ACTIVIDAD_VINCULADA_ATM, null, null, null, null, null, null, urlMongo);
        if (actividadesVinculadasActivas && typeof actividadesVinculadasActivas[0] == 'string' && actividadesVinculadasActivas[0] == 'error') {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Error al buscar.', '')
            return res.json(rtaReturn)
        }
        // Eliminamos el ultimo elemento del array, ya que es el que contiene el total
        if (actividadesVinculadasActivas && actividadesVinculadasActivas.length > 0) actividadesVinculadasActivas.pop()

        // Obtenemos los codigos de actividades ya cargadas
        const codigosActividadesYaCargadas = actividadesVinculadasActivas.map(actividad => actividad.data.idActividadAtm)



        let nuevaActividadCargada = false // Bandera para saber si se cargo una nueva actividad

        // Iteramos las actividades a registrar
        for (let i = 0; i < actividadVinculadaATM.length; i++) {
            const actividadBody = actividadVinculadaATM[i];
            // Si la actividad ya esta cargada y en estado A, la saltamos
            if (codigosActividadesYaCargadas.includes(actividadBody.data.idActividadAtm)) {
                continue;
            }
            // Generamos la signature
            const signature = generaSignature(JSON.stringify(actividadBody), idSesionUser)
            // Hacemos la request al server
            const rta = await sendRequestToServer({ url, token: req.headers.token, signature, method: 'POST', body: actividadBody })
            // Si la respuesta no es 200, agregamos la actividad al array de actividades con error
            if (rta.status != STATUS_OK) {
                actividadesConError.push({ [actividadBody.data.idActividadAtm]: rta.data }) // Agregamos la actividad con error
            } else if (!nuevaActividadCargada) {
                nuevaActividadCargada = true // Si la actividad se cargo correctamente, marcamos la bandera
            }
        }

        // Validamos si se cargo alguna actividad nueva, si no es el caso, devolvemos un 200
        if (!nuevaActividadCargada) {
            const msj = actividadesConError.length > 0 ? 'Algunas actividades no se pudieron cargar.' : 'ok'
            const status = actividadesConError.length > 0 ? 400 : 200

            res.status(status);
            const rtaReturn = await armaReturn(status, msj, { actividadesConError })
            return res.json(rtaReturn)
        }

        // Una vez finalizamos el registro de actividades, reorganizamos los perfiles de usuario
        // Creamos una conexion a mongo atomica para realizar la consulta
        const mongoClient = {}
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });
        const creadoEl = await getCreadoEl()

        const rtaAdministraPerfiles = await administraPerfilesDeUsuario({
            idUsuario: idUser,
            body: req.body,
            mongoClient: mongoClient,
            creadoEl: creadoEl,
            urlMongo
        })



        if (!rtaAdministraPerfiles.ok) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Error al administrar los perfiles de usuario', { actividadesConError })
            return res.json(rtaReturn)
        }
        datosDeOperacionesRealizadas.push(...rtaAdministraPerfiles.data.datosDeOperacionesRealizadas) // Agregamos las operaciones realizadas al array de operaciones

        // Una vez reorganizados los perfiles, debemos cargar las actividades en ATM (internamente la funcion busca si el usuario tiene un perfil de ATM)
        const rtaCargaActividadesEnATM = await cargaActividadesEnATM({
            idUsuario: idUser,
            body: req.body,
            creadoEl,
            mongoClient: mongoClient,
            urlMongo
        })
        if (!rtaCargaActividadesEnATM.ok && !rtaCargaActividadesEnATM.data.usuarioNoActivo) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Error al cargar las actividades en ATM', { actividadesConError })
            return res.json(rtaReturn)
        }

        // Agregamos las operaciones realizadas al array de operaciones
        if (rtaCargaActividadesEnATM.ok) datosDeOperacionesRealizadas.push(...rtaCargaActividadesEnATM.data.datosDeOperacionesRealizadas)

        // Agregamos las actividades con error al array de actividades con error
        if (rtaCargaActividadesEnATM.data && rtaCargaActividadesEnATM.data.actividadesConError) {
            actividadesConError.push(...rtaCargaActividadesEnATM.data.actividadesConError)
        }



        // Si todo sale bien, hacemos commit a la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: datosDeOperacionesRealizadas, urlMongo: urlMongo })

        // Si hubo actividades con error, devolvemos un 400
        if (actividadesConError.length > 0) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'Ocurrio un error al guardar algunas actividades.', { actividadesConError })
            return res.json(rtaReturn)
        }

        // Si todo sale bien devolvemos un 200
        res.status(200);
        const rtaReturn = await armaReturn(200, 'ok', '')
        return res.json(rtaReturn)


    } catch (error) {
        console.log(error);

        res.status(500);
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}



const administraPerfilesDeUsuario = async ({ idUsuario, body, mongoClient, creadoEl, urlMongo }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas
        // Primero buscamos las actividades vinculadas del usuario en estado A y si son del modulo CeTYM con transferido = S
        let consultaGet = {
            "data.idUsuario": idUsuario,
            "estado": "A",
            $or: [
                { "data.transferido": "S", "data.plataformaOrigen": "CeTYM" },  //Las que esten transferidas y son del modulo CeTYM
                { "data.plataformaOrigen": { "$ne": "CeTYM" } } // Las que no son del modulo CeTYM
            ]
        }
        const concatenar = { from: "actividadATM", localField: "data.idActividadAtm", foreignField: "_id", as: "actividadATM" }
        const actividadesVinculadas = await getColeccionKey(JSON.stringify(consultaGet), COLECCIONES.ACTIVIDAD_VINCULADA_ATM, null, null, null, JSON.stringify(concatenar), null, null, urlMongo, mongoClient);
        // Si arroja un error, devolvemos el error
        if (actividadesVinculadas && typeof actividadesVinculadas[0] == 'string' && actividadesVinculadas[0] == 'error') {
            return {
                ok: false,
                data: null,
                msj: `Error al obtener el campo actividades vinculadas`
            }
        }

        // Eliminamos el ultimo elemento del array, ya que es el que contiene el total
        if (actividadesVinculadas && actividadesVinculadas.length > 0) actividadesVinculadas.pop()


        const perfilesActividades = actividadesVinculadas.map(actividad => actividad.actividadATM[0].data.perfilUsuario).flat()// Obtenemos los perfiles de las actividades vinculadas
        const perfilesUnicos = [...new Set(perfilesActividades)] // Obtenemos los perfiles unicos
        // Con estos perfiles unicos, hacemos un update al usuario
        const dataUpdate = { 'data.perfilUsuario': perfilesUnicos }
        // Hacemos el update de la actividad vinculada
        const rtaPut = await putColeccion(COLECCIONES.USUARIO, idUsuario, null, { data: dataUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) return { ok: false, msj: 'Error al actualizar los perfiles del usuario' }
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCIONES.USUARIO,
            operacion: 'PUT',
            id: idUsuario,
            rtaOperacion: rtaPut.data
        })

        return {
            ok: true,
            data: {
                datosDeOperacionesRealizadas
            },
            msj: 'ok'
        }

    } catch (error) {
        console.log("error: ", error);
        return {
            ok: false,
            msj: 'Error al administrar los perfiles de usuario'
        }

    }
}


function obtenerFechaFormateadaATM() {
    const hoy = new Date();
    const dia = String(hoy.getDate()).padStart(2, '0');
    const mes = String(hoy.getMonth() + 1).padStart(2, '0'); // Enero es 0
    const anio = hoy.getFullYear();
    return `${dia}/${mes}/${anio}`;
}



// Funcion para buscar las actividades de un contribuyente en ATM
const buscaActividadesEnATM = async ({ cuit }) => {
    try {
        const rta = await fetchEndpointsContribuyentes(
            METODO_ENDPOINT_OBTIENE_ACTIVIDADES,
            ENDPOINT_OBTIENE_ACTIVIDADES(cuit)
        )

        if (rta && rta.data && !rta.data.errors) {
            const codigosActividades = rta.data.actividades.map(item => `${item.codActividad}`) // Obtenemos los codigos de actividades
            return {
                ok: true,
                data: codigosActividades,
            }
        }

        return {
            ok: false,
            data: rta,
        }


    } catch (error) {
        console.log('Error al obtener las actividades de ATM: ', error);
        return {
            ok: false,
            data: error,
        }

    }
}

const cargaActividadesEnATM = async ({ idUsuario, body, mongoClient, creadoEl, urlMongo }) => {
    try {
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Primero buscamos al usuario para saber si el mismo ya esta Activo y tiene un perfil de ATM
        let consultaGet = { "_id": idUsuario, "estado": "A", 'data.usuarioEnATM': "S" }
        let dataUsuario = await getColeccionKey(JSON.stringify(consultaGet), COLECCIONES.USUARIO, null, null, null, null, null, null, urlMongo, mongoClient);
        if ((dataUsuario && dataUsuario.length == 0) || (dataUsuario && typeof dataUsuario[0] == 'string' && dataUsuario[0] == 'error')) {
            return {
                ok: false,
                data: { usuarioNoActivo: true },
                msj: `Error al obtener el usuario, no está activo o no tiene un perfil de ATM`
            }
        }
        dataUsuario = dataUsuario[0] // Obtenemos el primer elemento del array que es el usuario

        // Luego debemos hacer una busqueda de las actividades vinculadas del usuario
        // Las cuales sean del modulo CeTYM y el campo transferido sea diferente a S
        consultaGet = { "data.transferido": { "$ne": "S" }, "data.idUsuario": idUsuario, "estado": "A" }
        const concatenar = { from: "actividadATM", localField: "data.idActividadAtm", foreignField: "_id", as: "actividadATM" }

        const actividadesVinculadas = await getColeccionKey(JSON.stringify(consultaGet), COLECCIONES.ACTIVIDAD_VINCULADA_ATM, null, null, null, JSON.stringify(concatenar), null, null, urlMongo, mongoClient);
        // Si arroja un error, devolvemos el error
        if (actividadesVinculadas && typeof actividadesVinculadas[0] == 'string' && actividadesVinculadas[0] == 'error') {
            return {
                ok: false,
                data: null,
                msj: `Error al obtener el campo actividades vinculadas`
            }
        }
        // Eliminamos el ultimo elemento del array, ya que es el que contiene el total
        if (actividadesVinculadas && actividadesVinculadas.length > 0) actividadesVinculadas.pop()

        const actividadesConError = []

        // Antes de recorrer las actividades a cargar, hacemos una busqueda en ATM para ver si el usuario ya tiene actividades cargadas
        const rtaBuscaActividades = await buscaActividadesEnATM({ cuit: dataUsuario.data.cuit })
        // Guarda el log de la busqueda de actividades en ATM
        body.yerbaLog = Array.isArray(body.yerbaLog) ? body.yerbaLog : [];
        body.yerbaLog.push({
            metodoLlamado: 'buscaActividadesEnATM',
            bodySend: { cuit: dataUsuario.data.cuit },
            bodyResponse: rtaBuscaActividades,
        });

        // Si la busqueda fue exitosa, guardamos los codigo de actividades ya cargadas en ATM TODO
        const actividadesYaCargadasEnATM = rtaBuscaActividades.ok ? rtaBuscaActividades.data : [] // Si la busqueda fue exitosa, guardamos los codigos de actividades ya cargadas en ATM

        // Luego recorremos las actividades vinculadas y las agregamos a ATM
        const fechaVigenciaDesde = obtenerFechaFormateadaATM()
        for (let i = 0; i < actividadesVinculadas.length; i++) {
            const actividad = actividadesVinculadas[i];
            // Si el codigo de actividad es menor a 5, le agregamos un 0 al principio
            const codigoActividad = actividad.actividadATM[0].data.codigoAtm.length == 5 ? `0${actividad.actividadATM[0].data.codigoAtm}` : actividad.actividadATM[0].data.codigoAtm
            // Preguntamos si la actividad ya esta cargada en ATM
            let actividadCargadaEnATM = actividadesYaCargadasEnATM.includes(codigoActividad) || actividadesYaCargadasEnATM.includes(`${actividad.actividadATM[0].data.codigoAtm}`)

            let actividadYaExisteEnATM = actividadCargadaEnATM // Bandera para saber si la actividad ya existe en ATM

            // Auxiliares para manejar la respuesta de la API de ATM
            let actividadAgregada = false // Bandera para saber si la actividad se cargo correctamente en ATM
            let rtaATM = null // Variable para guardar la respuesta de la API de ATM
            let datosToSendAtm = null // Payload que se enviara a ATM

            const dataUpdate = {} // Payload para el update de la actividad vinculada

            // Si no existe la actividad en ATM, llamamos al endpoint de ATM para cargar la actividad
            if (!actividadYaExisteEnATM) {
                // Carga el payload que se enviara a ATM
                datosToSendAtm = {
                    cuit: dataUsuario.data.cuit,
                    actividades: [
                        {
                            inscripcion: dataUsuario.data.cuit,
                            codActividad: codigoActividad,
                            codArticulo: "0",
                            fechaVigenciaDesde,
                            fechaVigenciaHasta: null
                        }
                    ]
                }

                // TODO ATM - Aqui llamar al metodo y poner actividadYaExisteEnATM en true. Tengo el body completo
                const isAppTest = isAppClienteTest({
                    appClienteId: body.sesionLog.idAppCliente,
                })

                // Si no es una app de test, llamamos a la API de ATM
                if (!isAppTest) {
                    // LLamamos a la API de ATM para cargar la actividad
                    rtaATM = await agregaActividadContribuyente(datosToSendAtm)

                    body.yerbaLog = Array.isArray(body.yerbaLog) ? body.yerbaLog : [];
                    body.yerbaLog.push({
                        metodoLlamado: 'agregaActividadContribuyente',
                        bodySend: datosToSendAtm,
                        bodyResponse: rtaATM,
                    });
                    // Analizamos la respuesta: 
                    // - Si viene con error pero el error es de que la actividad ya existe, lo tomamos como que se cargo la misma
                    // - De lo contrario, lo tomamos como un error y marcamos una bandera


                    // Analiza si la respuesta indica que la actividad ya existe o si la respuesta indica que la actividad se cargo correctamente
                    actividadYaExisteEnATM = rtaATM.error && rtaATM.error.errors && Array.isArray(rtaATM.error.errors) && rtaATM.error.errors[0].Error.toLowerCase().includes('ya existe la actividad')
                    actividadAgregada = rtaATM.ok && rtaATM.data && rtaATM.data.status && rtaATM.data.status.toLowerCase() == "success"
                } else {
                    // Si es una app de test, simulamos que la actividad ya existe en ATM
                    actividadYaExisteEnATM = true
                }




            }

            // Si la actividad se cargo correctamente o ya existe, la marcamos como cargada
            if (actividadAgregada || actividadYaExisteEnATM) {
                dataUpdate['data.transferido'] = "S" // Marcamos la actividad como transferida
            } else {
                // Si ocurrio cualquier otro error, cargamos ese id de actividad con error
                actividadesConError.push({ [codigoActividad]: rtaATM })
                dataUpdate['data.observacionTransferencia'] = {
                    'dataSendATM': datosToSendAtm,
                    'rtaATM': rtaATM
                }
                // Debemos hacer update de la actividad vinculada para marcarla en estado B
                dataUpdate['estado'] = "B"
            }

            // Hacemos el update de la actividad vinculada
            const rtaPut = await putColeccion(COLECCIONES.ACTIVIDAD_VINCULADA_ATM, actividad._id.toString(), null, { data: dataUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) return { ok: false, msj: 'Error al actualizar las actividades vinculadas' }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCIONES.ACTIVIDAD_VINCULADA_ATM,
                operacion: 'PUT',
                id: actividad._id.toString(),
                rtaOperacion: rtaPut.data
            })

        }
        // Validamos si hubieron actividades con error, si es asi, debemos actualizar el array de actividades vinculadas del usuario
        const reAdministraPerfiles = await administraPerfilesDeUsuario({ idUsuario, body, mongoClient, creadoEl, urlMongo })
        if (!reAdministraPerfiles.ok) return reAdministraPerfiles
        datosDeOperacionesRealizadas.push(...reAdministraPerfiles.data.datosDeOperacionesRealizadas)

        return {
            ok: true,
            data: {
                datosDeOperacionesRealizadas,
                actividadesConError
            },
            msj: 'ok'
        }

    } catch (error) {
        console.log("Error en cargaActividadesEnATM: ", error);
        return {
            ok: false,
            msj: 'Error al cargar las actividades en ATM'
        }
    }
}


const obtieneNuevosContribuyentesATM = async ({ fechaDesde, fechaHasta, urlMongo }) => {
    try {
        // Preparmos el pipeline para obtener los registros de auditoria
        // Por defecto preguntamos si los key de fechas existen y no esten vacíos
        const matchPipeline = {
            "data.fechaCreacionContribuyente": { $exists: true, $ne: "" }
        }
        // Si se envian fechas, las agregamos al matchPipeline
        if (fechaDesde) {
            matchPipeline["data.fechaCreacionContribuyente"] = {
                ...matchPipeline["data.fechaCreacionContribuyente"],
                $gte: new Date(fechaDesde)
            };
        }
        if (fechaHasta) {
            // Seteamos la fecha hasta como el final del día
            matchPipeline["data.fechaCreacionContribuyente"] = {
                ...matchPipeline["data.fechaCreacionContribuyente"],
                $lte: new Date(fechaHasta)
            };
        }



        // Preparamos el pipeline de agregación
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
                $lookup: {
                    from: "actividadVinculadaATM",
                    let: { idUsuario: "$data.idUsuario" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$data.idUsuario", "$$idUsuario"] },
                                        { $eq: ["$estado", "A"] },
                                        { $eq: ["$data.transferido", "S"] }
                                    ]
                                }
                            }
                        }
                    ],
                    as: "actUser"
                }
            },
            {
                $lookup: {
                    from: "certificadoA",
                    let: { idUsuario: "$data.idUsuario" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$data.idUsuario", "$$idUsuario"] },
                                        { $eq: ["$estado", "A"] }
                                    ]
                                }
                            }
                        },
                        { $limit: 1 },
                        { $project: { _id: 1 } }
                    ],
                    as: "certA"
                }
            },
            {
                $addFields: { tieneCertificadoA: { $gt: [{ $size: "$certA" }, 0] } }
            },
            // Descomponer actUser para lookup a actividadATM
            {
                $unwind: {
                    path: "$actUser",
                    preserveNullAndEmptyArrays: true
                }
            },
            {
                $addFields: {
                    idActividadATMObjectId: {
                        $cond: [
                            { $ifNull: ["$actUser.data.idActividadAtm", false] },
                            { $toObjectId: "$actUser.data.idActividadAtm" },
                            null
                        ]
                    }
                }
            },
            {
                $lookup: {
                    from: "actividadATM",
                    localField: "idActividadATMObjectId",
                    foreignField: "_id",
                    as: "actividadATM"
                }
            },
            // Descomponer para extraer cada descripcionActividadAtm
            {
                $unwind: {
                    path: "$actividadATM",
                    preserveNullAndEmptyArrays: true
                }
            },
            {
                $group: {
                    _id: "$_id",
                    fechaCreacionContribuyente: { $first: "$data.fechaCreacionContribuyente" },
                    denominacion: { $first: { $arrayElemAt: ["$usuario.data.denominacion", 0] } },
                    CUIT: { $first: { $arrayElemAt: ["$usuario.data.cuit", 0] } },
                    actividadesATM: {
                        $addToSet: {
                            descripcionActividadAtm: "$actividadATM.data.descripcionActividadAtm",
                            codigoAtm: "$actividadATM.data.codigoAtm"
                        }
                    },
                    descripcionActividadAtm: { $addToSet: "$actividadATM.data.descripcionActividadAtm" },
                    tieneCertificadoA: { $first: "$tieneCertificadoA" }
                }
            },
            {
                $project: {
                    _id: 0,
                    fechaCreacionContribuyente: 1,
                    denominacion: 1,
                    CUIT: 1,
                    descripcionActividadAtm: 1,
                    actividadesATM: 1,
                    tieneCertificadoA: 1
                }
            },
            {
                $sort: { fechaCreacionContribuyente: -1 }
            }
        ]

        let db = await new mongodb.MongoConexion().initDb(urlMongo);

        const resultado = await db.collection(COLECCIONES.NUEVO_CONTRIBUYENTE_ATM).aggregate(pipeline).toArray();


        return {
            ok: true,
            data: resultado,
            msj: 'Informe de nuevos contribuyentes obtenido correctamente'
        }
    } catch (error) {
        console.log("Error en obtieneNuevosContribuyentesATM: ", error);
        return {
            ok: false,
            msj: 'Ocurrió un error al generar el informe de auditoría',
            data: null
        }
    }
}








const generaReporteNuevosContribuyentesATM = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta } = req.body
        const { urlMongo } = req.body.sesionToken

        // Si no se manda fechaDesde y tampoco fechaHasta, devolvemos un error
        if (!fechaDesde && !fechaHasta) {
            res.status(400);
            const rtaReturn = await armaReturn(400, 'faltan datos para realizar la accion.', '')
            return res.json(rtaReturn)
        }

        // De lo contrario realizamos el informe de auditoria
        const rtaInformeNuevosContribuyentes = await obtieneNuevosContribuyentesATM({
            fechaDesde,
            fechaHasta,
            urlMongo
        })

        if (!rtaInformeNuevosContribuyentes.ok) {
            return res.status(400).json(await armaReturn(400, rtaInformeNuevosContribuyentes.msj, ''))
        }

        // Verificamos que tengamos datos para generar el informe
        if (!rtaInformeNuevosContribuyentes.data || rtaInformeNuevosContribuyentes.data.length === 0) {
            return res.status(400).json(await armaReturn(400, 'No hay datos para generar el informe', ''))
        }


        await generaCSVInformeNuevosContibuyentes({ res, datosCSV: rtaInformeNuevosContribuyentes.data })


    } catch (error) {
        console.log('Error en generaReporteNuevosContribuyentesATM: ', error);
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}


const obtieneUsuariosReporte = async ({ fechaDesde, fechaHasta, urlMongo }) => {
    try {
        // Preparmos el pipeline para obtener los registros de auditoria
        // Por defecto preguntamos si los key de fechas existen y no esten vacíos
        const matchPipeline = {
            "data.fechaAlta": { $exists: true, $ne: "" },
            'data.usuarioEnATM': "S",
            'estado': { "$ne": "B" }
        }
        // Si se envian fechas, las agregamos al matchPipeline
        if (fechaDesde && fechaDesde !== '') {
            matchPipeline["data.fechaAlta"] = {
                ...matchPipeline["data.fechaAlta"],
                $gte: new Date(fechaDesde)
            };
        }
        if (fechaHasta && fechaHasta !== '') {
            // Seteamos la fecha hasta como el final del día
            matchPipeline["data.fechaAlta"] = {
                ...matchPipeline["data.fechaAlta"],
                $lte: new Date(fechaHasta)
            };
        }


        // Preparamos el pipeline de agregación
        const pipeline = [
            {
                $match: matchPipeline
            },
            {
                $addFields: {
                    idUsuarioSting: { $toString: "$_id" }
                }
            },
            {
                $lookup: {
                    from: "actividadVinculadaATM",
                    let: { idUsuario: "$idUsuarioSting" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$data.idUsuario", "$$idUsuario"] },
                                        { $eq: ["$estado", "A"] },
                                        { $eq: ["$data.transferido", "S"] }
                                    ]
                                }
                            }
                        }
                    ],
                    as: "actUser"
                }
            },
            {
                $lookup: {
                    from: "certificadoA",
                    let: { idUsuario: "$idUsuarioSting" },
                    pipeline: [
                        {
                            $match: {
                                $expr: {
                                    $and: [
                                        { $eq: ["$data.idUsuario", "$$idUsuario"] },
                                        { $eq: ["$estado", "A"] }
                                    ]
                                }
                            }
                        },
                        { $limit: 1 },
                        { $project: { _id: 1 } }
                    ],
                    as: "certA"
                }
            },
            {
                $addFields: { tieneCertificadoA: { $gt: [{ $size: "$certA" }, 0] } }
            },
            // Descomponer actUser para lookup a actividadATM
            {
                $unwind: {
                    path: "$actUser",
                    preserveNullAndEmptyArrays: true
                }
            },
            {
                $addFields: {
                    idActividadATMObjectId: {
                        $cond: [
                            { $ifNull: ["$actUser.data.idActividadAtm", false] },
                            { $toObjectId: "$actUser.data.idActividadAtm" },
                            null
                        ]
                    }
                }
            },
            {
                $lookup: {
                    from: "actividadATM",
                    localField: "idActividadATMObjectId",
                    foreignField: "_id",
                    as: "actividadATM"
                }
            },
            // Descomponer para extraer cada descripcionActividadAtm
            {
                $unwind: {
                    path: "$actividadATM",
                    preserveNullAndEmptyArrays: true
                }
            },
            {
                $group: {
                    _id: "$_id",
                    fechaCreacionContribuyente: { $first: "$data.fechaAlta" },
                    denominacion: { $first: "$data.denominacion" },
                    CUIT: { $first: "$data.cuit" },
                    actividadesATM: {
                        $addToSet: {
                            $cond: [
                                { $ifNull: ["$actividadATM.data.descripcionActividadAtm", false] },
                                {
                                    descripcionActividadAtm: "$actividadATM.data.descripcionActividadAtm",
                                    codigoAtm: "$actividadATM.data.codigoAtm"
                                },
                                "$$REMOVE"
                            ]
                        }
                    },
                    descripcionActividadAtm: {
                        $addToSet: {
                            $cond: [
                                { $ifNull: ["$actividadATM.data.descripcionActividadAtm", false] },
                                "$actividadATM.data.descripcionActividadAtm",
                                "$$REMOVE"
                            ]
                        }
                    },
                    tieneCertificadoA: { $first: "$tieneCertificadoA" }
                }
            },
            {
                $project: {
                    _id: 0,
                    fechaCreacionContribuyente: 1,
                    denominacion: 1,
                    CUIT: 1,
                    descripcionActividadAtm: 1,
                    actividadesATM: 1,
                    tieneCertificadoA: 1
                }
            },
            {
                $sort: { fechaCreacionContribuyente: -1 }
            }
        ]

        let db = await new mongodb.MongoConexion().initDb(urlMongo);

        const resultado = await db.collection(COLECCIONES.USUARIO).aggregate(pipeline).toArray();


        return {
            ok: true,
            data: resultado,
            msj: 'Informe de usuarios obtenido correctamente'
        }
    } catch (error) {
        console.log("Error en obtieneUsuariosReporte: ", error);
        return {
            ok: false,
            msj: 'Ocurrió un error al generar el informe de usuarios',
            data: null
        }
    }
}



const generaReporteUsuarios = async (req, res) => {
    try {
        const { fechaDesde, fechaHasta } = req.body
        const { urlMongo } = req.body.sesionToken
        // Validamos que la coleccion sea valida para generar el informe
        if (req.body.sesionToken.coleccion !== COLECCIONES.USUARIO_ADMINISTRACION) {
            return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para acceder al informe.', ''))
        }
        // De lo contrario realizamos el informe de auditoria
        const rtaInformeNuevosContribuyentes = await obtieneUsuariosReporte({
            fechaDesde,
            fechaHasta,
            urlMongo
        })

        if (!rtaInformeNuevosContribuyentes.ok) {
            return res.status(400).json(await armaReturn(400, rtaInformeNuevosContribuyentes.msj, ''))
        }

        // Verificamos que tengamos datos para generar el informe
        if (!rtaInformeNuevosContribuyentes.data || rtaInformeNuevosContribuyentes.data.length === 0) {
            return res.status(400).json(await armaReturn(400, 'No hay datos para generar el informe', ''))
        }


        await generaCSVInformeNuevosContibuyentes({ res, datosCSV: rtaInformeNuevosContribuyentes.data })


    } catch (error) {
        console.log('Error en generaReporteNuevosContribuyentesATM: ', error);
        res.status(500)
        const rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}




module.exports = {
    registroUsuario,
    registraNuevasActividades,
    cargaActividadesEnATM,
    generaReporteNuevosContribuyentesATM,
    generaReporteUsuarios
}