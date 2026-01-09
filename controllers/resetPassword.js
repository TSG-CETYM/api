const bcrypt = require("bcryptjs");
const crypto = require('crypto');

const mongodb = require('../dataBase/conexionMongo');
//let db
const { getCreadoEl, getExpiraEl, armaReturn, enviaMail } = require("../helpers/funciones");



const TemplateEmail = {
  creaBody: (denominacion, codigoVerificacion) => `
 <!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Código de verificación</title>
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
              <h1 style="color: white; font-size: 36px; margin: 0;">Cambio de contraseña</h1>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding: 20px;">
            ${denominacion
      ? `<p style="font-size: 22px; color: #012F37;">Hola, <strong>${denominacion}</strong></p>`
      : `<p style="font-size: 22px; color: #012F37;">Hola</p>`
    }
            
              
              <p style="font-size: 18px; color: #012F37;">
                Recibimos una solicitud para cambiar tu contraseña. Usá el siguiente código para continuar con el proceso:
              </p>
              <p style="font-size: 32px; font-weight: bold; color: #1C7332; margin: 30px 0;">
                ${codigoVerificacion}
              </p>
              <p style="font-size: 16px; color: #012F37;">
                Este código es válido por un tiempo limitado. Si no solicitaste el cambio de contraseña, ignorá este mensaje.
              </p>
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



function generateSecureOTP(length = 6) {
  const digits = '0123456789'; // solo números para estilo OTP
  let otp = '';
  const bytes = crypto.randomBytes(length); // genera bytes aleatorios seguros
  for (let i = 0; i < length; i++) {
    otp += digits[bytes[i] % digits.length]; // selecciona dígito seguro
  }
  return otp;
}

const resetPassword = async (req, res, next) => {
  const { email, clientId } = req.body;
  if (!email || !clientId) {
    res.status(400);
    let rtaReturn = await armaReturn(400, 'email no enviada', '')
    return res.json(rtaReturn)
  }
  let db = await new mongodb.MongoConexion().initDb(process.env.MONGODBAPPCLIENTE);
  try {
    const rtaAppCliente = await db.collection(`appCliente`).findOne({ 'data.idAppCliente': clientId });
    if (!rtaAppCliente) {
      res.status(400);
      let rtaReturn = await armaReturn(400, 'Error validando AppCliente', '')
      return res.json(rtaReturn)
    }
    let mongoURL = rtaAppCliente.data[rtaAppCliente.data.tipo].mongo;
    const coleccionLogin = rtaAppCliente.data[rtaAppCliente.data.tipo].coleccion;
    db = null;
    db = await new mongodb.MongoConexion().initDb(mongoURL);

    const resultado = await db.collection(coleccionLogin).findOne({ 'data.email': email });
    if (!resultado) {
      res.status(400);
      let rtaReturn = await armaReturn(400, 'El correo electrónico ingresado no se encuentra registrado en nuestra plataforma (CeTYM). Por favor, verifique que esté escrito correctamente o regístrese si aún no tiene una cuenta.', '')
      return res.json(rtaReturn)
    }
    // if(resultado.data.email_V != 'S'){
    //    res.status(400);
    //    let rtaReturn = await armaReturn(400,'El mail nunca fue Validado, no puede ejecutar esta función','')
    //    return res.json(rtaReturn)
    // }
    // genera el código de verificación y envía el correo
    const otpCodigo = generateSecureOTP(6); // genera un OTP de 6 dígitos
    // graba el otpCodigo y el email que lo solicito
    let data = {
      idColeccion: resultado._id.toString(),
      email: email,
      otpCodigo: otpCodigo,
    }
    let creadoEl = await getCreadoEl();
    let expiraEl = await getExpiraEl(0, 0, 15); // expira en 15 minutos
    let rta = await db.collection(`${coleccionLogin}ResetPassword`).insertOne({
      data,
      creadoEl: creadoEl,
      expiraEl: expiraEl,
      estado: 'A'
    })
    if (rta.insertedId) {
      let asunto = "CeTYM: Código de verificación para restablecer tu contraseña"
      let para = email
      const cuerpo = TemplateEmail.creaBody(resultado.data.denominacion, otpCodigo);
      let rta = await enviaMail(asunto, para, cuerpo);
      let rtaReturn = '';
      if (rta.estado === 'error') {
        res.status(400);
        rtaReturn = await armaReturn(400, rta.msg, '')
        return res.json(rtaReturn)
      }
      res.status(200);
      rtaReturn = await armaReturn(200, 'Se inicio el reseteo de password', '')
      return res.json(rtaReturn)
    }
    res.status(400);
    let rtaReturn = await armaReturn(400, 'No se pudo iniciar el porceso de recuperación de password, intente más tarde', '')
    return res.json(rtaReturn)

  } catch (error) {
    console.log(error)
    res.status(500);
    let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
    return res.json(rtaReturn)
  }
}


const verificaCodigoPassword = async (req, res, next) => {
  const { email, clientId, otpCodigo } = req.body;
  if (!email || !clientId || !otpCodigo) {
    res.status(400);
    let rtaReturn = await armaReturn(400, 'datos no enviada', '')
    return res.json(rtaReturn)
  }
  let db = await new mongodb.MongoConexion().initDb(process.env.MONGODBAPPCLIENTE);
  try {
    const rtaAppCliente = await db.collection(`appCliente`).findOne({ 'data.idAppCliente': clientId });
    if (!rtaAppCliente) {
      res.status(400);
      let rtaReturn = await armaReturn(400, 'Error validando AppCliente', '')
      return res.json(rtaReturn)
    }
    let mongoURL = rtaAppCliente.data[rtaAppCliente.data.tipo].mongo;
    const coleccionLogin = rtaAppCliente.data[rtaAppCliente.data.tipo].coleccion;
    db = null;
    db = await new mongodb.MongoConexion().initDb(mongoURL);

    const resultado = await db.collection(`${coleccionLogin}ResetPassword`).findOne({ 'data.email': email, 'data.otpCodigo': otpCodigo, 'estado': 'A' });
    if (!resultado) {
      res.status(400);
      let rtaReturn = await armaReturn(400, 'Código enviado no válido', '')
      return res.json(rtaReturn)
    }
    let creadoEl = await getCreadoEl();
    if (resultado.expiraEl < creadoEl) {
      const rtaAct = await db.collection(`${coleccionLogin}ResetPassword`).updateOne({ 'data.email': email, 'data.otpCodigo': otpCodigo, 'estado': 'A' }, {
        $set: {
          estado: 'B',
        }
      })
      res.status(400);
      let rtaReturn = await armaReturn(400, 'El código enviado ha expirado', '')
      return res.json(rtaReturn)
    }
    res.status(200);
    let rtaReturn = await armaReturn(200, 'Se valido correctamente el código enviado', '')
    return res.json(rtaReturn)

  } catch (error) {
    console.log(error)
    res.status(500);
    let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
    return res.json(rtaReturn)
  }
}

const newPassword = async (req, res, next) => {
  const { email, clientId, otpCodigo, password } = req.body;
  if (!email || !clientId || !otpCodigo || !password) {
    res.status(400);
    let rtaReturn = await armaReturn(400, 'datos no enviada', '')
    return res.json(rtaReturn)
  }
  let db = await new mongodb.MongoConexion().initDb(process.env.MONGODBAPPCLIENTE);
  try {
    const rtaAppCliente = await db.collection(`appCliente`).findOne({ 'data.idAppCliente': clientId });
    if (!rtaAppCliente) {
      res.status(400);
      let rtaReturn = await armaReturn(400, 'Error validando AppCliente', '')
      return res.json(rtaReturn)
    }
    let mongoURL = rtaAppCliente.data[rtaAppCliente.data.tipo].mongo;
    const coleccionLogin = rtaAppCliente.data[rtaAppCliente.data.tipo].coleccion;
    db = null;
    db = await new mongodb.MongoConexion().initDb(mongoURL);

    const resultado = await db.collection(`${coleccionLogin}ResetPassword`).findOne({ 'data.email': email, 'data.otpCodigo': otpCodigo, 'estado': 'A' });
    if (!resultado) {
      res.status(400);
      let rtaReturn = await armaReturn(400, 'Código enviado no válido', '')
      return res.json(rtaReturn)
    }
    let creadoEl = await getCreadoEl();
    if (resultado.expiraEl < creadoEl) {
      const rtaAct = await db.collection(`${coleccionLogin}ResetPassword`).updateOne({ 'data.email': email, 'data.otpCodigo': otpCodigo, 'estado': 'A' }, {
        $set: {
          estado: 'B',
        }
      })
      res.status(400);
      let rtaReturn = await armaReturn(400, 'El código enviado ha expirado', '')
      return res.json(rtaReturn)
    }


    const passwordEncriptada = await bcrypt.hash(password, 10); // encripta la contraseña
    let data = {
      idColeccion: resultado.data.idColeccion,
      password: passwordEncriptada,
    }
    let rtaInsert = await db.collection(`${coleccionLogin}Password`).insertOne({
      data,
      creadoEl: creadoEl
    })
    if (rtaInsert.insertedId) {
      // da de baja el codigo
      const rtaAct = await db.collection(`${coleccionLogin}ResetPassword`).updateOne({ 'data.email': email, 'data.otpCodigo': otpCodigo, 'estado': 'A' }, {
        $set: {
          estado: 'B',
        }
      })
      res.status(200);
      let rtaReturn = await armaReturn(200, 'Password creado correctamente', '')
      return res.json(rtaReturn)
    }
    res.status(400);
    let rtaReturn = await armaReturn(400, 'No se pudo crear el nuevo password', '')
    return res.json(rtaReturn)
  } catch (error) {
    console.log(error)
    res.status(500);
    let rtaReturn = await armaReturn(500, 'error interno en el servidor', '')
    return res.json(rtaReturn)
  }
}

module.exports = { resetPassword, verificaCodigoPassword, newPassword };