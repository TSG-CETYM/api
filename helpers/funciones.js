const nodemailer = require("nodemailer");
const sgMail = require('@sendgrid/mail');
const apiKey = process.env.API_KEY_SENDGRID
sgMail.setApiKey(apiKey);


const { google } = require("googleapis");
const crypto = require('crypto');
const _ = require('lodash');
const { putSolicitud } = require('../dataBase/solicitudes');

const oAuth2Client = new google.auth.OAuth2(process.env.mail_clientId, process.env.mail_clientSecret, process.env.mail_redirect_url)
oAuth2Client.setCredentials({ refresh_token: process.env.mail_refreshToken })

const axios = require('axios');
const jwt = require('jsonwebtoken');

var firebaseAdmin = require("firebase-admin");
var firebaseServiceAccount = require("../key/cdmisiones-d4fa4-firebase-adminsdk-vlepb-d96a45c5f1.json");


firebaseAdmin.initializeApp({
    credential: firebaseAdmin.credential.cert(firebaseServiceAccount)
});

const REGEX_ESQUEMA_SOCKET = /\$\{([^}]+)\}/g;

const generarToken = async (datos, expiracion = '5m') => {
    return new Promise((resolve, reject) => {
        const payload = { ...datos };

        jwt.sign(payload, process.env.SECRETORPRIVATEKEY, {
            expiresIn: expiracion
        }, (error, token) => {
            if (error) {
                reject(null)
            } else {
                resolve(token);
            }
        })
    })
}

const enviaPushFireBase = async (tokens, titulo, cuerpo) => {
    let mensajesEnviados = 0
    try {
        const message = {
            notification: {
                title: titulo,
                body: cuerpo
            }
        };
        //getMessaging().sendMulticast(message)
        await firebaseAdmin.messaging().sendMulticast({
            tokens: tokens,
            notification: message.notification
        })
            .then((response) => {
                mensajesEnviados = response.successCount;
            })
            .catch((error) => {
            });
        return mensajesEnviados;
    } catch (error) {
        return mensajesEnviados
    }
}

const armaReturn = async (inStatus, msgStatus, data, dataRequerida = [], dataNoSoportada = [], dataError = []) => {
    try {

        let rtaItem = {}
        let rtaData = [];
        if (data.length > 0) {
            for await (let itemdata of data) {
                rtaItem = {
                    ...itemdata
                };
                rtaData.push(rtaItem)
            }
        } else {
            rtaItem = {
                ...data
            };
            if (rtaItem && Object.keys(rtaItem).length != 0) {
                rtaData.push(rtaItem)
            }
        }

        if (dataRequerida === '') { dataRequerida = [] }
        if (dataNoSoportada === '') { dataNoSoportada = [] }
        if (dataError === '') { dataError = [] }
        return {
            inStatus: inStatus,
            msgStatus: msgStatus,
            data: rtaData,
            dataRequerida: dataRequerida,
            dataNoSoportada: dataNoSoportada,
            dataError: dataError
        }
    } catch (error) {
        console.log(error);

        return {
            inStatus: 599,
            msgStatus: error,
            data: []
        }
    }
}

const incrementoCantidadViajes = async (cantidadViajes) => {
    try {
        if (!cantidadViajes || typeof cantidadViajes === 'undefined') {
            cantidadViajes = 0;
        }
        const hoy = new Date();
        const year = hoy.getFullYear().toString();
        const anoActual = year.substring(year.length - 2);
        const mesActual = (hoy.getMonth() + 1).toString().padStart(2, '0')
        const anoActualNum = parseInt(anoActual) * 100000;
        const mesActualNum = parseInt(mesActual) * 1000;
        const valorInicial = anoActualNum + mesActualNum

        let valorIncrementarCantidadViajes = 1
        if (cantidadViajes < valorInicial) {
            valorIncrementarCantidadViajes += valorInicial - cantidadViajes;
        }

        return valorIncrementarCantidadViajes
    } catch (error) {
        return null
    }
}

const getCreadoEl = async () => {
    try {
        const hoy = new Date();
        var DateTime = hoy.getFullYear().toString() +
            (hoy.getMonth() + 1).toString().padStart(2, '0') +
            hoy.getDate().toString().padStart(2, '0') +
            hoy.getHours().toString().padStart(2, '0') +
            hoy.getMinutes().toString().padStart(2, '0') +
            hoy.getSeconds().toString().padStart(2, '0') +
            hoy.getMilliseconds().toString().padStart(3, '0');
        return DateTime
    } catch (error) {
        return null
    }
}

const getExpiraEl = async (addMes, addHora, addMinuto) => {
    try {
        //let inicio = new Date(fecha).toISOString()
        //fecha.setMonth(fecha.getMonth() + 12);

        const hoy = new Date();
        hoy.setMonth(hoy.getMonth() + Number.parseInt(addMes));
        hoy.setHours(hoy.getHours() + Number.parseInt(addHora));
        hoy.setMinutes(hoy.getMinutes() + Number.parseInt(addMinuto));
        var DateTime = hoy.getFullYear().toString() +
            (hoy.getMonth() + 1).toString().padStart(2, '0') +
            hoy.getDate().toString().padStart(2, '0') +
            hoy.getHours().toString().padStart(2, '0') +
            hoy.getMinutes().toString().padStart(2, '0') +
            hoy.getSeconds().toString().padStart(2, '0') +
            hoy.getMilliseconds().toString().padStart(3, '0');
        return DateTime
    } catch (error) {
        return null
    }
}

const getExpirado = async () => {
    try {
        //let inicio = new Date(fecha).toISOString()
        //fecha.setMonth(fecha.getMonth() + 12);

        const hoy = new Date();
        hoy.setMinutes(hoy.getMinutes() + Number.parseInt(-30));
        var DateTime = hoy.getFullYear().toString() +
            (hoy.getMonth() + 1).toString().padStart(2, '0') +
            hoy.getDate().toString().padStart(2, '0') +
            hoy.getHours().toString().padStart(2, '0') +
            hoy.getMinutes().toString().padStart(2, '0') +
            hoy.getSeconds().toString().padStart(2, '0') +
            hoy.getMilliseconds().toString().padStart(3, '0');
        return DateTime
    } catch (error) {
        return null
    }
}

const creaLink = async (linkCrear) => {
    let rtaLink = null;
    try {
        await axios({
            method: 'post',
            url: process.env.firebase_url_shortLinks,
            data: {
                dynamicLinkInfo: {
                    domainUriPrefix: process.env.firebase_domainUriPrefix,
                    link: linkCrear
                }
            },
        })
            .then(async jsonRes => {

                rtaLink = jsonRes.data.shortLink

            })
            .catch(error => {
            });
    } catch (error) {
    }
    return rtaLink
}


const tokenColeccionValidaData = (coleccion = '', idColeccion = '', keyData = '', keyDataValor = '', idAppCliente = '') => {
    return new Promise((resolve, reject) => {
        const payload = { coleccion, idColeccion, keyData, keyDataValor, idAppCliente };
        jwt.sign(payload, process.env.SECRETORPRIVATEKEY, {
            expiresIn: '1h'
        }, (error, token) => {
            if (error) {
                reject(null)
            } else {
                resolve(token);
            }
        })
    })
}

const linkValidaDataWhatsApp = async (para, link, nombre) => {
    let rtaWhatsApp = null;
    try {
        await axios({
            method: 'post',
            url: process.env.UrlWhatsApp,
            withCredentials: true,
            headers: { 'Authorization': 'Bearer ' + process.env.AuthorizationWhatsApp },
            data: {
                messaging_product: "whatsapp",
                to: para,
                type: "template",
                template: {
                    "name": "validadatos",
                    "language": {
                        "code": "es"
                    },
                    "components": [{
                        "type": "body",
                        "parameters": [
                            {
                                "type": "text",
                                text: nombre
                            },
                            {
                                "type": "text",
                                text: link
                            }
                        ]
                    }]
                }
            },
        })
            .then(async jsonRes => {
                rtaWhatsApp = jsonRes.data.messages[0].id
            })
            .catch(error => {
            });
    } catch (error) {
        //return null
    }
    return rtaWhatsApp
}

const enviaLinkCorreo = async (para, link, nombre, tipo) => {
    try {
        if (!para || !link || !nombre || !tipo) {
            return null
        }

        let asunto;
        let cuerpohtml;
        // Dependiendo del tipo define el cuerpo y titulo del email
        switch (tipo) {
            case 'validaData':
                asunto = "proceso de validación de datos"
                cuerpohtml =
                    `
                <h1>proceso de validación de datos</h1>
                <p><strong>${nombre}</strong> segui el link para finalizar el proceso de validación de la información</P>
                <br>
                <a href='${link}'> link de validación </a>
                `
                break
            case 'recuperaPassword':
                asunto = "proceso de recuperación de password"
                cuerpohtml =
                    `
                <h1>proceso de recuperacion de password</h1>
                <p><strong>${nombre}</strong> para iniciar el proceso de recuperacón de password ingresa al link que se adjunta luego de este texto</P>
                <br>
                <a href='${link}'> link de recuperación </a>
                `
                break
            default:
                return null
        }
        const transport = await getAccessToken();
        if (transport) {
            transport.sendMail({
                from: 'cdmisionera@gmail.com', // sender address
                to: para, // list of receivers
                subject: asunto, // Subject line
                text: '', // plain text body
                html: cuerpohtml // html body
            }, (error, info) => {
                if (error) {
                    return null
                }
            })
            return 'ok'
        }
        return null;
    } catch (error) {
        return null;
    }
}

const configuracionColores = async (estilos, path = null) => {
    if (!estilos || typeof estilos != 'object' || Object.keys(estilos).length == 0) {
        // ver el tema de los colores
        return { color: "#ff3b32", urlImagen: 'https://auth.cdmisiones.net.ar/publico/topimg.svg', gris: 0 }
    }

    if (estilos.basic) {
        if (estilos.paths && estilos.paths[path]) {
            return { ...estilos.basic, params: { ...estilos.paths[path] } }
        }
        return { ...estilos.basic }
    }

    return estilos

}

const getAccessToken = async () => {
    try {
        const accessToken = await oAuth2Client.getAccessToken()

        const transport = nodemailer.createTransport({
            service: 'gmail',
            auth: {
                type: process.env.mail_type,
                user: process.env.mail_user,
                clientId: process.env.mail_clientId,
                clientSecret: process.env.mail_clientSecret,
                refreshToken: process.env.mail_refreshToken,
                accessToken: accessToken
            }
        });
        if (transport) {
            return transport
        }
        return null
    } catch (error) {
        return null
    }
}


async function convertirIdMongoABase64(idMongo) {
    try {
        const buffer = Buffer.from(idMongo, 'hex');
        const base64 = buffer.toString('base64');
        const resultado = base64
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '');
        return resultado;
    } catch (error) {
        return null
    }

}

async function convertirBase64AIdMongo(base64) {
    try {
        const paddingLength = 4 - (base64.length % 4);
        const base64Padded = base64 + '='.repeat(paddingLength);
        const buffer = Buffer.from(base64Padded, 'base64');
        const idMongo = buffer.toString('hex');
        return idMongo;

    } catch (error) {
        return null
    }
}



async function buscaFunciones(nombre, parametros, body) {
    try {
        // Obtiene la ruta de las funciones
        const rutaFuncitions = nombre.includes('_atomic') ? '../funciones/atomicas/' : '../funciones/'

        // Si el nombre incluye la palabra _static o _atomic se elimina
        if (nombre.includes('_static')) nombre = nombre.replace('_static', '')
        if (nombre.includes('_atomic')) nombre = nombre.replace('_atomic', '')

        // Si el nombre incluye #value= se elimina y se retorna el valor
        if (nombre.startsWith('#value=')) {
            return { "error": false, "valor": nombre.replace('#value=', '') }
        }

        // Elimina la cache de la funcion y vuelva a requerir la funcion
        require.cache[require.resolve(`${rutaFuncitions}${nombre}.js`)] = undefined;
        const funcion = require(`${rutaFuncitions}${nombre}.js`);
        if (typeof funcion.function == 'function') return await funcion.function(parametros, body)
        if (parametros.idSolicitud) {

            const datosSolicitud = {
                estado: 'finalizado',
                resultadoProceso: null,
                resultadoMensaje: 'No se encuentra la funcion solicitada'
            }
            const rtaPutSolicitud = await putSolicitud(parametros.body.sesionToken.urlMongo, parametros.idSolicitud, datosSolicitud)
            // notifica por socket
            return rtaPutSolicitud
        }
        return { error: true, valor: 'No se encuentra la funcion solicitada' }
    } catch (error) {
        return { error: true, valor: error.toString() }
    }

}


async function validaDataOriginal(dataColeccion, data, dataOriginal) {
    try {

        let validacionDataOriginal = {
            error: false,
            msj: 'ok'
        };


        // itera los sets de la data 
        for (const itemMongo of data.set) {
            if (itemMongo.identificador) {
                validacionDataOriginal = await valida(itemMongo.data, itemMongo.identificador, dataOriginal)
            } else {
                validacionDataOriginal = await valida(itemMongo.data, null, dataOriginal)
            }
            if (validacionDataOriginal.error) {
                return validacionDataOriginal
            }
        }

        return validacionDataOriginal

        async function valida(data, identificador, dataOriginal) {
            if (identificador) {
                let pathIdentificador = Object.keys(identificador)[0].replace('data.', '').replace('.id', '')
                // compara cuando es un objectArray pero no es un push
                let objectWithArray = _.get(dataColeccion[0].data, pathIdentificador)
                const objectWithId = _.find(objectWithArray, { id: Object.values(identificador)[0] });
                for (const key in data) {
                    // comparar cuando viene el el objectArray
                    let objetoEnDataOriginal = _.get(dataOriginal, pathIdentificador)
                    let idEnDataOriginal = _.find(objetoEnDataOriginal, { id: Object.values(identificador)[0] });
                    if (!key.includes("_V") && JSON.stringify(_.get(objectWithId, key.split('$.')[1])) != JSON.stringify(_.get(idEnDataOriginal, key.split('$.')[1]))) {
                        return { error: true, msj: 'la colección fue modificada por otra instancia' }
                    }
                }
            } else {
                // compara los datos cuando no se modifica ningun array de objetos
                for (const key in data) {
                    if (!key.includes("_V") && JSON.stringify(_.get(dataColeccion[0].data, key.replace('data.', ''))) != JSON.stringify(_.get(dataOriginal, key.replace('data.', '')))) {

                        return { error: true, msj: 'la colección fue modificada por otra instancia' }
                    }
                }
            }
            return {
                error: false,
                msj: 'ok'
            }
        }

        return { error: true, msj: 'error en el servidor al validar dataOriginal' }
    } catch (error) {
        return { error: true, msj: 'error en el servidor al validar dataOriginal' }
    }
}

/**
 * Función que se encarga de generar campos autogenerados en un registro
 * @param {Object<string, Array<Object<string,any>>>} dataToUpdate - Objeto con los datos a actualizar
 * @param {Object} dataActual - Objeto con los datos actuales
 * @param {Object} schema - Esquema de la colección
 * @param {Object} body - Objeto con los datos de la solicitud
 * @returns {Promise<{ok: boolean;msj: string;data:Object<string, Array>}} - Objeto con los datos actualizados 
*/
const agregaAutoGenerados = async (dataToUpdate, dataActual, schema, body) => {
    try {

        let data = { ...dataActual }; // objeto para los datos actualizados
        const identificadores = []  // Array para los identificadores de los sets, el path y el valor, ejemplo {items(identificador), 123(valor)}
        const idsSet = [] // id de los identificadores de los sets
        const idsPush = [] // id de los nuevos objetos a insertar en el push

        // Iteramos sobre los datos a actualizar, los push y los set
        for (const item of dataToUpdate.set) {
            // Si el item tiene un identificador quiere decir que se va a insertar algo en un arrayObject
            if (item.identificador) {
                // Obtiene el path para buscar en el objeto actual
                let pathIdentificador = Object.keys(item.identificador)[0].replace('data.', '').replace('.id', '')

                // Guardamos el identificador y el id
                identificadores.push({ path: pathIdentificador, value: Object.values(item.identificador)[0] })
                idsSet.push(Object.values(item.identificador)[0])

                // Obtiene el item con el arrayObject 
                let objectWithArray = await _.get(dataActual, pathIdentificador)

                // Busca el objeto dentro del arrayObject con el id del identificador
                const objectWithId = await _.find(objectWithArray, { id: Object.values(item.identificador)[0] });

                // Si no lo encuentra arroja un error
                if (!objectWithId) {
                    return {
                        ok: false,
                        msj: 'No se encontró el objeto con el identificador',
                        data: {}
                    }
                }

                // Iteramos sobre los datos a actualizar y lo insertamos/remplazamos en el objeto con el id
                for (const key in item.data) {
                    const path = key.split('$.')[1];
                    const nuevoValor = item.data[key];
                    await _.set(objectWithId, path, nuevoValor);
                }

                // una vez tengamos ese objeto actualizado, lo volvemos a insertar en el objeto data
                await _.set(data, pathIdentificador, objectWithArray);
            } else {
                // Iteramos sobre los datos a actualizar y los insertamos en el objeto data
                for (const key in item.data) {
                    const path = key.replace('data.', '');
                    const nuevoValor = item.data[key];
                    await _.set(data, path, nuevoValor);
                }
            }
        }


        // iteramos los push y agregamos los nuevos objetos al arrayObject
        for (const item of dataToUpdate.push) {
            // Obtenemos el path del arrayObject
            let pathArray = Object.keys(item)[0].replace('data.', '');
            // Buscamos el arrayObject a actualizar
            let arrayObject = _.get(data, pathArray);

            // Obtenemos el elemento a insertar
            let element = Object.values(item)[0];

            // Insertamos el id del push e insertamos el nuevo elemento en el arrayObject 
            idsPush.push(element.id)
            arrayObject.push(element);

            // Actualizamos el arrayObject con los nuevos datos cargados
            _.set(data, pathArray, arrayObject);
        }

        // Una vez tengamos el objeto data con todos los datos actualizados, procedemos a generar los campos autogenerados
        const newData = await cargaGenerados(data, schema, identificadores, body);


        if (!newData || !newData.pathCamposGenerados) {
            return { ok: false, msj: 'Error al generar los campos autogenerados', data: {} }
        }

        const newDataToUpdate = { push: [...dataToUpdate.push], set: [...dataToUpdate.set] } // objeto para los guardar los set y push actualizados

        // Con estos datos ya generados debemos volver a actualizar el newDataToUpdate set y modificar el del push si es necesarios
        for (const campo of newData.pathCamposGenerados) {
            const valorDelIdentificador = campo.identificador ? Object.values(campo.identificador)[0] : null;

            // Primero evaluamos si tiene identificador, si es el caso debemos ver si esta en el push
            if (campo.identificador && idsPush.includes(valorDelIdentificador)) {
                // Obtenemos el index del push y el path
                const index = newDataToUpdate.push.findIndex((e) => {
                    Object.values(e)[0].id == valorDelIdentificador
                });

                const path = Object.keys(newDataToUpdate.push[index])[0]; // Path del ojeto, ejemplo: "data.items"

                // Obtenemos los campos a actualizar
                const newCampos = { ...newDataToUpdate.push[index][path] } // copia del objeto a actualizar
                for (const key in campo.data) {
                    // eliminar de $. para atras para poder cargar los valores directamente al nuevo objeto
                    const path = key.split('$.')[1];
                    const valor = campo.data[key];
                    // actualizamos el valor en el objeto
                    await _.set(newCampos, path, valor);
                }
                // actualizamos el objeto en el push
                newDataToUpdate.push[index][path] = { ...newCampos }
            } else if (campo.identificador) {
                // Si tiene identificador y no esta en el push, debemos ver si esta en el set
                if (idsSet.includes(valorDelIdentificador)) {
                    // Obtenemos el index del set
                    const index = newDataToUpdate.set.findIndex((e) => {
                        if (campo.identificador) {
                            return valorDelIdentificador == Object.values(e.identificador)[0]
                        }
                        return false
                    });
                    // Actualizamos los campos del set                                        
                    newDataToUpdate.set[index].data = { ...newDataToUpdate.set[index].data, ...campo.data }
                } else { // si no esta en el push ni en el set, lo agregamos al set
                    newDataToUpdate.set.push({ ...campo })
                }
            } else {
                // Buscamos en los set si existe uno sin identificador
                const indexNotIdentificador = newDataToUpdate.set.findIndex((e) => !e.identificador);
                // Si encontramos uno sin identificador, actualizamos los campos, de lo contrario lo agregamos al set
                if (indexNotIdentificador != -1) {
                    newDataToUpdate.set[indexNotIdentificador].data = { ...newDataToUpdate.set[indexNotIdentificador].data, ...campo.data }
                } else {
                    newDataToUpdate.set.push({ data: { ...campo.data } })
                }
            }
        }


        return { ok: true, msj: 'Campos autogenerados agregados', data: newDataToUpdate }

    } catch (error) {
        console.log(error);
        return {
            ok: false,
            msj: 'Error en el servidor al agregar campos autogenerados',
            data: {}
        }
    }
}

/**
 * Función que se encarga de generar campos autogenerados en un registro
 * @param {Object<string, any>} data - Objeto con los datos a actualizar
 * @param {Object} schema - Esquema de la colección
 * @param {Array<Object<string, any>>} identificadores - Array con los identificadores de los sets
 * @param {Object} body - Objeto con los datos de la solicitud
 * @returns {Promise<{data: Object<string, any>, pathCamposGenerados: Array<Object<string, any>>}>} - Objeto con los datos actualizados y los campos generados
 */
const cargaGenerados = async (data, schema, identificadores, body, pathCamposGenerados = [], isArrayObject = { status: false, id: null }, pathActual = '') => {
    // Iteramos los campos del esquema
    for (const key in schema.properties) {
        // Armamos el path actual, si estamos iterando dentro de un arrayObject, debemos agregar el $
        const currentPath = pathActual ?
            isArrayObject.status ? `${pathActual}.$.${key}` : `${pathActual}.${key}`
            : key;

        // Si el campo tiene la funcion de autogenerado que no sea _static y no sea el id, debe generarse
        if (schema.properties[key].functionGenerate && !schema.properties[key].functionGenerate.includes('_static') && key != 'id') {

            const parametros = await buscaFunctionParams(schema.properties[key].functionParams, data) // busca los parametros de la funcion
            let rta = await buscaFunciones(schema.properties[key].functionGenerate, parametros, body)

            if (rta.error) {
                throw new Error(`Error al generar el campo: ${key}`)
            }

            // Analizamos si el campo ya existe y si es necesario actualizarlo
            if (!data[key] || data[key] != rta.valor) {
                if (isArrayObject.id != null) { // Si es un arrayObject, debemos agregar el id del objeto
                    const pathId = `${pathActual.split('.$')[0]}.id`
                    pathCamposGenerados.push({ identificador: { [`data.${pathId}`]: isArrayObject.id }, data: { [`data.${currentPath}`]: rta.valor } })
                } else {
                    pathCamposGenerados.push({ data: { [`data.${currentPath}`]: rta.valor } })
                }
            }

            // Actualizamos el valor en el objeto data
            data[key] = rta.valor

        }

        // Si el campo es un objeto o un array de objetos, debemos iterar sobre sus campos en recursividad
        if ((schema.properties[key].type == 'object' || schema.properties[key].type == 'arrayObjects') && schema.properties[key].properties) {
            // Si es un arrayObject y tengo identificadores cargados, debo ingresar solo a los arrayObjects que tengan esos identificadores
            if (schema.properties[key].type == 'arrayObjects' && !isArrayObject.status && identificadores.some((e) => e.path.startsWith(currentPath))) {
                if (Array.isArray(data[key])) {
                    for (let i = 0; i < data[key].length; i++) {
                        // Si el objeto tiene un id y esta en los identificadores, ingresamos a la recursividad
                        if (identificadores.some((e) => e.value == data[key][i].id)) {
                            await cargaGenerados(data[key][i], schema.properties[key], identificadores, body, pathCamposGenerados, { status: true, id: data[key][i].id }, currentPath)
                        }
                    }
                }
            } else if (schema.properties[key].type == 'object') {
                // Si es un objeto, ingresamos a la recursividad
                await cargaGenerados(data[key], schema.properties[key], identificadores, body, pathCamposGenerados, { status: false, id: isArrayObject.id }, currentPath)
            }
        }
    }
    return { data, pathCamposGenerados }
}

/**
 * Busca los parametros de una funcion
 * @param {Array<any>} functionParams - Array con los parametros de la funcion
 * @param {Object<string, any>} data - Objeto con los datos a extraer
 * @returns {Promise<Object<string, any>[]>} - Array con los parametros de la funcion
 * */
const buscaFunctionParams = async (functionParams, data) => {
    const parametros = [];
    if (functionParams) {
        if (functionParams.length > 0) {
            for (let i = 0; i < functionParams.length; i++) {
                let str = functionParams[i]
                try {
                    str = str.replace(/'/g, '"');
                    functionParams[i] = JSON.parse(str);
                } catch (error) { }
                if (functionParams[i]._valor) {
                    parametros.push({ "valor": data[functionParams[i]._valor] })
                } else {
                    parametros.push({ "valor": functionParams[i] })
                }
            }
        }
    }
    return parametros
}



const validaData = async (esquema, data, datosColeccion, body) => {
    let rtaReturn;
    let dataRequerida = [];
    let dataNoSoportada = [];
    let dataError = [];
    //const urlMongo = body.sesionToken.urlMongo

    async function verifica_key_keyTipo_keyData(json, schema, currentPath = '') {


        // se agrega control de erores en el servidor el 30/11/2023 ************************************* try catch
        let unsupportedKeys = [];
        let typeErrorKeys = [];
        let typeErrorDatoKeys = [];
        try {
            metodoPath = "POST"
            for (const key in json) {
                const newPath = currentPath ? `${currentPath}.${key}` : key;
                if (!schema.properties || !schema.properties[key]) {
                    unsupportedKeys.push(newPath);
                } else {
                    // Verificamos el tipo
                    let expectedType = schema.properties[key].type;
                    let actualType = typeof json[key];
                    if ((expectedType === "arrayObjects" || expectedType === "array") && !Array.isArray(json[key])) {
                        typeErrorKeys.push(newPath);
                    } else if (expectedType === "number" && actualType !== "number") {
                        typeErrorKeys.push(newPath);
                    } else if ((expectedType === "string" || expectedType === "jsonString") && actualType !== "string") {
                        typeErrorKeys.push(newPath);
                    } else if (expectedType === "autoGenerate") {
                        typeErrorKeys.push(newPath);
                    }

                    if (expectedType === "jsonString") {
                        try {
                            JSON.parse(json[key])
                        } catch (error) {
                            typeErrorKeys.push(newPath);
                        }
                    }

                    // aniliza si requiere ejecutar una funcion de validacion, auto generacion de dato o generacion de key _V 
                    if (schema.properties[key].functionValidate || schema.properties[key].functionGenerate || schema.properties[key].requiredValidate) {
                        const parametros = await buscaFunctionParams(schema.properties[key].functionParams, json)
                        if (schema.properties[key].type != 'arrayObjects' && schema.properties[key].type != 'object') {
                            if (schema.properties[key].functionValidate) {
                                let rta = await buscaFunciones(schema.properties[key].functionValidate, parametros, body)
                                if (rta.error) typeErrorDatoKeys.push(newPath)
                            }
                            //if( metodoPath === 'POST'){
                            if (schema.properties[key].functionGenerate) {
                                if (metodoPath === 'PUT' && key === "id") {
                                    agregarKeyPorDefecto(json, `${key}New`, false);
                                }
                                if (metodoPath === 'POST') {

                                    let rta = await buscaFunciones(schema.properties[key].functionGenerate, parametros, body)

                                    if (rta.error === false) {
                                        json[key] = rta.valor
                                    } else {
                                        typeErrorDatoKeys.push(newPath)
                                    }
                                }
                            }
                            //}
                            if (schema.properties[key].requiredValidate) {
                                if (!agregarKeyPorDefecto(json, `${key}_V`, "N")) {
                                    typeErrorDatoKeys.push(`${newPath}_V`)
                                };
                            }
                        }
                    }
                    if (schema.properties[key].type === 'object' && schema.properties[key].properties) {
                        const result = await verifica_key_keyTipo_keyData(json[key], schema.properties[key], newPath);
                        unsupportedKeys = unsupportedKeys.concat(result.unsupportedKeys);
                        typeErrorKeys = typeErrorKeys.concat(result.typeErrorKeys);
                        typeErrorDatoKeys = typeErrorDatoKeys.concat(result.typeErrorDatoKeys);
                    }
                    if (schema.properties[key].type === 'arrayObjects') {
                        if (Array.isArray(json[key])) {
                            for (let i = 0; i < json[key].length; i++) {
                                const result = await verifica_key_keyTipo_keyData(json[key][i], schema.properties[key], `${newPath}`);
                                unsupportedKeys = unsupportedKeys.concat(result.unsupportedKeys);
                                typeErrorKeys = typeErrorKeys.concat(result.typeErrorKeys);
                                typeErrorDatoKeys = typeErrorDatoKeys.concat(result.typeErrorDatoKeys);
                            }
                        }
                    }
                }
            }
            return {
                unsupportedKeys: unsupportedKeys,
                typeErrorKeys: typeErrorKeys,
                typeErrorDatoKeys: typeErrorDatoKeys
            };

        } catch (error) {

            unsupportedKeys.push('error en el servidor')
            typeErrorKeys.push(error.toString())
            typeErrorDatoKeys.push('Servidor')
            return {
                unsupportedKeys: unsupportedKeys,
                typeErrorKeys: typeErrorKeys,
                typeErrorDatoKeys: typeErrorDatoKeys
            };

        }
    }

    const rta = await verifica_key_keyTipo_keyData(data, esquema);
    dataNoSoportada = rta.unsupportedKeys;

    dataError = [...rta.typeErrorDatoKeys, ...rta.typeErrorKeys];

    async function keyFaltantes(json, schema, currentPath = '', isArrayObject = false, itemArrayNew = false) {
        let missingKeys = [];

        for (const key in schema.properties) {
            const newPath = currentPath ? `${currentPath}.${key}` : key;

            if ((schema.properties[key].required || schema.properties[key].functionGenerate) && (json === undefined || !json.hasOwnProperty(key))) {
                if (schema.properties[key].required) {
                    if (!schema.properties[key].functionGenerate) {
                        if (schema.properties[key].default) {
                            //aca agrega el key si tiene default
                            //data[newPath] = schema.properties[key].default
                            if ((isArrayObject && metodoPath === 'PUT' && itemArrayNew === true) || metodoPath === 'POST') {
                                agregarKeyPorDefecto(json, key, schema.properties[key].default);
                            }
                        } else {
                            missingKeys.push(newPath);
                        }
                    } else {

                        ////////////////////////////////////////////////////
                        ////////////////////////////////////////////////////
                        ////////////////////////////////////////////////////
                        // ver tema de parametrossssssss en funcionas
                        ////////////////////////////////////////////////////
                        ////////////////////////////////////////////////////
                        ////////////////////////////////////////////////////

                        const parametros = await buscaFunctionParams(schema.properties[key].functionParams, json)
                        let rta = await buscaFunciones(schema.properties[key].functionGenerate, parametros, body)
                        if (key === "id" && metodoPath === 'PUT') {
                            if (!agregarKeyPorDefecto(json, `${key}New`, true)) dataError.push(newPath);
                        }

                        if (rta.error === false) {
                            if ((isArrayObject && metodoPath === 'PUT' && itemArrayNew === true) || metodoPath === 'POST') {
                                if (!agregarKeyPorDefecto(json, `${key}`, rta.valor)) dataError.push(newPath);
                            }
                        } else {
                            dataError.push(newPath)
                        }
                    }
                }
            } else if (json && json[key] !== undefined && (schema.properties[key].type === 'object' || schema.properties[key].type === 'arrayObjects')) {
                if (schema.properties[key].type === 'arrayObjects') {
                    for (let index = 0; index < json[key].length; index++) {
                        let item = json[key][index];
                        let result = await keyFaltantes(item, schema.properties[key], `${newPath}`, true, !item.id);
                        missingKeys = missingKeys.concat(result);
                    }
                } else {
                    missingKeys = missingKeys.concat(await keyFaltantes(json[key], schema.properties[key], newPath, false));
                }
            }
        }
        return missingKeys;
    }

    function agregarKeyPorDefecto(obj, pathString, value) {
        try {
            const path = pathString.split('.');
            for (let i = 0; i < path.length - 1; i++) {
                if (!obj.hasOwnProperty(path[i])) {
                    obj[path[i]] = {};
                }
                obj = obj[path[i]];
            }
            obj[path[path.length - 1]] = value;
            return true
        } catch (error) {
            return false
        }
    }

    dataRequerida = await keyFaltantes(data, esquema);


    if (dataRequerida.length > 0 || dataNoSoportada.length > 0 || dataError.length > 0) {
        return {
            error: true,
            data: { "dataRequerida": dataRequerida, "dataNoSoportada": dataNoSoportada, "dataError": dataError },
            estadoInicial: "",
            requiereValidacion: ""
        }
    } else {
        return {
            error: false,
            data: data,
            estadoInicial: datosColeccion[0].data.estadoInicial,
            requiereValidacion: datosColeccion[0].data.requiereValidacion
        }
    }
}

/**
 * Analiza si el hash de creadoEl del cliente es el mas actualizado
 *  
 * @param {object} datos - Datos a enviar al cliente con todos los creadosEl de los registros
 * @param {string} hash - Hash de creadosEl del cliente
 * @returns {Boolean} - Devuelve true si el hash es el mas actualizado o false si no lo es
 */
const analizaHashCreadoEl = (datos, hash) => {
    try {
        let arrayCreadoEl = []
        for (let i = 0; i < datos.length; i++) {
            const element = datos[i];
            if (element.creadoEl) {
                arrayCreadoEl.push(element.creadoEl)
            }
        }
        if (arrayCreadoEl.length > 0 && hash) {
            let hashCreadoEl = crypto.createHash('sha256');
            hashCreadoEl.update(arrayCreadoEl.join(''));
            hashCreadoEl = hashCreadoEl.digest('hex');
            if (hashCreadoEl == hash) return true
        }
        return false
    } catch (error) {
        return false
    }
}


/**
 * Funcion encargada de preparar los datos para realizar un put atomico
 * @param {Object} bodyDataPut - Objeto con los datos a actualizar {set:[], push:[]}
 */
const preparaDatosPut = async (bodyDataPut) => {
    try {
        let arrayItems = []
        const dataSet = {}
        const dataPush = {}

        // itera el array de sets y los carga en un objeto para enviar a la funcion putColeccion
        let counter = 1 // contador para los elementos del bodyDataPut.set
        for (const itemMongo of bodyDataPut.set) {
            let innerCounter = 1
            for (const [key, value] of Object.entries(itemMongo.data)) {
                // Si el key tiene .$. quiere decir que se busca actualizar un elemento interno de un arrayObject
                if (key.includes('.$.') && itemMongo.identificador) {
                    // carga el identificador del arrayObject el identificador se arma con 2 contadores para que sea unico
                    // Referencia de arrayFilter: https://www.mongodb.com/docs/manual/reference/operator/update/positional-filtered/
                    arrayItems.push({ [`element${counter}x${innerCounter}.id`]: Object.values(itemMongo.identificador)[0] })
                    // en el dataSet añade el identificador del arrayObject y el valor a actualizar
                    dataSet[`${key.replace('.$.', `.$[element${counter}x${innerCounter}].`)}`] = value
                    innerCounter++
                } else {
                    // si no incluye .$. es un set normal
                    dataSet[key] = value
                }
            }
            counter++
        }

        // itera el array de push y los carga en un objeto para enviar a la funcion putColeccion
        for (const itemMongo of bodyDataPut.push) {
            // itera sobre todos los elementos que quiere actualizar
            for (const [key, value] of Object.entries(itemMongo)) {
                if (Object.keys(value).length > 0) {
                    // si ya existe el key en el objeto de push, añade el value del push al array
                    if (!dataPush[key]) {
                        dataPush[key] = { $each: [] }
                    }
                    dataPush[key].$each.push(value)
                }
            }
        }

        return { ok: true, msj: 'ok', data: { dataSet, dataPush, arrayItems } }
    } catch (error) {
        console.log(error);
        return { ok: false, msj: 'Error en el servidor al preparar los datos para el put', data: null }
    }
}

/**
 * Funcion que reemplaza los valores comodines en un string de forma asincrona
 * @param {String} str String donde se reemplazaran los valores comodines
 * @param {RegExp} regex Expresion regular para buscar los valores comodines
 * @param {Function} asyncFn Funcion asincrona que se encarga de reemplazar los valores comodines
 * @returns {Promise<String>} String con los valores comodines reemplazados
 */
async function replaceAsync(str, regex, asyncFn) {
    const promises = [];
    str.replace(regex, (full, ...args) => {
        promises.push(asyncFn(full, ...args));
        return full;
    });
    const data = await Promise.all(promises);
    return str.replace(regex, () => data.shift());
}

/**
 * Funcion que reemplaza los valores comodines en un esquema de socket
 * @param {Object} esquemaSocketNotifica Esquema de socket a notificar
 * @param {Object} data Datos para reemplazar los valores comodines
 * @returns {Promise<Object>} Esquema de socket con los valores comodines reemplazados
 */
const remplazarValoresComodinesEsquemaSocket = async (esquemaSocketNotifica, data) => {
    try {
        const esquemaANotificar = {}
        for (const [key, value] of Object.entries(esquemaSocketNotifica)) {
            // Si comienza con $value busca el valor en rtaputColeccionEstado[0] de lo contrario lo deja como esta
            const resultado = await replaceAsync(value, REGEX_ESQUEMA_SOCKET, async (_match, variable) => {
                const value = _.get(data, variable, undefined)
                return value !== undefined ? value : _match; // Si no se encuentra, devuelve el original
            });
            esquemaANotificar[key] = resultado
        }
        return esquemaANotificar
    } catch (error) {
        console.log("Error en remplazarValoresComodinesEsquemaSocket", error);
        return {}
    }
}



/**
 * Funcion que envia un correo electronico
 * @param {String} asunto Asunto del correo
 * @param {String} para Correo electronico al que se enviara el mensaje
 * @param {String} cuerpo Cuerpo del correo
 * @returns {Promise<{ok: boolean, msg: string, data: Object}>} Objeto con la respuesta del envio del correo
 */
const enviaMail = async (asunto, para, cuerpo) => {
    try {
        if (!asunto || !para || !cuerpo) {
            return {
                ok: false,
                msg: 'Faltan parámetros obligatorios',
                data: {}
            }
        }

        // Obtiene el transporte para enviar el correo
        // const transport = await getAccessToken();
        // if (!transport) {
        //     return { 
        //         ok: false,
        //         msg: 'Error al obtener el AccessToken',
        //         data: {}
        //     }
        // }

        // // Convierte sendMail en una promesa para que puedas usar await
        // const resultado = await new Promise((resolve, reject) => {
        //     transport.sendMail(
        //         {
        //             from: 'atmisiones.cetym@gmail.com',
        //             to: para,
        //             subject: asunto,
        //             text: '',
        //             html: cuerpo
        //         },
        //         (error, info) => {
        //             if (error) {
        //                 reject({ 
        //                     ok: false,
        //                     msg: error.toString(),
        //                     data: { error }
        //                 });                        
        //             } else {
        //                 resolve({ 
        //                     ok: true,
        //                     msg: 'Correo enviado',
        //                     data: info
        //                 });
        //             }
        //         }
        //     );
        // });

        const rtaDataSend = await sgMail.send({
            to: para,
            from: {email: 'cetym@cetym.ar', name: 'CeTYM'}, // Use the email address or domain you verified above
            subject: asunto,
            html: cuerpo
        });
        

        return {
            ok: true,
            msg: 'Correo enviado',
            data: rtaDataSend
        }

    } catch (error) {
        console.log("Error al enviar el correo", error);
        
        return {
            ok: false,
            msg: error.toString(),
            data: {}
        };
    }
};


/**
 * Obtiene la fecha actual y la fecha de validez formateadas.
 * @returns {{ diaMesAnio: string, fechaCorta: string, fechaValidez: Date}}     
 * diaMesAnio: 'ddMMyyyy', fechaCorta: 'dd-MM-yyyy HH:mm:ss', fechaValidez: Date
 */
function obtieneFechasFormateadas() {
    // Crear la fecha actual en Argentina
    const fechaAhora = new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' });
    const fecha = new Date(fechaAhora);

    // Crear fecha de validez (1 año después)
    const fechaValidezAhora = new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' });
    const fechaValidez = new Date(fechaValidezAhora);

    const pad = (n) => n.toString().padStart(2, '0');

    const dia = pad(fecha.getDate());
    const mesNumero = pad(fecha.getMonth() + 1);
    const anio = fecha.getFullYear();
    const horas = pad(fecha.getHours());
    const minutos = pad(fecha.getMinutes());
    const segundos = pad(fecha.getSeconds());

    // Fecha estilo: 11-07-2022 09:55:39
    const fechaCorta = `${dia}-${mesNumero}-${anio} ${horas}:${minutos}:${segundos}`;

    return {
        diaMesAnio: `${dia}${mesNumero}${anio}`,
        fechaCorta,
        fechaValidez
    };
}


module.exports = {
    armaReturn,
    getCreadoEl,
    getExpiraEl,
    getExpirado,
    creaLink,
    tokenColeccionValidaData,
    linkValidaDataWhatsApp,
    enviaLinkCorreo,
    enviaPushFireBase,
    convertirIdMongoABase64,
    convertirBase64AIdMongo,
    validaDataOriginal,
    buscaFunciones,
    generarToken,
    configuracionColores,
    incrementoCantidadViajes,
    validaData,
    analizaHashCreadoEl,
    agregaAutoGenerados,
    preparaDatosPut,
    replaceAsync,
    remplazarValoresComodinesEsquemaSocket,
    enviaMail,
    obtieneFechasFormateadas
}