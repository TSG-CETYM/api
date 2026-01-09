//Controller encargado de la ruta dinamica para eliminar un usuario
const { armaReturn, getCreadoEl } = require("../helpers/funciones");
const mongodb = require('../dataBase/conexionMongo')
const { postColeccion, getColeccionKey, putColeccion } = require('../dataBase/coleccion');
const { eliminaCacheAColeccionesAfectadas, notificaAColeccionesAfectadas } = require("../helpers/operacionesAtomicas");
const { obtieneFechaArgentina } = require('./historialAuditoria');
const { v4: uuidv4 } = require('uuid');
const ORIGENES = {
    APP: 'APP',
    ADMIN: 'ADMIN',
}

const ORIGENES_PERMITIDOS = [ORIGENES.APP, ORIGENES.ADMIN];
const COLECCIONES = {
    USUARIO: 'usuario',
    USUARIO_ADMINISTRACION: 'usuarioAdministracion',
    USUARIO_ELIMINADO: 'usuarioEliminado',
}


/**
 * Elimina un usuario de la coleccion usuarios
 
 */
const eliminaUsuario = async ({ idAEliminar, urlMongo, origen, body }) => {
    let mongoClient = {}
    try {
        // Primero buscamos el usuario a eliminar
        const datosDeOperacionesRealizadas = [] // Array que contendra los datos de las operaciones realizadas
        const consultaUsuario = {
            _id: idAEliminar,
            estado: { $ne: 'B' } // Solo buscamos usuarios que no esten eliminados
        }
        let usuarioAEliminar = await getColeccionKey(JSON.stringify(consultaUsuario), COLECCIONES.USUARIO, null, 1, null, null, null, null, urlMongo);
        // Si no se encuentra el registro se retorna error
        if ((usuarioAEliminar && usuarioAEliminar.length == 0) || (usuarioAEliminar && typeof usuarioAEliminar[0] == 'string' && usuarioAEliminar[0] == 'error')) {
            return {
                ok: false,
                msj: `Error al buscar el usuario a eliminar`,
                data: null
            }
        }

        usuarioAEliminar = usuarioAEliminar[0]; // Obtenemos el primer elemento del array

        // Una vez encontrado el usuario creamos una transaccion para eliminarlo de la coleccion usuario y agregarlo a la coleccion usuario eliminado
        mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
        mongoClient.db = mongoClient.client.db()
        mongoClient.session = mongoClient.client.startSession()
        mongoClient.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });

        const creadoEl = await getCreadoEl(); // Fecha de creacion del registro
        // Primero eliminamos el usuario de la coleccion usuario
        const dataToUpdate = {
            'data.cuit': uuidv4(),
            'data.email': uuidv4(),
            'estado': 'B', // Actualizamos el estado a B
        }

        const rtaPut = await putColeccion(COLECCIONES.USUARIO, idAEliminar, null, { data: dataToUpdate }, creadoEl, urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        if (rtaPut && rtaPut.error) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession();
            return { ok: false, data: null, msj: `Ocurrio un error al eliminar el usuario` }
        } 
        datosDeOperacionesRealizadas.push({
            coleccion: COLECCIONES.USUARIO,
            operacion: 'PUT',
            id: idAEliminar,
            rtaOperacion: rtaPut.data
        })

        // Luego agregamos el usuario a la coleccion usuario eliminado
        //id, el origen y la fecha se va a guardar el correo y el CUIT
        const dataToInsert = {
            _id: idAEliminar,
            origen: origen,
            fecha: new Date(obtieneFechaArgentina()),
            correo: usuarioAEliminar.data.email,
            cuit: usuarioAEliminar.data.cuit
        }

        // Guardamos el informe de auditoria
        const rtaDataPost = await postColeccion(COLECCIONES.USUARIO_ELIMINADO, dataToInsert, creadoEl, 'A', urlMongo, body.sesionLog, body.bodyOriginal, body.frontendVersion, mongoClient);
        // Si no puede guardar la coleccion se retorna error
        if (!rtaDataPost || !rtaDataPost[0]._id){
          await mongoClient.session.abortTransaction();
          await mongoClient.session.endSession();  
          return { ok: false, data: null, msj: `Ocurrio un error al eliminar el usuario.` }
        } 
        datosDeOperacionesRealizadas.push({ coleccion: COLECCIONES.USUARIO_ELIMINADO, operacion: 'POST', id: rtaDataPost[0]._id, rtaOperacion: rtaDataPost })

        // Una vez guardado el usuario eliminado, se confirma la transaccion
        // Si todo sale bien hace el commit de la transaccion
        await mongoClient.session.commitTransaction();
        mongoClient.session.endSession();

        // Retornamos el resultado de la operacion
        return {
            ok: true,
            mensaje: 'Usuario eliminado correctamente',
            data: {
                datosDeOperacionesRealizadas
            }
        }

    } catch (error) {
        console.log("Error en eliminaUsuario: ", error);
        // Si ocurre un error en la transaccion, se aborta y se retorna el error
        if (mongoClient.session) {
            await mongoClient.session.abortTransaction();
            await mongoClient.session.endSession()
        }
        return {
            ok: false,
            mensaje: 'Error interno al eliminar el usuario',
            data: error
        }
    }
}





const eliminaUsuarioController = async (req, res, next) => {
    try {
        const { id, origen } = req.body
        // Validamos que los datos necesarios esten presentes
        if (!id || !origen || !ORIGENES_PERMITIDOS.includes(origen)) {
            res.status(400)
            const rtaReturn = await armaReturn(400, 'Error: Faltan datos para realizar la operacion o el origen no es valido.', '')
            res.json(rtaReturn)
        }

        const urlMongo = req.body.sesionToken.urlMongo
        const idUserToken = req.body.sesionToken._id

        // Luego valimos la seguridad dependiendo del origen
        switch (origen) {
            case ORIGENES.APP:
                // Si el usuario que se quiere eliminar no el es el mismo que el del token no se puede eliminar
                if (id !== idUserToken) {
                    return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para eliminar el usuario.', ''))
                }
                break;
            case ORIGENES.ADMIN:
                // En el caso de admin validamos que la coleccion del usuario del token sea usuarioAdministracion
                if (req.body.sesionToken.coleccion !== COLECCIONES.USUARIO_ADMINISTRACION) {
                    return res.status(400).json(await armaReturn(105, 'Error: No tienes permiso para eliminar el usuario.', ''))
                }
                break;
        }

        // Si llegamos hasta aqui, significa que los datos son correctos y se puede proceder a eliminar el usuario
        const rta = await eliminaUsuario({
            body:req.body,
            idAEliminar: id,
            origen,
            urlMongo
        })

        if (!rta.ok) {
            return res.status(500).json(await armaReturn(500, rta.msj, ''))
        }

        // Elimina la cache de las colecciones afectadas
        eliminaCacheAColeccionesAfectadas({ operaciones: rta.data.datosDeOperacionesRealizadas })

        // Notifica por socket a las colecciones afectadas
        notificaAColeccionesAfectadas({ operaciones: rta.data.datosDeOperacionesRealizadas, urlMongo })


        res.status(200).json(await armaReturn(200, 'Usuario eliminado correctamente', ''))

    } catch (error) {
        console.log("Error en eliminaUsuarioController: ", error);
        res.status(500).json(await armaReturn(500, 'Error interno al eliminar el usuario', ''))
    }
}

module.exports = {
    eliminaUsuarioController
}