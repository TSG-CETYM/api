const mongodb = require('./conexionMongo');
let objectID = require('mongodb').ObjectId;
//let db

const postSolicitud = async (urlMongo,data) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const { getExpiraEl, getCreadoEl } = require("../helpers/funciones");
        const expira = await getExpiraEl(0,0,30);
        data["expira"] = expira;
        const creadoEl = await getCreadoEl();
        const resultado = await db.collection(`solicitud`).insertOne({  
            data,
            creadoEl
        })
        if(resultado.insertedId){
            return resultado.insertedId.toString()
        }    
        return null
    } catch (error) {
        return null;
    }
}

const putSolicitud = async (urlMongo,idSolicitud,data) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        let resultado = await db.collection('solicitud').updateOne(
            { '_id':new objectID(idSolicitud)},
            {  $set: { 'data.resultadoProceso': data.resultadoProceso,'data.estado': data.estado,'data.resultadoMensaje': data.resultadoMensaje }}
        )
        if (resultado.modifiedCount > 0 || resultado.matchedCount > 0) {
            resultado = await db.collection('solicitud').findOne({'_id':new objectID(idSolicitud)});
            if(resultado){
                return resultado;
            }
        }    

        return null
    } catch (error) {
        return null;
    }
}

module.exports = {
    postSolicitud,
    putSolicitud
}
