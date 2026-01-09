const { getColeccionKey, putColeccion } = require('../../dataBase/coleccion');
const { v4: uuidv4 } = require('uuid');



// TODAS LAS FUNCIONES ATOMICAS DEBEN TENER EN LA SALIDA UN ARRAY CON UNO O VARIOS OBJETOS. QUE CONTENGA LOS SIGUIENTES CAMPOS:

//   {
//       coleccion:'', // Nombre de la coleccion afectada
//       operacion:'', // Tipo de operacion realizada: POST, PUT
//       id:'', // ID del registro 
//       rtaOperacion:''
//   }



/**
 * Funcion encargada del proceso atomico para actualizar los origenes con sus destinos
 * @param {Object} parametros { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient }
 * @returns {Object} {error: boolean, valor: string}
 */
exports.function = async (parametros, _null = null) => {
    try {
        const { resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient } = parametros[0];
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Primero valida el metodo que llama la funcion, si es un put debe arrojar un error
        if (metodo.toUpperCase() === 'PUT') {
            return { "error": true, "valor": "El proceso atomico no soporta el metodo PUT" }
        }


        // Lo Primero es buscar el post realizado
        const idOperacion = resultadoOperaciones[0][0]._id; // id de la operacion
        const consulta = { _id: idOperacion };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), body.coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra la operacion se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${body.coleccion}, id: ${idOperacion}` }

        // Obtenemos el post realizado
        const postRealizado = rtaGet[0]

        // TODO: 

        // 1 .Obtenemos los origenes del post
        const origenes = postRealizado.data.origen;

        // 2. Itera el array de origenes y actualiza el destino de todos esos registros de origenes
        for (let i = 0; i < origenes.length; i++) {
            const origen = origenes[i];
            
            // Obtenemos:
                // idColeccion que hace referencia a la coleccion del origen
                // idTransaccion que hace referencia a las transaccions del origen
                // idFuncionProceso 
            
            const {
                idColeccion: idColeccionOrigen, // Coleccion del origen
                idTransaccion: idTransacciones, // ids Coleccion del origen
                idFuncionProceso
            } = origen;

            // Obtenemos los idTransacciones de los origenes
            for (let j = 0; j < idTransacciones.length; j++) {
                const idTransaccion = idTransacciones[j]; // id de la colección origen

                // Hacemos un set al destino de la coleccion origen
                const dataDestino = {
                    'data.destino': {
                        id: uuidv4(),
                        estado: "A",
                        idFuncionProceso,
                        idColeccion: body.coleccion,
                        idTransaccion: postRealizado._id.toString(),
                    }
                }



                const rtaPut = await putColeccion(idColeccionOrigen, idTransaccion, 'push', { ...dataDestino }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${idColeccionOrigen}, id: ${idTransaccion}` }
                datosDeOperacionesRealizadas.push({
                    coleccion: idColeccionOrigen,
                    operacion: 'PUT',
                    id: idTransaccion,
                    rtaOperacion: rtaPut.data
                })
            }

        }

        // 3. Actualiza el estado de la operacion a finalizado
        return { "error": false, "valor": {msj:"Proceso atomico realizado con exito", datosDeOperacionesRealizadas} }

    } catch (error) {
        console.log('error: ', error);
        
        return { "error": true, "valor": error.message }
    }

}