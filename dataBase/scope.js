const mongodb = require('../dataBase/conexionMongo');
let objectID = require('mongodb').ObjectId;
//let db

const getScopes = async () =>{
    let db = await new mongodb.MongoConexion().initDb(process.env.MONGODBAPPCLIENTE);
    try {
        const resultado = await db.collection('scope').find();
        const resultadoArray = await resultado.toArray()
        let resultadoReturn =  resultadoArray.map( (scope) => {
            scope[`idScope`] = scope._id;
            delete scope._id;
            return scope;
        });
        if(resultadoReturn.length > 0){
            return resultadoReturn    
        }
        return []
    } catch (error) {
        return null;
    }
}

const getScope = async (idScope) =>{
    let db = await new mongodb.MongoConexion().initDb(process.env.MONGODBAPPCLIENTE);
    try {
        const resultado = await db.collection('scope').findOne({'_id':new objectID(idScope)});
        if(resultado){
            return [{
                idScope:resultado._id.toString(),
                tipo:resultado.tipo,
                valorInterno:resultado.valorInterno,
                descripcion:resultado.descripcion,
                coleccionRelacion:resultado.coleccionRelacion,
                valorInternoRelacion:resultado.valorInternoRelacion,
                etiqueta:resultado.etiqueta,
                estado:resultado.estado
            }]    
        }
        return []
    } catch (error) {
        return null;
    }
}

const postScope = async (tipo,valorInterno,descripcion,coleccionRelacion,valorInternoRelacion,etiqueta) =>{
    try {
        if(valorInternoRelacion == null){
            valorInternoRelacion = []
        }
        let db = await new mongodb.MongoConexion().initDb(process.env.MONGODB);
        const resultado = await db.collection('scope').insertOne({ 
            tipo: tipo, 
            valorInterno: valorInterno, 
            descripcion:descripcion,
            coleccionRelacion:coleccionRelacion,
            valorInternoRelacion:valorInternoRelacion,
            etiqueta:etiqueta,
            estado:'A'})
        if(resultado.insertedId){
            let rta = await db.collection('scope').findOne({'_id':new objectID(resultado.insertedId.toString())});
            return [{
                idScope:rta._id.toString(),
                tipo:rta.tipo,
                valorInterno:rta.valorInterno,
                descripcion:rta.descripcion,
                coleccionRelacion:rta.coleccionRelacion,
                valorInternoRelacion:rta.valorInternoRelacion,
                etiqueta:rta.etiqueta,
                estado:rta.estado
            }]
        }    
        return null
    } catch (error) {
        return null;
    }
}

const putScope = async (idScope,tipo,valorInterno,descripcion,coleccionRelacion,valorInternoRelacion,etiqueta,estado) =>{
    try {
        let db = await new mongodb.MongoConexion().initDb(process.env.MONGODB);
        const resultado = await db.collection('scope').updateOne(
            // Busca el documento
            { '_id':new objectID(idScope) },
            {
                $set: { 
                    'tipo': tipo,
                    'valorInterno': valorInterno,
                    'descripcion': descripcion,
                    'coleccionRelacion':coleccionRelacion,
                    'valorInternoRelacion':valorInternoRelacion,
                    'etiqueta':etiqueta,
                    'estado': estado
                 }
            }
        )
        if (resultado.matchedCount >= 0) {
            let rta = await db.collection('scope').findOne({'_id':new objectID(idScope)});
            return [{
                idScope:rta._id.toString(),
                tipo:rta.tipo,
                valorInterno:rta.valorInterno,
                descripcion:rta.descripcion,
                coleccionRelacion:rta.coleccionRelacion,
                valorInternoRelacion:rta.valorInternoRelacion,
                etiqueta:rta.etiqueta,
                estado:rta.estado
            }]
        }    
        return null
    } catch (error) {
        return null;
    }
}

module.exports = {
    getScopes,
    getScope,
    postScope,
    putScope

}