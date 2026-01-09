const mongodb = require('../dataBase/conexionMongo');
let objectID = require('mongodb').ObjectId;
//let db


const getNotificacionesPush = async (urlMongo, idAppCliente,creadoEl,coleccion,_id) =>{
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    let rtaData = [];  
    try {
        const resultado = await db.collection('notificaciones').find(
            {$and:[{"data.idAppCliente":idAppCliente},{"data.tipoNotificacion":"push"},{creadoEl: {$gt: creadoEl}},{estado:'F'}]});
        const resultadoArray = await resultado.toArray()

         

        for (const notificacion in resultadoArray) {
            if(resultadoArray[notificacion].data.coleccionDestino === "appCliente" || 
              (resultadoArray[notificacion].data.coleccionDestino === coleccion && resultadoArray[notificacion].data.idColeccionDestino === _id)){
                //busca la plantilla de la notificacion
                let rtaPlantilla = await db.collection('notificacionesPlantillas').findOne({ '_id':new objectID(resultadoArray[notificacion].data.idPlantilla)});
                if(rtaPlantilla){
                    let titulo = rtaPlantilla.data.encabezado;
                    let cuerpo = rtaPlantilla.data.cuerpo;
                    let parametros = resultadoArray[notificacion].data.parametros.split(";");
                    for (var i=0; i<parametros.length; i++){
                         indice = i +1;
                         cuerpo = cuerpo.replace(`{${indice}}`,parametros[i])
                    }
                    let rtaItem = {}
                    Object.assign(rtaItem, {notificacion: resultadoArray[notificacion]._id.toString()});
                    Object.assign(rtaItem, {idAppCliente:idAppCliente});
                    Object.assign(rtaItem, {titulo: titulo});
                    Object.assign(rtaItem, {cuerpo: cuerpo});
                    Object.assign(rtaItem, {creadoEl: resultadoArray[notificacion].creadoEl});
                    rtaData.push(rtaItem)                
                }
            }
        }
        return rtaData
    } catch (error) {
        return rtaData;
    }
}



module.exports = {
    getNotificacionesPush
}