const mongodb = require('./conexionMongo');
const {newKeyRedis,findRedis,putRedis} = require('./redisChache');

const getColeccionBase = async (urlMongo, coleccion,versionColeccion) =>{
    let newKeyRedisAdd = await newKeyRedis([coleccion,versionColeccion], urlMongo)
    const rtafindRedis = await findRedis(newKeyRedisAdd);
    if(rtafindRedis) return rtafindRedis

    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('colecciones').findOne({'data.coleccion':coleccion,'data.versionColeccion':versionColeccion});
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
    getColeccionBase
}