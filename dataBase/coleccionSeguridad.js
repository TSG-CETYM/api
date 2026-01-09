const mongodb = require('../dataBase/conexionMongo');
const {newKeyRedis,findRedis,putRedis} = require('./redisChache');

const validaSeguridad = async (coleccionOrigen,idColeccionOrigen,coleccionDestino, urlMongo = process.env.MONGODB) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {        
        const resultado = await db.collection(`${coleccionOrigen}Seguridad`).find({idColeccion:idColeccionOrigen,coleccion:coleccionDestino});
        const resultadoArray = await resultado.toArray()
        let resultadoReturn =  resultadoArray.map( (item) => {
            item[`idColeccionSeguridad`] = item._id;
            delete item._id;
            return item;
        });
        if(resultadoReturn.length > 0){
            return resultadoReturn    
        }
        return null
    } catch (error) {
        return null;
    }
}

const getSeguirdadColeccion = async (coleccionSeguridad, _id, coleccion, tipo, urlMongo, idAppCliente) => {
    let newKeyRedisAdd = await newKeyRedis([_id,coleccion,tipo], idAppCliente)
    const rtafindRedis = await findRedis(newKeyRedisAdd);
    if(rtafindRedis) return rtafindRedis


    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        
        const resultado = await db.collection(`${coleccionSeguridad}Seguridad`).findOne({"$and":[{'data._id':_id},{'data.coleccion':coleccion}, {'data.tipo':tipo}, {'estado':'A'}]});
        if(resultado){
            putRedis(newKeyRedisAdd,"getColeccionBase",[{
                _id:resultado._id.toString(),
                id:resultado._id.toString(),
                data: resultado.data,
                estado:resultado.estado,
                creadoEl:resultado.creadoEl
            }]);
            return [{
                id:resultado._id.toString(),
                data: resultado.data,
                estado:resultado.estado,
                creadoEl:resultado.creadoEl
            }]
        }
        return []
    } catch (error) {
        return null;
    }
}

module.exports = {
    // getColeccionSeguridadId,
    // getColeccionSeguridad,
    // getColeccionSeguridadInversa,
    // postColeccionSeguridad,
    // putColeccionSeguridad,
    validaSeguridad,
    getSeguirdadColeccion
}