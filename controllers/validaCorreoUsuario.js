// Controller dedicado a validar correo electronico de usuario de CETYM
const { armaReturn } = require("../helpers/funciones");
const { getColeccionKey, actualizaColeccionDataPorLink } = require('../dataBase/coleccion');
const { fetchAPI: fetchEndpointsContribuyentes } = require('./trazabilidadym');
const { eliminaCacheKeys } = require('../dataBase/redisChache');
const { isAppClienteTest } = require("../funciones/determinaAppClienteTest");


const ENDPOINT_CAMBIA_CORREO = (cuit) => `/contribuyente/${cuit}`
const METODO_ENDPOINT_CAMBIA_CORREO = 'PUT'

const VISTA_ERROR = 'errorCetym';
const VISTA_CORREO_VALIDADO = 'correoVerificadoCertm';

const COLECCION_PERMITIDA = 'usuario';


const cambiaCorreoContribuyente = async (cuit, email) => {
    try {
        const rta = await fetchEndpointsContribuyentes(
            METODO_ENDPOINT_CAMBIA_CORREO,
            ENDPOINT_CAMBIA_CORREO(cuit),
            { email }
        )


        console.log(" salio cambiaCorreoContribuyente: ", rta);
        return {
            ok: true,
            data: rta
        }
    } catch (error) {
        let errorPorConexion = false;
        if (error instanceof TypeError) {
            errorPorConexion = true;
        }

        console.log("error: ", error);

        return {
            ok: false,
            error: {
                errorPorConexion,
                msj: error
            }
        }

    }
}


const validaCorreoUsuario = async (req = request, res = response) => {
    try {
        console.log('ingrso aca');

        const { keyData, keyDataValor, coleccion, _id, urlMongo } = req.body.sesionToken

        // Validamos que sea unicamente la coleccion permitida
        if (coleccion != COLECCION_PERMITIDA) {
            return res.render(VISTA_ERROR);
        }

        // Lo primero que hacemos es verificar si existe ese correo en la base de datos con ese _id 
        const consulta = {
            '$and': [
                { [`data.${keyData}`]: keyDataValor },
                { [`data.${keyData}_V`]: 'N' },
                { '_id': _id },
            ]
        }

        const rtaUsuario = await getColeccionKey(JSON.stringify(consulta), coleccion, null, null, null, null, null, null, urlMongo);
        // Si no se encuentra el usuario se retorna error
        if ((rtaUsuario && rtaUsuario.length == 0) || (rtaUsuario && typeof rtaUsuario[0] == 'string' && rtaUsuario[0] == 'error')) {
            return res.render(VISTA_CORREO_VALIDADO);
        }


        // TODO ATM - Aqui llamar al metodo y saltearse el rtaCambiaCorreoContribuyente, solo ponerlo en ok: true. tengo solo la url mongo
        const isAppTest = isAppClienteTest({
            urlMongo
        })
        // Si no es app de test llamamos a rentax
        if (!isAppTest) {
            // Cambio el correo en la base de datos de rentax
            const rtaCambiaCorreoContribuyente = await cambiaCorreoContribuyente(
                rtaUsuario[0].data.cuit,
                keyDataValor
            );

            req.body.yerbaLog = Array.isArray(req.body.yerbaLog) ? req.body.yerbaLog : [];
            req.body.yerbaLog.push({
                metodoLlamado: 'cambiaCorreoContribuyente',
                bodySend: {
                    cuit: rtaUsuario[0].data.cuit,
                    email: keyDataValor
                },
                bodyResponse: rtaCambiaCorreoContribuyente,
            });



            // Si rentax tira error pero no es por conexion , igual valido el mio y sigo.
            if (!rtaCambiaCorreoContribuyente.ok && rtaCambiaCorreoContribuyente.error.errorPorConexion) {
                // renderiza la vista ejs
                return res.render(VISTA_ERROR);
            }
        }

        // Si el usuario existe, se valida el correo en la db 
        const rtaPut = await actualizaColeccionDataPorLink(urlMongo, coleccion, _id, keyData, keyDataValor);

        // Si sale mal arroja un error
        if (!rtaPut) {
            return res.render(VISTA_ERROR);
        }

        // Elimina el cache de ese id
        eliminaCacheKeys({ ids: [rtaPut._id.toString()] })


        return res.render(VISTA_CORREO_VALIDADO);
    } catch (error) {
        console.log("error: ", error);
        return res.render(VISTA_ERROR);
    }
}


module.exports = {
    validaCorreoUsuario
}