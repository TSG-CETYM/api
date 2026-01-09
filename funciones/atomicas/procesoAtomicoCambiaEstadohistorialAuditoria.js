const { getColeccionKey, putColeccion } = require('../../dataBase/coleccion');

// TODAS LAS FUNCIONES ATOMICAS DEBEN TENER EN LA SALIDA UN ARRAY CON UNO O VARIOS OBJETOS. QUE CONTENGA LOS SIGUIENTES CAMPOS:

//   {
//       coleccion:'', // Nombre de la coleccion afectada
//       operacion:'', // Tipo de operacion realizada: POST, PUT
//       id:'', // ID del registro 
//       rtaOperacion:''
//   }



/**
 * Funcion encargada del proceso atomico para coleccion historialAuditoria
 * @param {Object} parametros { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient }
 * @returns {Object} {ok: boolean, mensaje: string}
 */
exports.function = async (parametros, _null = null) => {
    try {
        const { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient } = parametros[0];
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas


        // Primero buscamos el registro recien insertado o modificado en la coleccion de historialAuditoria
        const idOperacion = resultadoOperaciones[0][0]._id; // id de la operacion
        const consulta = { _id: idOperacion };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), body.coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra la operacion se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${body.coleccion}, id: ${idOperacion}` }

        // Obtenemos del registro el array de idOrigen
        const historialAuditoria = rtaGet[0] // Registro de historialAuditoria

        // Obtenemos los datos necesarios para actualizar el estado de la coleccion que está siendo auditada
        const { idRegistro, estadoAuditoria, coleccionAuditoria } = historialAuditoria.data

        if ( !idRegistro || !estadoAuditoria || !coleccionAuditoria ) return {"error": true, "valor": `Error al obtener el datos del historialAuditoria`}
            
        // Actualizamos el estado de la coleccionAuditoria (coleccion auditada)  al estadoAuditoria (nuevo estado)
        const dataUpdate = { estado: estadoAuditoria }
        const rtaPut = await putColeccion(coleccionAuditoria, idRegistro, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${coleccionAuditoria}, id: ${idRegistro}` }
        datosDeOperacionesRealizadas.push({
            coleccion: coleccionAuditoria,
            operacion: 'PUT',
            id: idRegistro,
            rtaOperacion: rtaPut.data
        })

        return { "error": false, "valor": { msj: 'ok', datosDeOperacionesRealizadas } }
    } catch (error) {
        console.log("error en catch de procesoAtomicoCambiaEstadoUsuariosYerba: ", error);
        return { "error": true, "valor": `Error en catch, revisar logs del servidor para mas detalle: ${error}` }
    }
}