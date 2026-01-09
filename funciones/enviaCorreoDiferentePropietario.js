
const { getColeccionKey } = require('../dataBase/coleccion');
const { enviaMail } = require('../helpers/funciones');

const COLECCION_USUARIO = 'usuario';

const Productos = {
    'HV': 'Hoja Verde',
    'YMC': 'Yerba Mate Canchada',
    'YME': 'Yerba Mate Estacionada',
    'YMM': 'Yerba Mate Molida',
    'YMF': 'Yerba Mate Fraccionada',
    'NI': 'ninguno'
}


const TemplateEmail = {
    creaBody: (denominacion, denominacionOrigen, cantidad, fecha, producto, urlReportar) => `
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
            <td style="padding: 20px; background-color: #ffffff;">
                <p style="font-size: 20px; color: #012F37;">
                Se ha registrado una nueva transacción a tu cuenta. La misma fue generada desde la cuenta de <strong>${denominacionOrigen}</strong>.
                </p>
                <p style="font-size: 18px; color: #012F37;">
                    <strong>Detalles de la transacción:</strong><br>
                    Cantidad: <strong>${cantidad}</strong><br>
                    Fecha: <strong>${fecha}</strong><br>
                    Producto: <strong>${producto}</strong>
                </p>
                <p  style="font-size: 20px; color: #012F37;">
                    Si reconoces esta transacción, no es necesario realizar ninguna acción.Si no la reconoces, presiona el botón siguiente para reportarla.
                </p>
            </td>
        </tr>
                     <tr>
            <td align="center" style="padding: 20px;">
                <a href="${urlReportar}" style="background-color: #D32F2F; color: white; text-decoration: none; padding: 12px 25px; border-radius: 5px; font-size: 15px; display: inline-block; font-weight: bold;">
                    No reconozco esta transacción
                </a>
            </td>
        </tr>
        <tr>
            <td align="center" style="padding: 10px; font-size: 16px; ">
                Si tienes dudas sobre esta operación, contacta con nuestro soporte.
            </td>
        </tr>
                </table>
            </td>
        </tr>
    </table>
    `
}

const formateaFecha = (fecha) => {
    try {
        const fechaFormateada = new Intl.DateTimeFormat('es-AR', {
            dateStyle: 'full',
            timeStyle: 'short',
            timeZone: 'UTC'
          }).format(fecha);
        return fechaFormateada;    
    } catch (error) {
        return fecha;
    }   
}

/**
 * Funcion encargada de enviar un correo notificando a un usuario que se ha realizado una transaccion en su cuenta
 * @param {Object} parametros { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient }
 * @returns {Object} {ok: boolean, mensaje: string}
 */
exports.function = async (parametros, _null = null) => {
    try {
        const { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient } = parametros[0];
        if (resultadoOperaciones[1] && resultadoOperaciones[1].correosAEnviar) {
            const correosAEnviar = resultadoOperaciones[1].correosAEnviar;
            for (let i = 0; i < correosAEnviar.length; i++) {
                const dataCorreo = correosAEnviar[i];

                // busca el propietario de la transaccion y el usuario que la genero
                const consulta = {
                    _id: { $in: [dataCorreo.idPropietario, dataCorreo.idAuth] }
                }

                let rtaGet = await getColeccionKey(JSON.stringify(consulta), COLECCION_USUARIO, null, null, null, null, null, null, urlMongo);
                // Si no se encuentra el usuario propietario de la transaccion retornamos error
                if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${COLECCION_USUARIO}, id: ${correosAEnviar.idPropietario}, ${correosAEnviar.idAuth} ` }

                // obtengo los datos del usuario propietario de la transaccion
                const usuarioPropietario = rtaGet.filter(usuario => usuario._id && usuario._id == dataCorreo.idPropietario)[0];
                const usuarioAuth = rtaGet.filter(usuario => usuario._id && usuario._id == dataCorreo.idAuth)[0];
                if (!usuarioPropietario || !usuarioAuth) return { "error": true, "valor": `Error al no encontrar usuarios` }

                // Creo el cuerpo del email
                const bodyEmail = TemplateEmail.creaBody(
                    usuarioPropietario.data.denominacion,
                    usuarioAuth.data.denominacion,
                    dataCorreo.cantidad,
                    formateaFecha(dataCorreo.fecha),
                    Productos[dataCorreo.producto],
                    '#'
                )

                console.log("bodyEmail: ", bodyEmail);
                console.log('email: ', usuarioPropietario.data.email);


                enviaMail('CeTYM: Nueva transacción.', usuarioPropietario.data.email, bodyEmail)

            }

        }




        return { "error": false, "valor": { msj: 'ok', datosDeOperacionesRealizadas: [] } }
    } catch (error) {
        console.log("error en catch de envia correo nueva transaccion: ", error);
        return { "error": true, "valor": `Error en catch, revisar logs del servidor para mas detalle: ${error}` }
    }
}