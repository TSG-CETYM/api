const mongodb = require('../dataBase/conexionMongo');
let objectID = require('mongodb').ObjectId;


const appClienteGet = async (idAppCliente, urlMongo = process.env.MONGODBAPPCLIENTE) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('appCliente').find({'data.idAppCliente':idAppCliente});
        const resultadoArray = await resultado.toArray()
        if(resultadoArray.length > 0){
            return resultadoArray    
        }
        return []
    } catch (error) {
        return null;
    }
}

const appClienteServicio = async (idAppClienteServicio, urlMongo = process.env.MONGODBAPPCLIENTE) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('appClienteServicio').find({'data.idAppClienteServicio':idAppClienteServicio});
        const resultadoArray = await resultado.toArray()
        if(resultadoArray.length > 0){
            return resultadoArray    
        }
        return []
    } catch (error) {
        return null;
    }
}

module.exports = {
    appClienteGet,
    appClienteServicio
}