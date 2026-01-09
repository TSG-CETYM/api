const bcrypt = require("bcryptjs");
const mongodb = require('../dataBase/conexionMongo');
//let db
const { getCreadoEl,getExpiraEl } = require("../helpers/funciones");

const postColeccionPassword = async (urlMongo, coleccion,_id,Password) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const creadoEl = await getCreadoEl();
        const passwordEncriptada = await bcrypt.hash(Password, 10); // encripta la contraseña
        let data ={
            idColeccion: _id, 
            password: passwordEncriptada, 
        }
        let resultado = await db.collection(`${coleccion}Password`).insertOne({ 
            data,
            creadoEl:creadoEl
        })
        if(resultado.insertedId){
            return _id;
        }
        return null
    } catch (error) {
        return null;
    }
}

const putColeccionPassword = async (urlMongo, coleccion,_id,currentPassword, newPassword, isRestablecePassword = false) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        // busca las contraseñas de la coleccion
        let resultado = await db.collection(`${coleccion}Password`).find({"data.idColeccion":_id}).sort({'creadoEl':-1}); // ordena de la ultima a la primera
        const resultadoArray = await resultado.toArray()
        if(resultadoArray.length > 0){
            
            // compara la actual con la enviada por el usuario solo si isRestablecePassword de lo contrrio
            // el middleware validaRestablecePassword ya lo hizo
            if (!isRestablecePassword) {
                if( !(await bcrypt.compare(currentPassword, resultadoArray[0].data.password))){
                    return "noCoinciden"
                }    
            }
            

            // verifica si la contraseña se utilizo anteriormente
            for (indice in resultadoArray){
                if( await bcrypt.compare(newPassword, resultadoArray[indice].data.password)){
                    return "utilizado"
                }
            }

        }
        const creadoEl = await getCreadoEl();
        const passwordEncriptada = await bcrypt.hash(newPassword, 10); // encripta la contraseña
        let data ={
            idColeccion: _id, 
            password: passwordEncriptada, 
        }
        resultado = await db.collection(`${coleccion}Password`).insertOne({ 
            data,
            creadoEl:creadoEl
        })
        if(resultado.insertedId){
            return _id;
        }
        return null
    } catch (error) {
        return null;
    }
}


const getUltimoPassword = async (urlMongo, coleccion,_id) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        // busca las contraseñas de la coleccion
        let resultado = await db.collection(`${coleccion}Password`).find({"data.idColeccion":_id}).sort({'creadoEl':-1}).limit(1); // ordena de la ultima a la primera
        const resultadoArray = await resultado.toArray()
        if(resultadoArray.length > 0){  
            // retorna la contraseña y la fecha de creacion 
            return {password: resultadoArray[0].data.password, creadoEl: resultadoArray[0].creadoEl}
        }
        return null
    } catch (error) {
        return null;
    }
}

module.exports = {
    postColeccionPassword,
    putColeccionPassword,
    getUltimoPassword
}