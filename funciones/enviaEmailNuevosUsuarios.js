const { getColeccionKey } = require('../dataBase/coleccion');
const { enviaMail } = require('../helpers/funciones');




const TemplateEmail = {
    creaBody: (denominacion) => `
    <body style="background-color: #012f37; font-family: Arial, sans-serif; margin: 0; padding: 0;">
    <table align="center" width="100%" cellspacing="0" cellpadding="0">
        <tr>
            <td align="center">
                <table width="600px" style="background-color: white; border-radius: 10px; padding: 20px; color: #012f37">
                    <tr>
                        <td align="center" style="padding: 20px;">
                            <img src="${process.env.URL_SERVER_API}/publico/Cetym-logo.png" alt="Logo de la Plataforma" style="max-width: 250px;">
                        </td>
                    </tr>
                    <tr>
                        <td align="center" style="background-color: #1c7332; padding: 30px; border-radius: 10px 10px 0 0;">
                            <h1 style="color: white; font-size: 36px; margin: 0;">¡Hola, ${denominacion}!</h1>
                        </td>
                    </tr>
                    <tr>
                        <td align="center" style="padding: 20px;">
                            <p style="font-size: 25px; color: #012F37;">
                                ¡Bienvenido a CeTYM! 
                            </p>
                            <p style="font-size: 20px; color: #012F37;">
                            Ahora puede gestionar la trazabilidad de la yerba mate de forma fácil y transparente. 
                              <br/>
                              ¡Bienvenido(a) al futuro de la trazabilidad!</p>
                        </td>
                    </tr>
                    <tr>
                        <td align="center">
                            <a href="#" style="background-color: #1C7332; color: white; text-decoration: none; padding: 15px 30px; border-radius: 5px; font-size: 23px; display: inline-block;  font-weight: bold;">
                                Ir a CeTYM
                            </a>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>


    `
}




/**
 * Funcion encargada de enviar correos electronicos
 * @param {Object} parametros [tipoDeOperacion, idRegistro] 
 * @param {Object} body Body completo de la peticion
 * @returns {Object} {ok: boolean, mensaje: string}
 */
exports.function = async (parametros, body) => {
    try {

        const [tipoDeOperacion, idRegistro] = parametros
        const { coleccion, sesionToken } = body
        const { urlMongo } = sesionToken

        // Si el tipo de operacion no es un post se devulve un error
        if (tipoDeOperacion != 'coleccionPost') {
            return {
                "error": true,
                "valor": {
                    msj: 'Tipo de operacion no valida',
                    data: {}
                }
            }
        }

        // Se obtiene los datos del registro que se acaba de insertar
        const consulta = { _id: idRegistro };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), coleccion, null, null, null, null, null, null, urlMongo);
        // Si no se encuentra la operacion se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${coleccion}, id: ${idRegistro}` }

        // Se obtiene el nombre del usuario y el correo del mismo
        const { denominacion, email } = rtaGet[0].data

        // Si no se encuentra la denominacion o el email se retorna error
        if (!denominacion || !email) {
            return {
                "error": true,
                "valor": {
                    msj: 'Tipo de operacion no valida',
                    data: {}
                }
            }
        }

        // Genera el cuerpo del email
        const bodyEmail = TemplateEmail.creaBody(denominacion)

        // Se envia el correo electronico
        enviaMail('Bienvenido a CeTYM', email, bodyEmail)

        return {
            "error": false,
            "valor": {
                msj: 'ok',
                datosDeOperacionesRealizadas: [],
                data: {}
            }
        }

    } catch (error) {
        return {
            "error": true,
            "valor": {
                msj: `Error en catch, revisar logs del servidor para mas detalle: ${error}`,
                data: {}
            }
        }
    }
}