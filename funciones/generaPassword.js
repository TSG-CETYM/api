const bcrypt = require("bcryptjs");
const mongodb = require('../dataBase/conexionMongo');



exports.function = async  (parametros,body) =>{
    let db = await new mongodb.MongoConexion().initDb(body.sesionLog.urlMongo);
    try {
        const password = body.data.password
        const idColeccion = body.data.idColeccion
        const coleccionPassword = body.coleccion
        const passwordEncriptada = await bcrypt.hash(password, 10);
        let resultado = await db.collection(coleccionPassword).find({"data.idColeccion":idColeccion});
        
        const resultadoArray = await resultado.toArray()

        

        if(resultadoArray.length > 0){
            for (indice in resultadoArray){
                if( await bcrypt.compare(password, resultadoArray[indice].data.password)){
                    return {"error":true,"valor":""}
                }
            }
        }
        return {"error":false,"valor":passwordEncriptada}
    } catch (error) {
        return {"error":true,"valor":""}
    }
}
