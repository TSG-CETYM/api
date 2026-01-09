const { getColeccionKey, putColeccion, postColeccion } = require('../../dataBase/coleccion');
let objectID = require('mongodb').ObjectId;
const COLECCION_REVERSION_PROCESOS = 'reversionProcesos';
const VALOR_EJECUTADO_DEFAULT = "N"
const COLECCION_FACTURA = 'transaccionVenta'
const COLECCION_REGISTRO_PESAJES = 'registroPesaje'
const PROCESO_PESAJE = 'PE'
const PRODUCTO_HOJA_VERDE = 'HV'



// TODAS LAS FUNCIONES ATOMICAS DEBEN TENER EN LA SALIDA UN ARRAY CON UNO O VARIOS OBJETOS. QUE CONTENGA LOS SIGUIENTES CAMPOS:

//   {
//       coleccion:'', // Nombre de la coleccion afectada
//       operacion:'', // Tipo de operacion realizada: POST, PUT
//       id:'', // ID del registro 
//       rtaOperacion:''
//   }

function arraysIguales(a, b) {
    return a.length === b.length && new Set(a).size === new Set(b).size && [...new Set(a)].sort().toString() === [...new Set(b)].sort().toString();
}


/**
 * Esta funcion se encarga de el cambio de estado del pesaje de bascula usado
 */
const administraPesajesBascula = async ({ cantidad, dataPesaje, creadoEl, urlMongo, sesionLog, body, mongoClient }) => {
    try {
        // Si tiene un idRegistroPesaje y es un uuid valido, debemos actualizar el estado del pesaje a F (finalizado)
        if (dataPesaje && dataPesaje.idRegistroPesaje && objectID.isValid(dataPesaje.idRegistroPesaje)) {
            const dataUpdate = { estado: 'F' }
            const rtaPut = await putColeccion(COLECCION_REGISTRO_PESAJES, dataPesaje.idRegistroPesaje, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) return { "ok": false, "mensaje": `Ocurrio un error al modificar registro del pesaje` }
            const cantidadRegistrada = Math.abs((rtaPut.data[0].data.pesoBruto - rtaPut.data[0].data.pesoNeto) - cantidad) // La cantidad registrada en el pesaje
            // Si la diferencia entre la cantidad registrada en el pesaje y la cantidad de la transaccion es mayor a 1 kg, retornamos error
            if (cantidadRegistrada > 1) {
                return {
                    ok: false,
                    mensaje: `La cantidad registrada en el pesaje (${cantidadRegistrada} kg) difiere en mas de 1 kg con la cantidad de la transaccion (${cantidad} kg). Verifique los datos.`
                }
            }
        }

        return {
            ok: true,
            mensaje: 'ok'
        }

    } catch (error) {
        console.log('error en catch de administraPesajesBascula: ', error);
        return {
            ok: false,
            mensaje: `Error en administrar pesaje báscula: ${error}`
        }
    }
}


/**
 * Funcion encargada del proceso atomico de coleccion transacciones para Yerba Mate
 * @param {Object} parametros { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient }
 * @returns {Object} {ok: boolean, mensaje: string}
 */
exports.function = async (parametros, _null = null) => {
    try {
        const { bodyOperacion, bodyOriginal, resultadoOperaciones, creadoEl, urlMongo, sesionLog, body, metodo, mongoClient } = parametros[0];
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas

        // Lo primero que debemos hacer es validar si existe el  array transaccionesOrigen y que al menos tenga un elemento
        const transaccionesOrigen = body.transaccionesOrigen
        if (!transaccionesOrigen || transaccionesOrigen.length === 0) {
            return { "error": true, "valor": "No se encontraron transacciones origen" }
        }

        // Luego buscamos el registro recien insertado en la coleccion de transacciones
        const idOperacion = resultadoOperaciones[0][0]._id; // id de la operacion
        const consulta = { _id: idOperacion };
        let rtaGet = await getColeccionKey(JSON.stringify(consulta), body.coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
        // Si no se encuentra la operacion se retorna error
        if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${body.coleccion}, id: ${idOperacion}` }

        // Obtenemos del registro el array de idOrigen
        const transaccion = rtaGet[0] // Registro de la transaccion
        let idOrigen = transaccion.data.idOrigen // Array de idOrigen

        // Si el estado de procesamiento es PE y el producto es HV y tiene pesaje, llamamos a la funcion que administra los pesajes de bascula
        if (transaccion.data.estadoProcesamiento == PROCESO_PESAJE && transaccion.data.producto == PRODUCTO_HOJA_VERDE && transaccion.data.pesaje) {
            const rtaPesaje = await administraPesajesBascula({
                cantidad: transaccion.data.cantidad,
                dataPesaje: transaccion.data.pesaje,
                body,
                creadoEl,
                mongoClient,
                sesionLog,
                urlMongo
            })
            // Si hubo un error en la funcion retornamos el error
            if (!rtaPesaje.ok) return { "error": true, "valor": rtaPesaje.mensaje}
        }


        // Obtengo los ids dentros de transaccionesOrigen
        let idsTransaccionesOrigen = transaccionesOrigen.map(item => item.idTransaccion)

        // Comparar que el array de idOrigen sea igual al array de transaccionesOrigen. Si ambos tienen los mismos elementos
        if (!arraysIguales(idsTransaccionesOrigen, idOrigen)) {
            return { "error": true, "valor": `Error transaccionesOrigen no coincide con idOrigen` }
        }

        const lotesNuevos = [] // Array que contendra los id de los lotes nuevos

        // Ahora debemos recorrer el array de transaccionesOrigen y realizar las operaciones correspondientes
        for (let i = 0; i < transaccionesOrigen.length; i++) {
            const { idTransaccion: idItemTransaccion, cantidad: cantidadItemtransaccion } = transaccionesOrigen[i];
            // Buscamos el registro dentro de la coleccion de transacciones
            const consulta = { _id: idItemTransaccion };
            let rtaGet = await getColeccionKey(JSON.stringify(consulta), body.coleccion, null, null, null, null, null, null, urlMongo, mongoClient);
            // Si no se encuentra la operacion se retorna error
            if ((rtaGet && rtaGet.length == 0) || (rtaGet && typeof rtaGet[0] == 'string' && rtaGet[0] == 'error')) return { "error": true, "valor": `Error al hacer get en ${body.coleccion}, id: ${idItemTransaccion}` }

            // Verificamos su estado y si es diferente a A retornamos error
            const transaccion = rtaGet[0] // Registro de la transaccion
            if (transaccion.estado !== 'A') return { "error": true, "valor": `Error transaccion ${idItemTransaccion} no esta en estado A` }

            // Ademas verificamos que su cantidad no sea menor a la cantidad de la transaccion
            if (transaccion.data.cantidad < cantidadItemtransaccion) return { "error": true, "valor": `Error transaccion ${idItemTransaccion} no tiene suficiente cantidad` }

            // Luego debemos actualizar la transaccion enontrada
            // Primero debemos establecer su estado en F (finalizado)
            const dataUpdate = { estado: 'F' }
            const rtaPut = await putColeccion(body.coleccion, idItemTransaccion, null, { data: dataUpdate }, creadoEl, urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (rtaPut && rtaPut.error) return { "error": true, "valor": `error al hacer put en ${body.coleccion}, id: ${idItemTransaccion}` }
            datosDeOperacionesRealizadas.push({
                coleccion: body.coleccion,
                operacion: 'PUT',
                id: idItemTransaccion,
                rtaOperacion: rtaPut.data
            })


            // Agrego al array de transaccionesOrigen el id del propietario
            transaccionesOrigen[i].idPropietario = transaccion.data.idPropietario

            // Si existe una diferencia entre la cantidad de la transaccion y la cantidad de la transaccion origen debemos crear una nueva transaccion
            // con los mismos datos, pero con la cantidad restante y estado A
            if (transaccion.data.cantidad > cantidadItemtransaccion) {
                const nuevaCantidad = transaccion.data.cantidad - cantidadItemtransaccion
                let dataNuevaTransaccion = {
                    ...transaccion.data,
                    cantidad: nuevaCantidad
                }
                const rtaPost = await postColeccion(body.coleccion, dataNuevaTransaccion, creadoEl, "A", urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
                if (!rtaPost || !rtaPost[0]._id) return { "error": true, "valor": `error al hacer post en ${body.coleccion}` }
                datosDeOperacionesRealizadas.push({
                    coleccion: body.coleccion,
                    operacion: 'POST',
                    id: '',
                    rtaOperacion: rtaPost
                })
                // Agregamos el id de la nueva transaccion al array de lotesNuevos
                lotesNuevos.push(rtaPost[0]._id)
            }

        }





        // debemos agrupar los propietarios con sus cantidades
        const propietarios = {}
        let totalOrigenes = 0

        // Recorro las transacciones origen y agrego los propietarios con sus cantidades
        transaccionesOrigen.forEach(item => {
            if (propietarios[item.idPropietario]) {
                propietarios[item.idPropietario] += item.cantidad
            } else {
                propietarios[item.idPropietario] = item.cantidad
            }
            totalOrigenes += item.cantidad
        })

        // Analizo si tengo uno o mas propietarios
        const propietariosKeys = Object.keys(propietarios)

        const dataFacturacion = []
        if (propietariosKeys.length == 1) {
            const propietario = propietariosKeys[0]
            // Verifico si el propietario es distinto al idPropietario de la transaccion
            if (propietario != transaccion.data.idPropietario) {
                // Si tengo solo un propietario creo la data para una unica transaccion
                const dataFactura = {
                    idVendedor: propietario, // el usuario dueño de las transacciones de origen (Productor Primario).
                    idComprador: transaccion.data.idPropietario, // usuario propietario del nuevo registro generado en la colección transaccion
                    producto: transaccion.data.producto,
                    fecha: transaccion.data.fechaHora,
                    cantidad: transaccion.data.cantidad, // la cantidad (_cantidad) de la nueva transacción.
                    precioUnitarioEstablecido: transaccion.data.precioUnitario,
                    idTransaccion: idOperacion,
                    idLiquidacion: ''
                }
                dataFacturacion.push(dataFactura)
            }
        } else {
            // Si existen mas de 1 propietario los iteramos y creamos una data factura para cada uno
            for (const propietario of propietariosKeys) {
                // Verifico si el propietario es distinto al idPropietario de la transaccion
                if (propietario != transaccion.data.idPropietario) {
                    const cantidad = propietarios[propietario]
                    // Calculamos el porcentaje de la cantidad del propietario basado en el total de las transacciones origen
                    const porcentaje = (cantidad / totalOrigenes) * 100
                    let cantidadFacturada = (transaccion.data.cantidad * porcentaje) / 100
                    cantidadFacturada = Math.round(cantidadFacturada * 100) / 100 // Redondeo a 2 decimales
                    const dataFactura = {
                        idVendedor: propietario,
                        idComprador: transaccion.data.idPropietario,
                        producto: transaccion.data.producto,
                        fecha: transaccion.data.fechaHora,
                        cantidad: cantidadFacturada, //  valor calculado con el porcentaje
                        precioUnitarioEstablecido: transaccion.data.precioUnitario,
                        idTransaccion: idOperacion,
                        idLiquidacion: '',
                    }
                    dataFacturacion.push(dataFactura)
                }
            }
        }

        // Debemos iterar el array de dataFacturacion y crear un registro en la coleccion de facturacion por cada uno
        for (let i = 0; i < dataFacturacion.length; i++) {
            const data = dataFacturacion[i]
            const rtaPost = await postColeccion(COLECCION_FACTURA, data, creadoEl, "A", urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
            if (!rtaPost || !rtaPost[0]._id) return { "error": true, "valor": `error al hacer post en facturacion` }
            datosDeOperacionesRealizadas.push({
                coleccion: COLECCION_FACTURA,
                operacion: 'POST',
                id: '',
                rtaOperacion: rtaPost
            })
        }



        // Una vez procesadas todas las transacciones origen, debemos crear un registro en la coleccion de reversionProcesos
        const dataReversionProcesos = {
            idLoteNuevoPadre: idOperacion, // Contiene el id de la transaccion origen
            lotesNuevos: [...lotesNuevos], // Contiene los id de los lotes nuevos y el id de la transaccion origen
            lotesProcesados: [...idsTransaccionesOrigen],
            ejecutado: VALOR_EJECUTADO_DEFAULT,
        }

        const rtaPost = await postColeccion(COLECCION_REVERSION_PROCESOS, dataReversionProcesos, creadoEl, "A", urlMongo, sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (!rtaPost || !rtaPost[0]._id) return { "error": true, "valor": `error al hacer post en ${COLECCION_REVERSION_PROCESOS}` }
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCION_REVERSION_PROCESOS,
            operacion: 'POST',
            id: '',
            rtaOperacion: rtaPost
        })

        const correosAEnviar = [] // Array que contendra los correos a enviar
        // Anlizamos si debemos notificar al propietario de la transaccion que una transaccion fue realizada en su nombre pero con otro usuario 
        if (transaccion.data.idPropietario != sesionLog._id) {
            const correo = {
                idAuth: sesionLog._id,
                idPropietario: transaccion.data.idPropietario,
                cantidad: transaccion.data.cantidad,
                fecha: transaccion.data.fechaHora,
                producto: transaccion.data.producto,
            }
            correosAEnviar.push(correo)
        }

        return { "error": false, "valor": { msj: 'ok', datosDeOperacionesRealizadas, correosAEnviar } }
    } catch (error) {
        console.log("error en catch de procesoAtomicoTransaccionYerba: ", error);
        return { "error": true, "valor": `Error en catch, revisar logs del servidor para mas detalle: ${error}` }
    }
}