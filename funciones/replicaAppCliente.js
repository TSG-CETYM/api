const { getCreadoEl } = require("../helpers/funciones");
const { 
    postColeccion,
    putColeccion,
    putColeccionEstado
 } = require("../dataBase/coleccion");
 const { appClienteGet, appClienteServicio } = require("../dataBase/appClientes");



const buscaColeccionId = async (coleccion, id) =>{
    try {
        let rta = null;
        switch (coleccion) {
            case 'appCliente':
                rta = await appClienteGet(id, "mongodb://administrador:cdmisiones.net.ar@mongo-01:27017,mongo-02:27017/appClientes?replicaSet=rs0&authSource=admin")
                if (!rta[0] || !rta[0]._id) {
                    return null
                }
                return rta[0]        
                break;
            case 'appClienteServicio':
                rta = await appClienteServicio(id, "mongodb://administrador:cdmisiones.net.ar@mongo-01:27017,mongo-02:27017/appClientes?replicaSet=rs0&authSource=admin")
                if (!rta[0] || !rta[0]._id) {
                    return null
                }
                return rta[0]        
                break;    
        
            default:
                break;
        }
        return rta;
    } catch (error) {
        return null
    }
}

async function metodoPost(parametros, body){
    try {
        let { coleccion, data, estadoInicial, bodyOriginal, frontendVersion} = body;
        const creadoEl = await getCreadoEl();
        
        let id = parametros[1]
        let dataNew = {...data, [`id${coleccion.charAt(0).toUpperCase()}${coleccion.slice(1)}`]:id}
        const rtaPostColeccion = await postColeccion(coleccion, dataNew, creadoEl, estadoInicial, "mongodb://administrador:cdmisiones.net.ar@mongo-01:27017,mongo-02:27017/appClientes?replicaSet=rs0&authSource=admin",body.sesionLog,bodyOriginal,frontendVersion);

        return {"error":false,"valor":""}

    } catch (error) {
        return {"error":true,"valor":""}
    }
}

async function metodoPut(parametros, body){
    try {
        let { coleccion, bodyDataPut, bodyOriginal, frontendVersion} = body;
        const creadoEl = await getCreadoEl();
        let id = parametros[1]
        let rta = await buscaColeccionId(coleccion, id)
        // primero se hace un find del registro para obtener el id    
        if (!rta) {
            return {"error":true,"valor":""}
        }
        id = rta._id.toString()

        
        for (const itemMongo of bodyDataPut.set) {
            const rtaPutColeccion = await putColeccion(coleccion,id,"set", itemMongo,creadoEl, "mongodb://administrador:cdmisiones.net.ar@mongo-01:27017,mongo-02:27017/appClientes?replicaSet=rs0&authSource=admin", body.sesionLog,bodyOriginal, frontendVersion);
            // existe error de indice duplicado
            if(!rtaPutColeccion || rtaPutColeccion.error ){
                //return {"error":true,"valor":""} 
            }   
        }

        for (const itemMongo of bodyDataPut.push) {
            const rtaPutColeccion = await putColeccion(coleccion,id,"push", itemMongo,creadoEl, "mongodb://administrador:cdmisiones.net.ar@mongo-01:27017,mongo-02:27017/appClientes?replicaSet=rs0&authSource=admin", body.sesionLog,bodyOriginal, frontendVersion);
            // existe error de indice duplicado
            if(!rtaPutColeccion || rtaPutColeccion.error ){
                //return {"error":true,"valor":""}
            }   
        }

        return {"error":false,"valor":""}

    } catch (error) {
        return {"error":true,"valor":""}
    }
}

async function metodoPutEstado(parametros, body){
    try {
        let { coleccion, estado} = body;
        let id = parametros[1]
        let rta = await buscaColeccionId(coleccion, id)
        if (!rta) {
            return {"error":true,"valor":""}
        }
        id = rta._id.toString()
        
        const rtaputColeccionEstado = await putColeccionEstado("mongodb://administrador:cdmisiones.net.ar@mongo-01:27017,mongo-02:27017/appClientes?replicaSet=rs0&authSource=admin",coleccion,id,estado);
        if(!rtaputColeccionEstado){
            return {"error":true,"valor":""}
        }

        return {"error":false,"valor":""}

    } catch (error) {
        return {"error":true,"valor":""}
    }
}




exports.function = async  (parametros,body) =>{
    try {        
        switch (parametros[0]) {
            case 'coleccionPost':
            return await metodoPost(parametros, body)
            case 'coleccionPut':
                return await metodoPut(parametros, body)
            case 'coleccionPutEstado':
                return await metodoPutEstado(parametros, body)
            default:
                break;
        }
        return {"error":true,"valor":""}
    } catch (error) {
        return {"error":true,"valor":""}
    }   
}