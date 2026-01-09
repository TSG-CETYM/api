const mongodb = require('./conexionMongo');
let objectID = require('mongodb').ObjectId;
const fs = require('fs');
const path = require('path');

const { convertirIdMongoABase64, convertirBase64AIdMongo,getCreadoEl,getExpiraEl } = require("../helpers/funciones");



const validacionStart_DB = async (urlMongo = process.env.MONGODB, sesionLog, coleccionLog, mongoClient = null) => {
    let db = mongoClient ? mongoClient.db : await new mongodb.MongoConexion().initDb(urlMongo); // crea una db si es  que no viene por parametros
    let sessionMongo = mongoClient ? { session: mongoClient.session } : {} // agrega la session para transacciones
    const creadoEl = await getCreadoEl();
    const expiraEl = await getExpiraEl(0,0,15);
    //let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {

        let dataPost = {
            data: {},
            creadoEl: creadoEl,
            expiraEl: expiraEl,
            estado: 'A',
            idAuth: sesionLog,
            coleccionAuth: coleccionLog
        }
        const resultado = await db.collection(`registroValidacion`).insertOne({
            ...dataPost
        }, { ...sessionMongo });

        if (resultado.insertedId) { 
            return { idValidacion: resultado.insertedId.toString()}
        }
        return null
    } catch (error) {
        return null
    }
}

const validacionAddData_DB = async (idRegistroValidacion ,urlMongo = process.env.MONGODB, data,mongoClient = null) => {
    let db = mongoClient ? mongoClient.db : await new mongodb.MongoConexion().initDb(urlMongo); // crea una db si es  que no viene por parametros
    let sessionMongo = mongoClient ? { session: mongoClient.session } : {} // agrega la session para transacciones
    try {
        const resultado = await db.collection('registroValidacion').updateOne(
            { '_id': new objectID(idRegistroValidacion.toString())}, // Filtro
            { 
                $set: Object.keys(data).reduce((acc, key) => {
                    acc[`data.${key}`] = data[key];
                    return acc;
                }, {})
            }
        );
        if (resultado.matchedCount > 0) {
            return { estado: 'ok' };
        }
        return null;
    } catch (error) {
        return null;
    }
}

const validacionEnd_DB = async (idRegistroValidacion ,urlMongo = process.env.MONGODB, data,mongoClient = null) => {
    try {
        let db = mongoClient ? mongoClient.db : await new mongodb.MongoConexion().initDb(urlMongo); // crea una db si es  que no viene por parametros
        let sessionMongo = mongoClient ? { session: mongoClient.session } : {} // agrega la session para transacciones
        const creadoElAct = await getCreadoEl();
        // Construir la actualización para mantener valores existentes en `data`
    
        const updateData = Object.keys(data).reduce((acc, key) => {
            acc[`data.${key}`] = data[key]; // Mantiene los datos existentes
            return acc;
        }, {});
   
        const resultado = await db.collection('registroValidacion').updateOne(
            //{ '_id': new objectID(idRegistroValidacion.toString()),'estado': 'A','expiraEl':{ $lte: creadoElAct }}, // Filtro,
            { '_id': new objectID(idRegistroValidacion.toString()),'estado': 'A'}, // Filtro,
            { $set: { 'estado': 'F','creadoEl':creadoElAct,...updateData} }
        )

        if (resultado.matchedCount > 0) {
            return { estado: 'ok' };
        }
        return null;

    } catch (error) {
        console.log(error)
        return null;
        
    }
 
}


module.exports = {    
    validacionStart_DB, 
    validacionAddData_DB,  
    validacionEnd_DB
}