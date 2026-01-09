const { getColeccionKey, putColeccion } = require('../../dataBase/coleccion');

// TODAS LAS FUNCIONES ATOMICAS DEBEN TENER EN LA SALIDA UN ARRAY CON UNO O VARIOS OBJETOS. QUE CONTENGA LOS SIGUIENTES CAMPOS:

//   {
//       coleccion:'', // Nombre de la coleccion afectada
//       operacion:'', // Tipo de operacion realizada: POST, PUT
//       id:'', // ID del registro 
//       rtaOperacion:''
//   }

const NUEVO_ESTADO = 'A'

/**
 * Funcion encargada del proceso atomico para coleccion documentosUsuario, se encarga de cambiar el estado al origen
 * @param {Object} parametros { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient }
 * @returns {Object} {ok: boolean, mensaje: string}
 */
exports.function = async (parametros, _null = null) => {
    try {
        const { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient } = parametros[0];
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas


        // Primero buscamos el registro recien insertado o modificado en la coleccion de documentosUsuario
        const idOperacion = resultadoOperaciones[0][0]._id; // id de la operacion
        const consulta = { _id: idOperacion };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), body.coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra la operacion se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${body.coleccion}, id: ${idOperacion}` }

        // Obtenemos el documento
        const documentoUsuario = rtaGet[0] // Registro de documentosUsuario

        // Obtenemos los datos necesarios para actualizar el estado
        const { origen } = documentoUsuario.data

        if ( !origen || !origen.coleccion || !origen.idServer ) return {"error": true, "valor": `Error al obtener el datos del documento`}
            
        // Actualizamos el estado del id idServer de la coleccion de origen al NUEVO_ESTADO
        const dataUpdate = { estado: NUEVO_ESTADO }
        const rtaPut = await putColeccion(origen.coleccion, origen.idServer, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${origen.coleccion}, id: ${origen.idServer}` }
        datosDeOperacionesRealizadas.push({
            coleccion: origen.coleccion,
            operacion: 'PUT',
            id: origen.idServer,
            rtaOperacion: rtaPut.data
        })

        return { "error": false, "valor": { msj: 'ok', datosDeOperacionesRealizadas } }
    } catch (error) {
        console.log("error en catch de procesoAtomicoCambiaEstadoIdsOrigenesDocumentos: ", error);
        return { "error": true, "valor": `Error en catch, revisar logs del servidor para mas detalle: ${error}` }
    }
}