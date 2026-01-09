const mongodb = require('../dataBase/conexionMongo');
let objectID = require('mongodb').ObjectId;
//let db


const getOTP = async (urlMongo, coleccion,idColeccion) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('otp').findOne({'coleccion':coleccion,'idColeccion':idColeccion});
        if(resultado){
            return [{
                idOTP:resultado._id.toString(),
                coleccion:resultado.coleccion,
                idColeccion:resultado.idColeccion,
                valor:resultado.valor
            }]    
        }
        return []
    } catch (error) {
        return null;
    }
}

const postOTP = async (urlMongo, coleccion,idColeccion,valor) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('otp').findOne({'coleccion':coleccion,'idColeccion':idColeccion});
        let rta
        let idOTP = null;
        if(!resultado){
            rta = await db.collection('otp').insertOne({ 
                coleccion: coleccion, 
                idColeccion: idColeccion, 
                valor:valor}
            )
            idOTP =rta.insertedId;   
        }else{
            rta = await db.collection('otp').updateOne(
                // Busca el documento
                { '_id':new objectID(resultado._id.toString()) },
                {
                    $set: { 
                        'coleccion': coleccion,
                        'idColeccion': idColeccion,
                        'valor': valor
                     }
                }
            )
            idOTP =resultado._id.toString();
        }
        if (idOTP) {
            let rta = await db.collection('otp').findOne({'_id':new objectID(idOTP)});
            return [{
                idOTP:rta._id.toString(),
                coleccion:rta.coleccion,
                idColeccion:rta.idColeccion,
                valor:rta.valor    
            }]
        } 

        return null
    } catch (error) {
        return null;
    }
}




module.exports = {
    getOTP,
    postOTP

}