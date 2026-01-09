// Controller encargado de enviar el email de validación de la cuenta
const { enviaMail } = require("../helpers/funciones");

const ASUNTO_EMAIL = 'CeTYM: Tu auditoría ya tiene una devolución';



const TemplateEmail = {
    creaBody: (denominacion, motivo, observacion) => `
    <!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Notificación de Auditoría - CeTYM</title>
</head>
<body style="background-color: #012f37; font-family: Arial, sans-serif; margin: 0; padding: 0;">
  <table align="center" width="100%" cellpadding="0" cellspacing="0" style="background-color: #012f37; padding: 20px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 10px; overflow: hidden;">
          
          <!-- Logo -->
          <tr>
            <td align="center" style="padding: 20px;">
              <img src="${process.env.URL_SERVER_API}/publico/Cetym-logo.png" alt="Logo de CeTYM" style="display: block; max-width: 250px; height: auto;">
            </td>
          </tr>

          <!-- Encabezado -->
          <tr>
            <td align="center" style="background-color: #1c7332; padding: 30px;">
              <h1 style="color: white; font-size: 32px; margin: 0;">¡Hola, ${denominacion}!</h1>
            </td>
          </tr>

          <!-- Contenido principal -->
          <tr>
            <td align="left" style="padding: 25px 30px; color: #012F37;">
              <p style="font-size: 20px; margin-top: 0;">
                Te informamos que uno de tus registros fue auditado y ya tenés una respuesta disponible.
              </p>
              <p style="font-size: 18px; margin-bottom: 15px;">
                <strong>Motivo:</strong><br>
                ${motivo}
              </p>
              <p style="font-size: 18px; margin-bottom: 25px;">
                <strong>Observación:</strong><br>
                ${observacion}
              </p>
              <p style="font-size: 18px;">
                Podés ingresar a <strong>CeTYM</strong> y acceder al apartado <strong>Mis Auditorías</strong> para ver todos los detalles.
              </p>
            </td>
          </tr>

          <!-- Botón -->
          <tr>
            <td align="center" style="padding-bottom: 30px;">
              <a href="https://app.cetym.ar/" style="background-color: #1C7332; color: #ffffff; text-decoration: none; padding: 15px 30px; border-radius: 5px; font-size: 20px; display: inline-block; font-weight: bold;">
                Ir a CeTYM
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

const sendEmailAuditoria = async ({ email, denominacion, motivo='', observacion=''}) => {
    try {
        
        const emailBody = TemplateEmail.creaBody(denominacion,motivo, observacion)

        const correoEnviado = await enviaMail(ASUNTO_EMAIL, email, emailBody)

        console.log("correoEnviado: ", correoEnviado);
        
        return correoEnviado

    } catch (error) {
        console.log('Error al enviar el correo auditoria: ', error);
        return {
            ok: false,
            msj: 'Error al enviar el correo'
        }
    }

}




module.exports = {
    sendEmailAuditoria
}