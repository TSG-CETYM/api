
const { getColeccion,actualizaColeccionDataPorLink} = require("../dataBase/coleccion");
const { armaReturn,tokenColeccionValidaData,linkValidaDataWhatsApp,enviaLinkCorreo,creaLink } = require("../helpers/funciones");
const { SocketConexion } = require('../helpers/newSocket');

const { appClienteGet } = require("../dataBase/appClientes");


const postColeccionValidaDataLink = async (req = request,res = response) => {
    try {
        const { dataKey  } = req.body;
        if(!dataKey){
            res.status(400);
            let rtaReturn = await armaReturn(400,'dataKey no enviada','')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }

        const rtaGetColeccion = await getColeccion(req.body.sesionToken.coleccion, req.body.sesionToken._id, req.body.sesionToken.urlMongo);

        if(!rtaGetColeccion){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno generar proceso de validación','')
            return res.json(rtaReturn)
        }
        const token = await tokenColeccionValidaData(req.body.sesionToken.coleccion,req.body.sesionToken._id,dataKey,rtaGetColeccion[0].data[`${dataKey}`], req.body.sesionToken.idAppCliente);
        if(!token){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno al generar el token de validación','')
            return res.json(rtaReturn)
        }
        const link = process.env.URLCiudadanoDigital + '/api/coleccionValidaDataLink?token=' + token;

        const rtaCreaLink = await creaLink(link);

        if(!rtaCreaLink){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno al enviar el link de validación','')
            return res.json(rtaReturn)
        }

        let rtaEnviaLink = null;
        switch (dataKey) {
            case "email":
                rtaEnviaLink = await enviaLinkCorreo(rtaGetColeccion[0].data[`${dataKey}`],rtaCreaLink,rtaGetColeccion[0].data.nombre, 'validaData');
            break;
            case "telefono":
                rtaEnviaLink = await linkValidaDataWhatsApp(rtaGetColeccion[0].data[`${dataKey}`],rtaCreaLink,rtaGetColeccion[0].data.nombre);
            break;
        }
        if(!rtaEnviaLink){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno al enviar el link de validación','')
            return res.json(rtaReturn)
        }
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok','')
        return res.json(rtaReturn)            

        
    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(510,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}
const getColeccionValidaDataLink = async (req = request,res = response) => {
    try{
         const { password } = req.body;
         let coleccion = req.body.sesionToken.coleccion ;
         let _id =req.body.sesionToken._id;
         let keyData =req.body.sesionToken.keyData;
         let keyDataValor =req.body.sesionToken.keyDataValor;
         let idAppCliente =req.body.sesionToken.idAppCliente;
         // actualiza el vlaor de validacion de la data
         let urlMongo = process.env.MONGODB;
         if (idAppCliente) { // sacar en version final
            let appCliente = await appClienteGet(idAppCliente);
            if (appCliente && appCliente[0] && appCliente[0].data.tipo) {
            urlMongo = appCliente[0].data[appCliente[0].data.tipo].mongo
            }else{
                rtaReturn = await armaReturn(104, "error obteniendo los datos de la AppCliente para la sesión" ,'')
                res.status(400);
                return res.json(rtaReturn)
            }   
         }
         
        const rtaAct = await actualizaColeccionDataPorLink(urlMongo, coleccion,_id,keyData,keyDataValor);
        if(!rtaAct){
            return  res.render('error',{inStatus: 400, msj:'Ocurrio un error al validar la informacion.'});
        }
         
         res.status(200);
         let rtaReturn = await armaReturn(200,'data validada !',{
            coleccion:coleccion,
            _id:_id
        })
         // activa notificacion por socket
         SocketConexion.notificaColeccionV1('notifica',coleccion,_id, _id)
         
         return res.render('validaInformacion',{nombre: rtaAct, metodo:keyData});
         

    }catch(error){
        return  res.render('error',{inStatus: 400, msj:'Ocurrio un error en el servidor tratando de validar la informacion.'});
        
    }
}

module.exports = {
    postColeccionValidaDataLink,
    getColeccionValidaDataLink
}