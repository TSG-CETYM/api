const mongodb = require('../dataBase/conexionMongo');
let objectID = require('mongodb').ObjectId;
const { getCreadoEl,getExpiraEl } = require("../helpers/funciones");


const getSesionActivas = async (coleccion,idColeccion) =>{
    try {
        let db = await new mongodb.MongoConexion().initDb(process.env.MONGODB);
        const resultado = await db.collection('sesiones').find({'coleccion':coleccion,"idColeccion":idColeccion}).sort( {'expira':-1} );
        const resultadoArray = await resultado.toArray()
        if(resultadoArray.length > 0){
            return resultadoArray    
        }
        return []
    } catch (error) {
        return null;
    }
}


const getSesion = async (idSesion, urlMongo = process.env.MONGODB) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        let fechaActual = await getCreadoEl();
        const resultado = await db.collection('sesiones').findOne({'_id':new objectID(idSesion)});
        if(resultado){
            if (fechaActual > resultado.expira){
                return null
            }
            return resultado;
        }
        return null
    } catch (error) {
        return null;
    }
}


const putSesion = async (urlMongo,idSesion,parametros) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        switch (parametros.operacion) {
            case "sesion": // parametros(coleccion,idColeccion,clientId)
                const expira = await getExpiraEl(12,0,0);
                // si el login se realiza con facetec graba la fecha y hora del proceso de facetec
                let facetec = "N";
                if(parametros.facetec === "S"){
                    facetec = await getCreadoEl();
                }
                resultado = await db.collection('sesiones').updateOne(
                    { '_id':new objectID(idSesion)},
                    { $set: { 'coleccion': parametros.coleccion,'idColeccion': parametros.idColeccion,'expira':expira,"facetec": facetec} }
                )
                // verifica si la sesion es de la coleccion ciudadano , vincula el idAppCleinte a la coleccion ciudadano
                if (resultado.matchedCount > 0) {
                    let rtaCiudadano = await db.collection('ciudadano').findOne({'_id':new objectID(parametros.idColeccion)});
                    if (rtaCiudadano){
                       let encontroAppCliente=false
                       let appClientesVinculadasAdd = []
                       if(rtaCiudadano.data.appClientesVinculadas){
                          if(rtaCiudadano.data.appClientesVinculadas.indexOf(`${parametros.clientId}`) != -1){
                              encontroAppCliente = true
                          }else{
                              appClientesVinculadasAdd = rtaCiudadano.data.appClientesVinculadas;
                              appClientesVinculadasAdd.push(parametros.clientId)
                          }
                       }
                       if(encontroAppCliente == false){
                          let resultadoUpdate = await db.collection('ciudadano').updateOne(
                              // Busca el documento
                              { '_id':new objectID(parametros.idColeccion) },
                              {
                                  $set: { 
                                      'data.appClientesVinculadas': appClientesVinculadasAdd
                                   }
                              })
                       }
                    }
                    return 'ok' ;
                }
              break;
            case "scope": // parametros(scopeAutorizados)
                resultado = await db.collection('sesiones').updateOne(
                    { '_id':new objectID(idSesion)},
                    {  $set: { 'scopeAutorizados': parametros.scopeAutorizados }}
                )
              break;
            case "otp":
                resultado = await db.collection('sesiones').updateOne(
                    { '_id':new objectID(idSesion)},
                    {  $set: { 'otp': parametros.otp }}
                )
              break;
            case "facetec":
                resultado = await db.collection('sesiones').updateOne(
                    { '_id':new objectID(idSesion)},
                    {  $set: { 'facetec': parametros.facetec }}
                )
              break;                   
            case "usos":
                resultado = await db.collection('sesiones').updateOne(
                    { '_id':new objectID(idSesion)},
                    {  $inc: { usos: 1 }}
                )
              break;                                            
              
        }
        if (resultado.matchedCount > 0) {
            return 'ok' ;
        }    
        return null
    } catch (error) {
        return null;
    }
}


module.exports = {
    getSesionActivas,
    getSesion,
    putSesion
}