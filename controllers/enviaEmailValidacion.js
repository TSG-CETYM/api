// Controller encargado de enviar el email de validación de la cuenta
const { armaReturn, tokenColeccionValidaData, enviaMail } = require("../helpers/funciones");
const { getColeccionKey } = require('../dataBase/coleccion');

const ASUNTO_EMAIL = 'CeTYM: Valida tu correo'
const COLECCION_USUARIO = 'usuario'

const ENDPOINT_SERVER_VALIDA_CORREO = (token) => `validaCorreoUsuario?token=${token}`


const TemplateEmail = {
    creaBody: (denominacion, enlaceVerificacion) => `
    <!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Confirmación de correo</title>
</head>
<body style="background-color: #012f37; font-family: Arial, sans-serif; margin: 0; padding: 0;">
  <table align="center" width="100%" cellspacing="0" cellpadding="0">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background-color: white; border-radius: 10px;">
          <tr>
            <td align="center" style="padding: 20px;">
              <img src="${process.env.URL_SERVER_API}/publico/Cetym-logo.png" alt="Logo de la Plataforma" style="display: block; width: 100%; max-width: 250px; height: auto;">
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #1c7332; padding: 30px; border-radius: 10px 10px 0 0;">
              <h1 style="color: white; font-size: 36px; margin: 0;">¡Hola, ${denominacion}!</h1>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding: 20px;">
              <p style="font-size: 25px; color: #012F37;">¡Gracias por registrarte en CeTYM!</p>
              <p style="font-size: 20px; color: #012F37;">
                Para activar tu cuenta y comenzar a utilizar la plataforma, por favor confirmá tu dirección de correo electrónico haciendo clic en el siguiente botón:
              </p>
            </td>
          </tr>
          <tr>
            <td align="center">
              <a href="${enlaceVerificacion}" style="background-color: #1C7332; color: white; text-decoration: none; padding: 15px 30px; border-radius: 5px; font-size: 23px; display: inline-block; font-weight: bold;">
                Verificar correo
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`
}

const sendEmailValidaCorreo = async ({idUsuario, email, idAppCliente, denominacion}) => {
    try {
        // Si el usuario tiene un estado diferente a W, enviamos un correo de validacion
        // Obtiene un token para enviar el correo de validacion
        const tokenToSend = await tokenColeccionValidaData(
          COLECCION_USUARIO,
            idUsuario,
            'email',
            email,
            idAppCliente
        );

        const urlValidaCorreo = `${process.env.URL_SERVER_API}/${ENDPOINT_SERVER_VALIDA_CORREO(tokenToSend)}`

        const emailBody = TemplateEmail.creaBody(denominacion, urlValidaCorreo)

        const correoEnviado = await enviaMail(ASUNTO_EMAIL, email, emailBody)

        console.log("correoEnviado: ", correoEnviado);
        
        return correoEnviado

    } catch (error) {
        console.log('Error al enviar el correo: ', error);
        return {
            ok: false,
            msj: 'Error al enviar el correo'
        }
    }

}


const enviaEmailValidacion = async (req, res) => {
    const rtaReturn = await armaReturn(200,'ok','')
    try {
        
        // Obtiene el id user del token
        const { _id, urlMongo, idAppCliente } = req.body.sesionToken

        // Busco el usuario en la base de datos
        const consulta = {
            _id,
            'data.email_V': 'N'
        }

        const rtaUsuario = await getColeccionKey(JSON.stringify(consulta), COLECCION_USUARIO, null, null, null, null, null, null, urlMongo);
        // Si no se encuentra el usuario se retorna error
        if ((rtaUsuario && rtaUsuario.length == 0) || (rtaUsuario && typeof rtaUsuario[0] == 'string' && rtaUsuario[0] == 'error')) {
            return res.status(200).json(rtaReturn)
        }

        // Obtengo los datos del usuario
        const { email, denominacion } = rtaUsuario[0].data

        // Envio el correo de validacion
        sendEmailValidaCorreo({
            idUsuario: _id,
            email,
            idAppCliente,
            denominacion
        })

        return res.status(200).json(rtaReturn)

    } catch (error) {
        console.log('Error al enviar el correo: ', error);
        return res.status(200).json(rtaReturn)
    }
}

module.exports = {
    sendEmailValidaCorreo,
    enviaEmailValidacion
}