const mongodb = require('../dataBase/conexionMongo');
let objectID = require('mongodb').ObjectId;

exports.function = async (parametros, body) => {
    try {
        if (!body || typeof body !== 'object') {
            return { "error": true, "valor": "Body requerido" };
        }

        const { coleccion, data, requestInfo } = body;

        if (!requestInfo || !requestInfo.metodo) {
            return { "error": true, "valor": "RequestInfo y metodo son requeridos" };
        }

        if (!data) {
            return { "error": true, "valor": "Data es requerido" };
        }
        // Valida la coleccion
        if (coleccion != 'produccionPrimaria') {
            return { "error": true, "valor": "La coleccion no es la correcta" };
        }

        // Si el metodo es Post, validamos que en data.actividadVinculada no repida idActividadVinculadaATM
        if (requestInfo.metodo === 'POST') {
            const duplicateError = validateDuplicateActivities(data.actividadVinculada);
            if (duplicateError) {
                return duplicateError;
            }
        }


        // Si el metodo es Put, buscamos el registro en la base de datos
        if (requestInfo.metodo === 'PUT' && requestInfo.params && requestInfo.params._id) {
            const putValidationError = await validatePutOperation(requestInfo, data, coleccion, body.sesionLog);
            if (putValidationError) {
                return putValidationError;
            }
        }

        return { "error": false, "valor": '' }
    } catch (error) {
        return { "error": true, "valor": `Error interno: ${error.message}` }
    }
}

function validateDuplicateActivities(actividadVinculada) {
    if (!actividadVinculada || !Array.isArray(actividadVinculada)) {
        return null;
    }

    const idsActividadesActivas = actividadVinculada
        .filter(item => item.idActividadVinculadaATM && (item.estado === 'A' || item.estado === '' || !item.estado))
        .map(item => item.idActividadVinculadaATM);

    const hasDuplicates = new Set(idsActividadesActivas).size !== idsActividadesActivas.length;
    if (hasDuplicates) {
        return { "error": true, "valor": "No se pueden repetir idActividadVinculadaATM en actividadVinculada" };
    }

    return null;
}


function actualizaActividad(original, cambios) {
    cambios.forEach(cambio => {
        const index = original.findIndex(item => item.id === cambio.id);

        if (index !== -1) {
            // Si existe, actualizamos solo las propiedades que vengan en el cambio
            original[index] = { ...original[index], ...cambio };
        } else {
            // Si no existe, lo agregamos al array
            original.push(cambio);
        }
    });

    return original;
}




async function validatePutOperation(requestInfo, data, coleccion, sesionLog) {
    if (!sesionLog || !sesionLog.urlMongo) {
        return { "error": true, "valor": "URL de MongoDB requerida para operaciones PUT" };
    }

    try {
        let db = await new mongodb.MongoConexion().initDb(sesionLog.urlMongo);
        const registro = await db.collection(coleccion).findOne({ _id: new objectID(requestInfo.params._id) });

        if (!registro) {
            return { "error": true, "valor": "No se encontró el registro con el ID proporcionado" };
        }


        // Actualizamos el array de actividadVinculada con los cambios.
        const arrayActualizado = actualizaActividad(registro.data.actividadVinculada, data.actividadVinculada);

        // Validamos que no haya duplicados en el array actualizado.
        const duplicateError = validateDuplicateActivities(arrayActualizado);
        if (duplicateError) {
            return duplicateError;
        }

        return null;
    } catch (error) {
        return { "error": true, "valor": `Error al validar operación PUT: ${error.message}` };
    }
}