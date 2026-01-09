
const mongodb = require('../dataBase/conexionMongo');
const { getCreadoEl, getExpiraEl } = require("../helpers/funciones");



let checkProcesos = {
    limpiaSolicitudes: false,
    limpiaSesions: false,
    limpiaCodigoAutorizacion: false,
}


const limpiaSolicitudes = async () =>{
    let db
    if (checkProcesos.limpiaSolicitudes == false) {
        checkProcesos.limpiaSolicitudes = true
        try {
            db= new mongodb.MongoConexion()
            let fechaActual = await getCreadoEl();
            let instanciasMongo = db.instanciasDeConexion
            for (const key in instanciasMongo) {
                if (Object.hasOwnProperty.call(instanciasMongo, key)) {
                    const instancia = instanciasMongo[key];
                    if (instancia.db && !instancia.error) {
                        await instancia.db.collection('codigoAutorizacion').deleteMany({ expires: {$lt: fechaActual}})
                        await instancia.db.collection('codigoAutorizacionPassword').deleteMany({ expires: {$lt: fechaActual}})
                    }
                }
            }
            //db=await mongodb.checkDb(db);
            //const resultado = await db.collection('solicitud').deleteMany({"data.expira": {$lt: fechaActual}})
            checkProcesos.limpiaSolicitudes = false
            return 
        } catch (error) {
            checkProcesos.limpiaSolicitudes = false
            return ;
        }
    }
    return
}

const limpiaSesions = async () =>{
    let db
    if (checkProcesos.limpiaSesions == false) {
        checkProcesos.limpiaSesions = true
        try {
            db= new mongodb.MongoConexion()
            let fechaActual = await getCreadoEl();
            let fechaUltimoUso = await getExpiraEl(0,-360,0);
            let instanciasMongo = db.instanciasDeConexion
            for (const key in instanciasMongo) {
                if (Object.hasOwnProperty.call(instanciasMongo, key)) {
                    const instancia = instanciasMongo[key];
                    if (instancia.db && !instancia.error) {
                        const rta = await instancia.db.collection('sesiones').deleteMany({$or:[{expira: {$lt: fechaActual}},{ultimoUso: {$lte: fechaUltimoUso}}]})
                    }
                }
            }
            //db=await mongodb.checkDb(db);
            //const resultado = await db.collection('sesiones').deleteMany({$or:[{expira: {$lt: fechaActual}},{ultimoUso: {$lte: fechaUltimoUso}}]})
            checkProcesos.limpiaSesions = false
            return 
        } catch (error) {
            checkProcesos.limpiaSesions = false
            return ;
        }
    }
    return
}

const limpiaCodigoAutorizacion = async () =>{
    let db
    if (checkProcesos.limpiaCodigoAutorizacion == false) {
        checkProcesos.limpiaCodigoAutorizacion = true
        try {
            db= new mongodb.MongoConexion()
            let fechaActual = await getCreadoEl();
            let instanciasMongo = db.instanciasDeConexion
            
            for (const key in instanciasMongo) {
                if (Object.hasOwnProperty.call(instanciasMongo, key)) {
                    const instancia = instanciasMongo[key];
                    if (instancia.db && !instancia.error) {
                        await instancia.db.collection('codigoAutorizacion').deleteMany({ expires: {$lt: fechaActual}})
                        await instancia.db.collection('codigoAutorizacionPassword').deleteMany({ expires: {$lt: fechaActual}})
                    }
                }
            }
            //db=await mongodb.checkDb(db);
            //let resultado = await db.collection('codigoAutorizacion').deleteMany({ expires: {$lt: fechaActual}})
            //resultado = await db.collection('codigoAutorizacionPassword').deleteMany({ expires: {$lt: fechaActual}})
            checkProcesos.limpiaCodigoAutorizacion = false
            return 
        } catch (error) {
            checkProcesos.limpiaCodigoAutorizacion = false
            return ;
        }    
    }
    return
}






module.exports = {
    limpiaSesions,
    limpiaCodigoAutorizacion,
    limpiaSolicitudes,
}