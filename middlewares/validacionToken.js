const jwt = require('jsonwebtoken');
var CryptoJS = require("crypto-js");
const crypto = require('crypto');
const { getColeccion } = require("../dataBase/coleccion");
const { getSesion } = require("../dataBase/sesion");
const { appClienteGet } = require("../dataBase/appClientes");
const { validaSeguridad } = require("../dataBase/coleccionSeguridad");
const { getUltimoPassword } = require("../dataBase/coleccionPassword");
const { newKeyRedis, findRedis, putRedis } = require('../dataBase/redisChache');
const { guardaCsv666 } = require("./guardaCsv");

const { armaReturn, configuracionColores } = require("../helpers/funciones");


/**
 * Calcula el "time slot" actual.
 * @param {number} validityInSeconds - Duración de cada slot en segundos.
 * @returns {number} El valor del slot actual.
 */
function getCurrentTimeSlot(validityInSeconds_ANT) {
    validityInSeconds = process.env.WINDOWS_SIGNATURE
    const currentUnixTime = Math.floor(Date.now() / 1000); // Obtiene el tiempo actual en segundos
    return Math.floor(currentUnixTime / validityInSeconds) * validityInSeconds;
}



const generaSignature = (body, key, validityInSeconds ) => {
    try {
        let bodyTuncado =  truncarTexto(body,100)
        // VALOR ANTERIOR DEL 3600 process.env.WINDOWS_SIGNATURE
        const timeSlotCurrent = getCurrentTimeSlot(3600); // Obtiene el time slot actual
        const hmacCurrent = crypto.createHmac('sha256', key)
            .update(bodyTuncado + timeSlotCurrent)
            .digest('hex');

        return hmacCurrent
    }catch (error) {
        return null;
    }

}


/**
 * Verifica si el HMAC recibido es válido.
 * Se comprueba con el time slot actual y opcionalmente el slot anterior para permitir cierta tolerancia.
 * @param {string} body - El contenido del body.
 * @param {string} key - La clave secreta.
 * @param {string} givenHMAC - El HMAC recibido para validar.
 * @param {number} validityInSeconds - Duración de validez en segundos.
 * @returns {boolean} True si es válido, false de lo contrario.
 */
 
 
function truncarTexto(texto, longitudMaxima) {
  if (texto.length <= longitudMaxima) {
    return texto;
  }
  return texto.substring(0, longitudMaxima);
}

function verifyTimeBasedHMAC(body, key, givenHMAC, validityInSeconds) {
    try {
        
        
        const hmacCurrent =  generaSignature(body, key, 3600)

        if (!hmacCurrent) return false;
        
        // Comparamos de forma segura
        const bufferGiven = Buffer.from(givenHMAC, 'hex');
        const bufferCurrent = Buffer.from(hmacCurrent, 'hex');

        // Verificamos si coincide con el slot actual
        if (bufferGiven.length === bufferCurrent.length && crypto.timingSafeEqual(bufferGiven, bufferCurrent)) {
            return true;
        }

        return false;
    } catch (error) {
        console.log("error en verifyTimeBasedHMAC: ", error);
        return false;
    }
}

const desencriptaSecuencia = async (valor) => {
    try {
        var bytes = CryptoJS.AES.decrypt(valor, process.env.SECRETORPRIVATEKEY);
        return await JSON.parse(bytes.toString(CryptoJS.enc.Utf8));

    } catch (error) {
        null
    }
}


const validaToken = async (req, res = response, next) => {

    let rtaReturn
    try {
        const urlMap = req.originalUrl.startsWith('/api/mapa/view/'); // Indica si es la url del mapa
        const urlSubeArchivo = req.originalUrl.startsWith('/api/subeArchivo'); // Indica si es la url del subeArchivo

        if (req.headers['content-type'] && req.headers['content-type'].includes('text/plain')) {
            rtaReturn = await armaReturn(100, "valor header(content-type) inválido es del tipo *text/plain*", '')
            res.status(400);
            return res.json(rtaReturn)
        }
        let token = req.header('token');
        if (urlMap) token = req.query.access_token;
        if (!token) {
            rtaReturn = await armaReturn(100, "token no enviado", '')
            res.status(400);
            return res.json(rtaReturn)
        }






        const { idSesion, clientId } = jwt.verify(token, process.env.SECRETORPRIVATEKEY)

        if (!idSesion || !clientId) {
            rtaReturn = await armaReturn(103, "error extrayendo la sesión  al analizar el token", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        // Verifica si es un POST verifica el hash del header signature
        if (req.method == 'POST' && !urlSubeArchivo) {
            const signature = req.headers['signature']
            // Valida si no exista el header de la firma
            if (!signature) {
                res.status(400);
                rtaReturn = await armaReturn(666, "Error inseperado 666", '')
                return res.json(rtaReturn)
            }

            // Verifica la firma enviada
            const verificaFirma = verifyTimeBasedHMAC(JSON.stringify(req.body), idSesion, signature, 35)
            // Si la firma no es válida, retorna un error
            if (!verificaFirma) {
	            guardaCsv666(req)
                console.log("error firma " ,req.url); 
                console.log("signature " ,signature)
                console.log(req.originalUrl)
                console.log(JSON.stringify(req.body))
                res.status(400);
                rtaReturn = await armaReturn(666, "Error inseperado 666", '')
                return res.json(rtaReturn)
            }
        }

        // Verifica si el middleware se aplica a la ruta del mapa
        if (urlMap) {
            return next();
        }


        // busca el token en redis
        let newKeyRedisAdd = await newKeyRedis(["token", token])
        let rtafindRedis = await findRedis(newKeyRedisAdd);
        if (rtafindRedis) {
            req.body.sesionToken = rtafindRedis.sesionToken;
            req.body.sesionLog = rtafindRedis.sesionLog;
            req.body.restablecePasswordMiddleware = rtafindRedis.restablecePasswordMiddleware;

            return next();
        }


        let urlMongo = process.env.MONGODB;

        let appCliente = await appClienteGet(clientId)

        if (appCliente && appCliente[0] && appCliente[0].data.tipo) {

            urlMongo = appCliente[0].data[appCliente[0].data.tipo].mongo
        } else {
            rtaReturn = await armaReturn(104, "error obteniendo los datos de la AppCliente para la sesión", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        // recupera y analiza la sesion enviada en el token
        let rtaSesion = await getSesion(idSesion, urlMongo)
        if (!rtaSesion) {
            // sesion no existe o expirada
            rtaReturn = await armaReturn(103, "la sesión es inexistente o expiro", '')
            res.status(400);
            return res.json(rtaReturn)
        }
        // agrega la sesion al request para el uso del log en las actualizaciones
        const sesionLog = {
            coleccion: rtaSesion.coleccion,
            _id: rtaSesion.idColeccion,
            ipSesion: rtaSesion.ipSesion,
            idAppCliente: rtaSesion.idAppCliente,
            urlMongo: urlMongo,
            tipoLogin: rtaSesion.tipoLogin
        }
        req.body.sesionLog = sesionLog;

        // recupera y analiza la appCleinte de la sesion 
        if (appCliente[0].estado != 'A') {
            rtaReturn = await armaReturn(104, "error en la AppCliente para la sesión (no activa!)", '')
            res.status(400);
            return res.json(rtaReturn)
        }
        const sesionToken = {
            idAppCliente: rtaSesion.idAppCliente,
            appClienteNombre: appCliente[0].data.nombre,
            appClienteLogo: appCliente[0].data.logo,
            appClienteRedirectUri: appCliente[0].data.redirectUrl,
            appClienteScopesAutorizados: rtaSesion.scopeAutorizados,
            idSesion: rtaSesion._id.toString(),
            coleccion: rtaSesion.coleccion,
            _id: rtaSesion.idColeccion,
            urlMongo: urlMongo
        }
        req.body.sesionToken = sesionToken;



        // Pone en false la bandera usada para el restablecimiento de password
        req.body.restablecePasswordMiddleware = false

        // guarda los datos en reis dle token
        let bodyRedis = {};
        bodyRedis.sesionToken = sesionToken;
        bodyRedis.sesionLog = sesionLog;
        bodyRedis.restablecePasswordMiddleware = false;

        putRedis(newKeyRedisAdd, "validaToken", bodyRedis);

        return next();

    } catch (error) {
        rtaReturn = await armaReturn(106, "error al verificar el token... " + error.toString(), '')
        res.status(400);
        return res.json(rtaReturn)
    }
}

const validaTokenPassword = async (req, res = response, next) => {
    let rtaReturn
    try {
        // Obtiene el token de los params
        let { codigo } = req.params;
        if (!codigo) codigo = req.body.codigo

        // Si codigo no existe arroja un error
        if (!codigo) {
            rtaReturn = await armaReturn(100, "codigo no enviado", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        const { _id, coleccion, clientId, creadoEl } = jwt.verify(codigo, process.env.SECRETORPRIVATEKEY)

        if (!coleccion || !clientId || !_id || !creadoEl) {
            rtaReturn = await armaReturn(103, "error extrayendo la sesión  al analizar el token", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        // Obtiene la url de mongo
        let urlMongo = process.env.MONGODB;
        let appCliente = await appClienteGet(clientId)

        if (appCliente && appCliente[0] && appCliente[0].data.tipo) {
            urlMongo = appCliente[0].data[appCliente[0].data.tipo].mongo
        } else {
            rtaReturn = await armaReturn(104, "error obteniendo los datos de la AppCliente para la sesión", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        // verifica el estado de la appCliente
        if (appCliente[0].estado != 'A') {
            rtaReturn = await armaReturn(104, "error en la AppCliente para la sesión (no activa!)", '')
            res.status(400);
            return res.json(rtaReturn)
        }


        const sesionToken = {
            urlMongo: urlMongo,
            _id: _id,
            coleccion: coleccion,
            creadoElUltimoPassword: creadoEl,
            estilos: appCliente[0].data[appCliente[0].data.tipo].estilos
        }

        req.body.sesionToken = sesionToken;
        return next();

    } catch (error) {
        rtaReturn = await armaReturn(106, "error al verificar el token... " + error.toString(), '')
        res.status(400);
        return res.json(rtaReturn)

    }
}

const validaRestablecePassword = async (req, res = response, next) => {
    let valores = {};
    try {
        // Obtiene el token de los params
        valores = await configuracionColores(req.body.sesionToken.estilos)
        let { cdmisiones_password, cdmisiones_password_confirm } = req.body;

        if (!cdmisiones_password || !cdmisiones_password_confirm) {
            return res.render('newPasswordColeccion', {
                inStatus: 400, msj: 'Falta Información para realizar el cambio de contraseña',
                codigo: req.body.codigo,
                ...valores
            });
        }
        if (cdmisiones_password != cdmisiones_password_confirm) {
            return res.render('newPasswordColeccion', {
                inStatus: 500, msj: 'Error en la confirmación de la contraseña',
                codigo: req.body.codigo,
                ...valores
            });
        }
        // Obtengo la password actual del usuario
        let passwordUsuario = await getUltimoPassword(req.body.sesionToken.urlMongo, req.body.sesionToken.coleccion, req.body.sesionToken._id);
        if (!passwordUsuario || !passwordUsuario.password) {
            return res.render('newPasswordColeccion', {
                inStatus: 500, msj: 'Error al verificar password actual',
                codigo: req.body.codigo,
                ...valores
            });
        }

        // Verifica que el creadoEl cuando se creo el link sea igual al creadoEl de la ultima password
        if (req.body.sesionToken.creadoElUltimoPassword != passwordUsuario.creadoEl) {
            return res.render('newPasswordColeccion', {
                inStatus: 500, msj: 'El link ya expiro',
                codigo: req.body.codigo,
                ...valores
            });
        }


        req.body.currentPassword = passwordUsuario.password
        req.body.newPassword = cdmisiones_password
        req.body.restablecePasswordMiddleware = true
        return next();

    } catch (error) {
        return res.render('newPasswordColeccion', {
            inStatus: 500, msj: 'Error interno en el servidor',
            codigo: req.body.codigo,
            ...valores
        });

    }
}

const validaTokenSinRefreshToken = async (req, res = response, next) => {
    let rtaReturn
    try {
        if (req.headers['content-type'] && req.headers['content-type'].includes('text/plain')) {
            rtaReturn = await armaReturn(100, "valor header(content-type) inválido es del tipo *text/plain*", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        const token = req.header('token');
        if (!token) {
            rtaReturn = await armaReturn(100, "token no enviado", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        const { idSesion, clientId } = jwt.verify(token, process.env.SECRETORPRIVATEKEY)

        if (!idSesion || !clientId) {
            rtaReturn = await armaReturn(103, "error extrayendo la sesión  al analizar el token", '')
            res.status(400);
            return res.json(rtaReturn)
        }
        let appCliente = await appClienteGet(clientId)

        let urlMongo;

        if (appCliente && appCliente[0] && appCliente[0].data.tipo) {
            urlMongo = appCliente[0].data[appCliente[0].data.tipo].mongo
        } else {
            rtaReturn = await armaReturn(104, "error obteniendo los datos de la AppCliente para la sesión", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        // recupera y analiza la sesion enviada en el token
        let rtaSesion = await getSesion(idSesion, urlMongo)
        if (!rtaSesion) {
            // sesion no existe o expirada
            rtaReturn = await armaReturn(103, "la sesión es inexistente o expiro", '')
            res.status(400);
            return res.json(rtaReturn)
        }
        // recupera y analiza la appCleinte de la sesion 
        if (appCliente[0].estado != 'A') {
            rtaReturn = await armaReturn(104, "error en la AppCliente para la sesión (no activa!)", '')
            res.status(400);
            return res.json(rtaReturn)
        }

        const sesionToken = {
            idAppCliente: rtaSesion.idAppCliente,
            appClienteNombre: appCliente[0].data.nombre,
            appClienteLogo: appCliente[0].data.logo,
            appClienteRedirectUri: appCliente[0].data.redirectUrl,
            appClienteScopesAutorizados: rtaSesion.scopeAutorizados,
            idSesion: rtaSesion._id.toString(),
            coleccion: rtaSesion.coleccion,
            _id: rtaSesion.idColeccion,
            urlMongo: urlMongo
        }
        req.body.sesionToken = sesionToken;
        return next();



    } catch (error) {
        rtaReturn = await armaReturn(106, "error al verificar el token", '')
        res.status(400);
        return res.json(rtaReturn)

    }
}

const validaTokenLink = async (req, res = response, next) => {
    try {
        const token = req.query.token;
        if (!token) {
            console.log('sin token');
            
            return res.render('errorCetym');
        }
        const { coleccion, idColeccion, keyData, keyDataValor, idAppCliente } = jwt.verify(token, process.env.SECRETORPRIVATEKEY)
        const sesionToken = {
            coleccion: coleccion,
            _id: idColeccion,
            keyData: keyData,
            keyDataValor: keyDataValor,
            idAppCliente: idAppCliente,
            urlMongo: ''
        }
        
        let appCliente = await appClienteGet(idAppCliente)

        if (!appCliente || appCliente.length == 0 || !appCliente[0].data.tipo) {
            console.log('sin appCliente');
            
            return res.render('errorCetym');
        } 
        sesionToken.urlMongo = appCliente[0].data[appCliente[0].data.tipo].mongo
        req.body.sesionToken = sesionToken;
        return next();
    } catch (error) {
        console.log(error);
        
        //return res.render('error', { inStatus: 400, msj: 'Error al verificar token' });
        return res.render('errorCetym');
    }
}

function validaSeguridadColeccion(coleccionParametro, operacionParametro) {
    //let coleccionDestino = coleccionParametro;

    // TODO : validar que la coleccion destino tenga permisos para la operacion solicitada

    return async function (req, res = response, next) {

        let coleccionDestino = coleccionParametro;
        let operacionDestino = operacionParametro;
        if (coleccionDestino === "sinAsignar") {

            if (req.body['coleccion']) {
                coleccionDestino = req.body['coleccion']
            }
            if (req.headers['coleccion']) {
                coleccionDestino = req.headers['coleccion']
            }
        }
        try {
            // verifica la seguridad de la coleccion a la que se quiere acceder por parte del usuario genesis
            if (req.body.sesionToken.coleccion == "genesis") {
                let usuarioAdministrador = false;
                const rtaGetColeccion = await getColeccion(req.body.sesionToken.coleccion, req.body.sesionToken._id, req.body.sesionToken.urlMongo);
                if (rtaGetColeccion) {
                    if (rtaGetColeccion[0].data.tipoUsuario == 'A') {
                        usuarioAdministrador = true
                    }
                }
                //TODO:ACTIVAR CONTROL DE SEGURIDAD
                //DE ACA
                if (usuarioAdministrador == false) {
                    const rta = await validaSeguridad(req.body.sesionToken.coleccion, req.body.sesionToken.idColeccion, coleccionDestino, req.body.sesionToken.urlMongo)
                    if (!rta) {
                        return res.status(400).json({
                            inStatus: 105,
                            msgStatus: 'no tiene permiso para acceder a la operación ',
                            data: []
                        })
                    } else {
                        let error = false;
                        if (operacionDestino == "graba") {
                            if (rta[0].graba != 'S') {
                                error = true;
                            }
                        }
                        if (operacionDestino == "lee") {
                            if (rta[0].lee != 'S') {
                                error = true;
                            }
                        }
                        if (error == true) {
                            return res.status(400).json({
                                inStatus: 105,
                                msgStatus: 'no tiene permiso para acceder a la operación ',
                                data: []
                            })
                        }
                    }
                }
            }
            return next()

        } catch (error) {
            return res.status(400).json({
                inStatus: 107,
                msgStatus: 'error al verificar seguridad',
                data: []
            })
        }
    }

}

const validaSeguridadAdministradorColeccion = async (req, res = response, next) => {
    try {
        // verifica la seguridad de la coleccion a la que se quiere acceder por parte del usuario genesis
        if (req.body.sesionToken.coleccion === "genesis") {
            const rtaGetColeccion = await getColeccion(req.body.sesionToken.coleccion, req.body.sesionToken._id, req.body.sesionToken.urlMongo);
            if (rtaGetColeccion) {
                if (rtaGetColeccion[0].data.tipoUsuario === 'A') {
                    return next()
                }
            }
        }
        return res.status(400).json({
            inStatus: 105,
            msgStatus: 'no tiene permiso para acceder a la operación ',
            data: []
        })

    } catch (error) {
        return res.status(400).json({
            inStatus: 107,
            msgStatus: 'error al verificar seguridad',
            data: []
        })
    }
}

module.exports = {
    validaToken,
    validaTokenSinRefreshToken,
    validaSeguridadColeccion,
    validaSeguridadAdministradorColeccion,
    validaTokenLink,
    validaTokenPassword,
    validaRestablecePassword,
    generaSignature
}