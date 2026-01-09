
//const { } = require("../dataBase/otp");
const speakeasy = require('speakeasy')
const qrCode = require('qrcode');
const { putColeccion,getColeccionData } = require("../dataBase/coleccion");
const { putSesion } = require("../dataBase/sesion");
const { getOTP,postOTP } = require("../dataBase/otp");
const { armaReturn,getCreadoEl } = require("../helpers/funciones");
//const {notificaColeccion } = require("../helpers/socket");
const { SocketConexion } = require("../helpers/newSocket");


const otpPost = async (req = request,res = response) => {
    try {
        let coleccion = req.body.sesionToken.coleccion ;
        let _id =req.body.sesionToken._id;

        if(!coleccion || !_id){
             res.status(400);
             let rtaReturn = await armaReturn(400,'data incompleta para generar QR_OTP','')
             return res.json(rtaReturn)
             //return res.json({inStatus:400,msg: 'data incompleta para el agregar el scope'});
        }
        const rtaGetValorValidaData = await getColeccionData(req.body.sesionToken.urlMongo, coleccion, _id);

        if(rtaGetValorValidaData){
                if(!rtaGetValorValidaData.OTP_V || rtaGetValorValidaData.OTP_V != 'S' ){
                    const rtaOtp = await generaOtp();
                    if(rtaOtp){
                        // actualiza el valor OPT base32 para la coleccion
                        const rtaPostOTP = await postOTP(req.body.sesionToken.urlMongo,coleccion,_id,rtaOtp.base32);
                        if(rtaPostOTP){
                            //const rtaPut = await putColeccion(req.body.sesionLog,coleccion,idColeccion,{'OTP_V':'N'});
                            const creadoEl = await getCreadoEl();
                            const rtaPut = await putColeccion(coleccion,_id,null,{'data.OTP_V':'N'},creadoEl,req.body.sesionToken.urlMongo,req.body.sesionLog,{});

                            if(rtaPut && !rtaPut.error){
                                // avia notificacion por socket
                                //await notificaColeccion(coleccion,coleccion,rtaPostOTP)


                                let rtaReturn = await armaReturn(200,'ok',{"qr":rtaOtp.qrSrc})
                                return res.json(rtaReturn)    
                            }    
                        }
                    }  
                }else{
                    res.status(500);
                    let rtaReturn = await armaReturn(400,'el otp ya se encuentra validado, no se puede volver a generar','')
                    return res.json(rtaReturn)            
                }
        }
        res.status(500);
        let rtaReturn = await armaReturn(400,'no existe el registro para la colección','')
        return res.json(rtaReturn)
        //return res.json({scope:rtaPostScope});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor !','')
        return res.json(rtaReturn)
        //return res.json({inStatus:500,msg: 'error interno en el servidor'});           
    }
}


const otpValida = async (req = request,res = response) => {
    try {
        const { codigoOTP } = req.body;
        let coleccion = req.body.sesionToken.coleccion ;
        let _id =req.body.sesionToken._id;

        if(!coleccion || !_id || !codigoOTP){
             res.status(400);
             let rtaReturn = await armaReturn(400,'data incompleta para generar QR_OTP','')
             return res.json(rtaReturn)
             //return res.json({inStatus:400,msg: 'data incompleta para el agregar el scope'});
        }
        const rtaGetValorValidaData = await getOTP(req.body.sesionToken.urlMongo, coleccion, _id);
        if(rtaGetValorValidaData){
            if(rtaGetValorValidaData[0].valor ){
                    // valida el codigo del usuario
                    const validaCodigo = speakeasy.totp.verify({
                        secret:`${rtaGetValorValidaData[0].valor}`,
                        encoding:'base32',
                        token: codigoOTP
                    })
                    // si onlyValid es false actualiza los valores en la base de datos
                    if (validaCodigo == true) {
                        // actualiza en la sesion la validacion del OTP
                        const creadoEl = await getCreadoEl();
                        let parametros = {
                            operacion:"otp",
                            otp:creadoEl
                        }
                        const rtaPutSesion = await putSesion(req.body.sesionToken.urlMongo, req.body.sesionToken.idSesion,parametros)
                        // fin actualiza en la sesion la validacion del OTP
                        const rtaGetPerfil = await getColeccionData(req.body.sesionToken.urlMongo, coleccion, _id);
                        if(rtaGetPerfil.OTP_V === 'N' ){
                            const rtaPut = await putColeccion(coleccion,_id,null,{'data.OTP_V':'S'},creadoEl,req.body.sesionToken.urlMongo,req.body.sesionLog,{});
                            
                            if(rtaPut && !rtaPut.error){
                                //falta revisar aca 
                                //****************************************** */
                                //await notificaColeccion(coleccion,coleccion,rtaReturn)
                                const data =[{
                                    _id:_id
                                }]
                                
                                //SocketConexion.notificaColeccion(coleccion,coleccion,{data:data})
                                //await notificaColeccion(coleccion,coleccion,{data:data})
                                let rtaReturn = await armaReturn(200,'ok','')
                                return res.json(rtaReturn)    
                            }else{
                                res.status(500);
                                let rtaReturn = await armaReturn(500,'error interno en el servidor','')
                                return res.json(rtaReturn)                
                            }
                        }
                        res.status(200);
                        let rtaReturn = await armaReturn(200,'ok','')
                        return res.json(rtaReturn)   
                    }
                    res.status(400);
                    let rtaReturn = await armaReturn(400,'código no válido','')
                    return res.json(rtaReturn)  
 
            }
        }   
        res.status(400);
        let rtaReturn = await armaReturn(400,'_id no válido o código OTP faltante ','')
        return res.json(rtaReturn)  

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}


const generaOtp = async() =>{
    try {
        let datos = null
        let nombreApp = 'Ciudadania Digital Misionera'
        let secret = speakeasy.generateSecret({
            name: nombreApp
        })    
        if (secret) {
            datos = {
                ...secret
            }

            
             let data = await promiseToCreateQRcode(secret.otpauth_url);
             Object.assign(datos, data);
        }
        return datos
    } catch (error) {

        return null
    }
}


let promiseToCreateQRcode = function (text) {
    return new Promise(function (resolve,reject) {
        qrCode.toDataURL(text, function (err, data_url) {
            if (err){
              reject(err); // or some message
            } else {
                resolve ({
                    qrHTML: '<img src="' + data_url + '">',
                    qrSrc: data_url
                })
            }
        });
      });
};

module.exports = {
    otpPost,
    otpValida
}
