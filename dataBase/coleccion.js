//const crypto = require('crypto');
const { getCreadoEl, getExpiraEl } = require("../helpers/funciones");
const mongodb = require('./conexionMongo');
let objectID = require('mongodb').ObjectId;
const { v4: uuidv4 } = require('uuid');
const BACKEND_VERSION = require("../package.json").version;
const _ = require('lodash');
const { pipeline } = require("nodemailer/lib/xoauth2");

const putColeccionEstado = async (urlMongo, coleccion, _id, estado, usaSesionMongoo) => {
    let db = null
    let dbMongoClient = null
    let sessionMongo = {}
    if (usaSesionMongoo) {
        dbMongoClient = await new mongodb.MongoConexion().initDb(urlMongo, true);
        sessionMongo = { session: await dbMongoClient.startSession() }
        db = dbMongoClient.db();
        await sessionMongo.session.startTransaction({
            readConcern: { lavel: 'local' },
            writeConcern: { w: 'majority' },
            readPreference: 'primary'
        });
    } else {
        db = await new mongodb.MongoConexion().initDb(urlMongo);
    }
    try {

        const creadoEl = await getCreadoEl();
        const resultado = await db.collection(`${coleccion}`).updateOne(
            { '_id': new objectID(_id) },
            {
                $set: {
                    'estado': estado,
                    'creadoEl': creadoEl
                }
            }
            , { ...sessionMongo }
        )
        if (resultado.matchedCount > 0) {
            let rta = await db.collection(`${coleccion}`).findOne({ '_id': new objectID(_id) });
            return [{
                _id: rta._id.toString(),
                data: rta.data,
                estado: rta.estado,
                creadoEl: rta.creadoEl,
                dbMongo: db,
                sessionMongo: sessionMongo
            }]
        }
        if (usaSesionMongoo) {
            await sessionMongo.session.abortTransaction();
            await sessionMongo.session.endSession();
        }
        return null
    } catch (error) {
        if (usaSesionMongoo) {
            await sessionMongo.session.abortTransaction();
            await sessionMongo.session.endSession();
        }
        return null;
    }
}


const getPorGrupos = async (urlMongo, coleccion, operaciones) => {
    try {

        const creaConcatenacion = (concatenaciones) => {
            const concatenacionesArray = []
            if (!Array.isArray(concatenaciones)) concatenaciones = [concatenaciones]

            concatenaciones.forEach(element => {
                if (element['localFieldLista']) {
                    element = {
                        from: element['from'],
                        localField: element['localFieldLista'],
                        foreignField: element['foreignField'],
                        as: element['as'],
                    }
                    let mySubString = element.localField.substring(
                        element.localField.indexOf("[") + 1,
                        element.localField.lastIndexOf("]")
                    );
                    let secondString = element.localField.substring(
                        element.localField.indexOf(""),
                        element.localField.lastIndexOf("[")
                    );
                    addFieldsArray.push({
                        $addFields: {
                            [element.localField]: {
                                $arrayElemAt: [`$${secondString}`, parseInt(mySubString)]
                            }
                        }
                    })
                }
                if (element['foreignField'] == '_id') {
                    // Si es un _id lo debe convertir a object id temporalmente en lookup
                    const letUUID = `let_${uuidv4().replace(/-/g, '')}`; // genera un uuid para el let
                    element = {
                        from: element['from'],
                        let: { [`${letUUID}`]: { "$toObjectId": `$${element.localField}` } },
                        pipeline: [{ $match: { $expr: { $eq: [`$$${letUUID}`, "$_id"] } } }],
                        as: element['as'],
                    }
                }
                concatenacionesArray.push({ $lookup: element })
            });
            return concatenacionesArray
        }

        // Arma el pipeline para la consulta
        const pipeline = []

        // Arma el pipeline iterando en recursividad
        const armaPipeline = (operacion, pipeline) => {
            // itera el array de operaciones 
            for (const [key, value] of Object.entries(operacion)) {
                switch (key) {
                    case 'concatenar':
                        console.log("value: ", value);
                        pipeline.push(...creaConcatenacion(value))
                        break;
                    case 'descomponerArray':
                        if (Array.isArray(value)) {
                            value.forEach(element => {
                                pipeline.push({ $unwind: element });
                            });
                        } else {
                            pipeline.push({ $unwind: value });
                        }
                        break;
                    case 'filtros':
                        pipeline.push({ $match: value });
                        break;
                    case 'agrupar':
                        pipeline.push({ $group: value });
                        break;
                    case 'campoExtra':
                        pipeline.push({ $addFields: value })
                        break;
                    case 'project':
                        pipeline.push({ $project: value })
                        break;
                    case 'ordenar':
                        pipeline.push({ $sort: value })
                        break;
                    case 'limit':
                        pipeline.push({ $limit: value })
                        break;
                    case 'skip':
                        pipeline.push({ $skip: value })
                        break;
                    case 'sample':
                        pipeline.push({ $sample: { size: value } })
                        break;
                    case 'consultasAgrupadas':
                        const facet = { $facet: {} }
                        for (const [keyFacet, valueFacet] of Object.entries(value)) {
                            const stages = []
                            // Si valueFacet es un array de objetos, itera sobre cada objeto y arma el pipeline
                            if (Array.isArray(valueFacet)) {
                                valueFacet.forEach(facetOperation => {
                                    armaPipeline(facetOperation, stages);
                                });
                            } else {
                                // Entra en recursividad para armar el pipeline
                                armaPipeline(valueFacet, stages);
                            }
                            //console.log('en el facet: ', keyFacet, valueFacet);
                            //// entra en recursividad para armar el pipeline
                            //armaPipeline(valueFacet, stages)
                            console.log('stages: ', stages);
                            facet.$facet[keyFacet] = stages
                        }
                        pipeline.push(facet)
                        break;
                    default:
                        break;
                }
            }
            console.log('retorna pipeline: ', pipeline);
            return pipeline
        }

        for (const index in operaciones) {
            const operacion = operaciones[index]
            if (typeof operacion == 'object') {
                armaPipeline(operacion, pipeline)
            }
        }

        console.log('pipeline Final: ', JSON.stringify(pipeline));

        let db = await new mongodb.MongoConexion().initDb(urlMongo);
        const resultado = db.collection(`${coleccion}`).aggregate(pipeline);
        const resultadoArray = await resultado.toArray()
        if (resultadoArray.length > 0) {
            return resultadoArray
        }
        return []

    } catch (error) {
        console.log(error);
        return null;
    }
}



const getColeccionKey = async (consulta, coleccion, ordenar, limit, skip, concatenar, sample, project, urlMongo, mongoClient = null) => {

    let db = mongoClient ? mongoClient.db : await new mongodb.MongoConexion().initDb(urlMongo); // crea una db si es  que no viene por parametros
    let sessionMongo = mongoClient ? { session: mongoClient.session } : {} // agrega la session para transacciones


    //let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {


        function preparaConsulta(dataConsulta) {

            // iterar las propiedades del objeto
            for (const key in dataConsulta) {
                // si es un objeto y el mismo tiene una propiedad $date lo convierte a Date
                if (typeof dataConsulta[key] == 'object' && !Array.isArray(dataConsulta[key]) && dataConsulta[key].hasOwnProperty('$date')) {
                    dataConsulta[key] = new Date(dataConsulta[key]['$date'])
                }

                // Si es de tipo _id lo convierte a objectID
                if (key == '_id') {
                    // Analiza si dentro del objeto hay un $in
                    if (typeof dataConsulta[key] == 'object' && dataConsulta[key].hasOwnProperty('$in')) {
                        // Convierte cada item en un objectID
                        dataConsulta[key].$in = dataConsulta[key].$in.map((item) => {
                            return new objectID(`${item}`)
                        })
                    } else {
                        // Convierte el _id en un objectID
                        dataConsulta[key] = new objectID(`${dataConsulta[key]}`)
                    }
                }

                // si es un objeto se llama recursivamente
                if (typeof dataConsulta[key] == 'object' && !Array.isArray(dataConsulta[key]) && key != '$date') {
                    preparaConsulta(dataConsulta[key]);
                }

                if (key == '$and' || key == '$or') {
                    for (let indice = 0; indice < dataConsulta[key].length; indice++) {
                        preparaConsulta(dataConsulta[key][indice]);
                    }
                }
            }
        }

        const consultaObj = JSON.parse(consulta)


        // Prepara la consuta para enviarla a mongo, cambiando los _id por Object id y los $date por Date
        preparaConsulta(consultaObj)


        const OrdenarObj = ordenar ? JSON.parse(ordenar) : ''

        let ConcatArray = []
        let arrayOfModifers = []
        let addFieldsArray = []


        if (ordenar) {
            arrayOfModifers.push({ $sort: OrdenarObj })
        }
        if (skip) {
            arrayOfModifers.push({ $skip: parseInt(skip) })
        }
        if (limit) {
            arrayOfModifers.push({ $limit: parseInt(limit) })
        }
        if (sample) {
            arrayOfModifers.push({ $sample: { size: parseInt(sample) } })
        }
        if (project && typeof project == 'object' && Object.keys(project).length > 0) {
            arrayOfModifers.push({ $project: project })
        }

        if (concatenar) {

            let concatenarObj = JSON.parse(concatenar)
            if (!Array.isArray(concatenarObj)) concatenarObj = [concatenarObj]

            // Itera sobre cada elemento del array concatenar
            for (let element of concatenarObj) {
                const isFieldArray = element['localFieldArray'] ? true : false

                // 
                if (element['localFieldArray']) {
                    // Verifica si el campo localFieldArray es un objeto
                    if (typeof element['localFieldArray'] != 'object') return ["error", "El campo localFieldArray debe ser un objeto"];

                    const { keyArray = null, keyInnerArray = null, positionArray = null } = element['localFieldArray']

                    // Si el key que hace referencia al array no viene, retorna un error
                    if (keyArray == null) return ["error", "El campo localFieldArray debe tener keyArray"]

                    const letUUID = `let_${uuidv4().replace(/-/g, '')}`; // genera un uuid para el let

                    // Si no viene un position en el array, se busca concatenar todos los items del array
                    if (positionArray == null) {

                        const keyNameObjectId = `${keyArray}${keyInnerArray}ObjectId` // Nombre del campo temporal que se va a crear

                        // Si tenemos un foreignField que es un _id lo debe convertir a object id todos los elementos con los cuales se va a comparar el concatenar
                        let namekeyIn = `$$${letUUID}` // Nombre de la variable temporal que se va a crear

                        // Si tiene un keyInnerArray lo concatena
                        if (keyInnerArray) {
                            namekeyIn = `$$${letUUID}.${keyInnerArray}`
                        }

                        // Si el foreignField es un _id lo convierte a object id de lo contrario lo deja como esta
                        const keyInMapField = element['foreignField'] == '_id' ? { "$toObjectId": `${namekeyIn}` } : namekeyIn


                        // Agregamos un campo temporal para realizar la concatenacion
                        addFieldsArray.push({
                            $addFields: {
                                [keyNameObjectId]: {
                                    "$map": {
                                        "input": `$${keyArray}`, // Campo del array a recorrer
                                        "as": `${letUUID}`, // Nombre de la variable temporal
                                        "in": keyInMapField
                                    }
                                }
                            }
                        })

                        // Eliminamos el campo temporal que se creo para la concatenacion
                        arrayOfModifers.push({ $project: { [keyNameObjectId]: 0 } })

                        // Creamos un pipeline para el lookup que indica que se debe buscar en el campo temporal creado
                        const pipeline = [
                            {
                                "$match": {
                                    "$expr": { "$in": [`$${element['foreignField']}`, `$$${letUUID}`] }
                                }
                            }
                        ]

                        // Si tiene un campo project lo agrega al pipeline
                        if (element['project']) {
                            pipeline.push({ "$project": element['project'] })
                        }

                        // Ya con ese campo podemos realizar la concatenacion
                        element = {
                            from: element['from'],
                            let: { [`${letUUID}`]: `$${keyNameObjectId}` },
                            pipeline: pipeline,
                            as: element['as']
                        }

                    } else {
                        // Si viene un position en el array, se busca concatenar un solo item del array

                        // Primero debemos agregar un campo temporal que contenga el item del array que se va a concatenar
                        const keyNamePositionArray = `${keyArray}${positionArray}` // Nombre del campo temporal que se va a crear

                        addFieldsArray.push({
                            $addFields: {
                                [keyNamePositionArray]: {
                                    $arrayElemAt: [`$${keyArray}`, parseInt(positionArray)]
                                }
                            }
                        })
                        // Eliminamos el campo temporal que se creo para la concatenacion
                        arrayOfModifers.push({ $project: { [keyNamePositionArray]: 0 } })


                        const pipeline = []
                        // Si tiene un campo project lo agrega al pipeline
                        if (element['project']) {
                            pipeline.push({ "$project": element['project'] })
                        }

                        // Analizamos si ese campo del array es un objeto y si se quiere concatenar un campo interno
                        let localFieldKey = keyNamePositionArray
                        if (keyInnerArray) {
                            // Se concatena con el campo interno si es que existe
                            localFieldKey = `${keyNamePositionArray}.${keyInnerArray}`
                        }

                        // Crea el lookup con el campo temporal creado
                        element = {
                            from: element['from'],
                            localField: `${localFieldKey}`,
                            foreignField: element['foreignField'],
                            pipeline: pipeline,
                            as: element['as']
                        }

                        // Si el foreignField es un _id lo convierte a object id de lo contrario lo deja como esta
                        if (element['foreignField'] == '_id') {
                            // Si es un _id lo debe convertir a object id temporalmente en lookup
                            const letUUID = `let_${uuidv4().replace(/-/g, '')}`; // genera un uuid para el let
                            const pipeline = [{ $match: { $expr: { $eq: [`$$${letUUID}`, "$_id"] } } }]
                            if (element['project']) {
                                pipeline.push({ "$project": element['project'] })
                            }

                            element = {
                                from: element['from'],
                                let: {
                                    [`${letUUID}`]: {  // Crea una variable temporal con el uuid con condicional para que no de error de conversion si no es un ObjectId
                                        $cond: {
                                            if: { $regexMatch: { input: `$${element.localField}`, regex: /^[a-f\d]{24}$/i } }, // Verifica si es un ObjectId válido
                                            then: { "$toObjectId": `$${element.localField}` },
                                            else: null // Puedes manejar un valor predeterminado aquí si es necesario
                                        }
                                    }
                                },
                                pipeline: pipeline,
                                as: element['as'],
                            }
                        }




                    }
                }

                if (element['foreignField'] == '_id' && !isFieldArray) {



                    // Si es un _id lo debe convertir a object id temporalmente en lookup
                    const letUUID = `let_${uuidv4().replace(/-/g, '')}`; // genera un uuid para el let

                    const pipeline = [{ $match: { $expr: { $eq: [`$$${letUUID}`, "$_id"] } } }]

                    if (element['project']) {
                        pipeline.push({ "$project": element['project'] })
                    }

                    element = {
                        from: element['from'],
                        let: {
                            [`${letUUID}`]: {  // Crea una variable temporal con el uuid con condicional para que no de error de conversion si no es un ObjectId
                                $cond: {
                                    if: { $regexMatch: { input: `$${element.localField}`, regex: /^[a-f\d]{24}$/i } }, // Verifica si es un ObjectId válido
                                    then: { "$toObjectId": `$${element.localField}` },
                                    else: null // Puedes manejar un valor predeterminado aquí si es necesario
                                }
                            }
                        },
                        pipeline: pipeline,
                        as: element['as'],
                    }
                }

                // Si el local es un id pero el foreignField no es un _id, lo convierte string temporalmente
                if (element['localField'] == '_id' && element['foreignField'] != '_id') {
                    // Si es un _id lo debe convertir a object id temporalmente en lookup
                    const letUUID = `let_${uuidv4().replace(/-/g, '')}`; // genera un uuid para el let

                    element = {
                        from: element['from'],
                        let: { [`${letUUID}`]: { $toString: `$${element.localField}` } },
                        pipeline: [
                            {
                                $match: {
                                    $expr: {
                                        $eq: [
                                            `$$${letUUID}`,
                                            { $toString: `$${element['foreignField']}` } // <-- usar foreignField
                                        ]
                                    }
                                }
                            }
                        ],
                        as: element['as'],
                    };


                }

                ConcatArray.push({ $lookup: element })

            }

        }


        const resultado = db.collection(`${coleccion}`).aggregate([

            ...addFieldsArray,
            ...ConcatArray,

            {
                $facet: {
                    data: [{ $match: consultaObj }, ...arrayOfModifers],
                    total: [{ $match: consultaObj }, { $count: "total" }]
                }
            }

        ], { ...sessionMongo });



        const resultadoArray = await resultado.toArray()
        if (resultadoArray && resultadoArray[0].data.length > 0) {
            let resultadoReturn = resultadoArray[0].data.map((item) => {
                //item[`_id`] = item._id;
                //delete item._id;
                return item;
            });
            resultadoReturn.push(resultadoArray[0].total[0])
            return resultadoReturn
        }

        return []
    } catch (error) {
        console.log(error);

        return ["error", error.toString()];
    }
}

const getColeccion = async (coleccion, _id, urlMongo) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection(`${coleccion}`).findOne({ '_id': new objectID(_id) });
        if (resultado) {
            return [{
                _id: resultado._id.toString(),
                data: resultado.data,
                estado: resultado.estado,
                creadoEl: resultado.creadoEl
            }]
        }
        return []
    } catch (error) {
        return null;
    }
}

const postColeccion = async (coleccion, data, creadoEl, estadoInicial, urlMongo = process.env.MONGODB, sesionLog, body, frontendVersion, mongoClient) => {
    let db = mongoClient ? mongoClient.db : await new mongodb.MongoConexion().initDb(urlMongo); // crea una db si es  que no viene por parametros
    let sessionMongo = mongoClient ? { session: mongoClient.session } : {} // agrega la session para transacciones

    //let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        let dataPost = {
            data: data,
            creadoEl: creadoEl,
            estado: estadoInicial,
            idAuth: sesionLog._id,
            coleccionAuth: sesionLog.coleccion
        }
        if (coleccion === 'colecciones') {
            dataPost["editable"] = "S"
        }

        const resultado = await db.collection(`${coleccion}`).insertOne({
            ...dataPost
        }, { ...sessionMongo });

        if (resultado.insertedId) {

            if (coleccion === 'colecciones') {
                if (data.indices.length > 0) {
                    for (let i = 0; i < data.indices.length; i++) {
                        const indice = data.indices[i];
                        if (Array.isArray(indice)) { // pregunta si es un array de arrays
                            let indicesObjeto = {} // crea un objeto para los indices
                            indice.forEach(element => {
                                indicesObjeto[element] = 1;
                            });
                            await db.collection(data.coleccion).createIndex(indicesObjeto)
                        }
                    }
                }
                if (data.indicesUnicos.length > 0) {
                    for (let i = 0; i < data.indicesUnicos.length; i++) {
                        const indice = data.indicesUnicos[i];
                        if (Array.isArray(indice)) { // pregunta si es un array de arrays
                            let indicesObjeto = {} // crea un objeto para los indices
                            indice.forEach(element => {
                                indicesObjeto[element] = 1;
                            });
                            await db.collection(data.coleccion).createIndex(indicesObjeto, { unique: true })
                        }
                    }
                }
            }

            await postColeccionLog(sesionLog, coleccion, resultado.insertedId, {}, dataPost, creadoEl, urlMongo, body, 'post', frontendVersion, 'ok')
            let rta = await db.collection(`${coleccion}`).findOne({ '_id': new objectID(resultado.insertedId.toString()) }, { ...sessionMongo });
            return [{
                _id: rta._id.toString(),
                data: rta.data,
                creadoEl: rta.creadoEl,
                estado: rta.estado
            }]
        }
        return null
    } catch (error) {
        console.log("error: ", error);
        // verifica si el error sale por clave duplicada
        if (error.code) {
            if (error.code == 11000) {
                return [{
                    _id: null,
                    data: error.keyValue,
                    creadoEl: null,
                    estado: null
                }]
            }
        }
        return null;
    }
}

const putColeccion = async (coleccion, _id, tipo, data, creadoEl, urlMongo, session, bodyPut, frontendVersion, mongoClient = null) => {
    let db = mongoClient ? mongoClient.db : await new mongodb.MongoConexion().initDb(urlMongo); // crea una db si es  que no viene por parametros
    let idLog = null;
    let sessionMongo = mongoClient ? { session: mongoClient.session } : {} // agrega la session para transacciones
    let arrayFilters = {}
    let rtaReturn = {
        error: false,
        msj: 'Coleccion actualizada',
        data: [],
    };

    try {

        // identificador del registro a actualizar
        let identificadorRegistro = {
            '_id': new objectID(_id)
        }

        // objeto para el update
        let updateObject = {
            $set: {
                ...data.data,
                'creadoEl': creadoEl
            }
        }


        if (tipo === "set") {
            // Si viene identificador es un set de un solo arrayObject
            if (data.identificador) {
                identificadorRegistro = { ...identificadorRegistro, ...data.identificador }
            }
            // si en data viene un arrayItems es un set de multiples arrayObject
            if (data.arrayItems && data.arrayItems.length > 0) {
                arrayFilters = { arrayFilters: data.arrayItems }
            }
        } else if (tipo === "push") {
            // si es de tipo push se agrega el $push al updateObject
            updateObject = {
                $push: { ...data },
                $set: { 'creadoEl': creadoEl }
            }
        }

        let idLog = await putColeccionLog(session, coleccion, _id, data, creadoEl, urlMongo, bodyPut, frontendVersion)


        if (idLog) {

            const resultado = await db.collection(`${coleccion}`).updateOne(
                { ...identificadorRegistro },
                { ...updateObject },
                { ...arrayFilters, ...sessionMongo },
            )


            if (resultado.matchedCount > 0) {
                let rtaAct = await db.collection(`${coleccion}Log`).updateOne({ '_id': new objectID(idLog) }, { $set: { "data.actualizacion": "actualizado" } }, { ...sessionMongo })

                let rta = await db.collection(`${coleccion}`).findOne({ '_id': new objectID(_id) }, { ...sessionMongo });


                if (coleccion === 'colecciones') {
                    if (rta.data.indices && rta.data.indices.length > 0) {
                        for (let i = 0; i < rta.data.indices.length; i++) {
                            const indice = rta.data.indices[i];
                            if (Array.isArray(indice)) { // pregunta si es un array de arrays
                                let indicesObjeto = {} // crea un objeto para los indices
                                indice.forEach(element => {
                                    indicesObjeto[element] = 1;
                                });
                                try {
                                    await db.collection(rta.data.coleccion).createIndex(indicesObjeto)
                                } catch (error) {
                                    rtaReturn.msj = `Coleccion actualizada, pero no se pudo crear los indices`;
                                }
                            }
                        }
                    }
                    if (rta.data.indicesUnicos && rta.data.indicesUnicos.length > 0) {

                        for (let i = 0; i < rta.data.indicesUnicos.length; i++) {
                            const indice = rta.data.indicesUnicos[i];
                            if (Array.isArray(indice)) { // pregunta si es un array de arrays
                                let indicesObjeto = {} // crea un objeto para los indices
                                indice.forEach(element => {
                                    indicesObjeto[element] = 1;
                                });
                                try {
                                    await db.collection(rta.data.coleccion).createIndex(indicesObjeto, { unique: true })
                                } catch (error) {
                                    rtaReturn.msj = `Coleccion actualizada, pero no se pudo crear los indices unicos`;
                                }
                            }
                        }
                    }
                }
                rtaReturn.data = [{
                    _id: rta._id.toString(),
                    data: rta.data,
                    creadoEl: rta.creadoEl,
                    estado: rta.estado
                }]
                return rtaReturn
            } else {
                await db.collection(`${coleccion}Log`).updateOne({ '_id': new objectID(idLog) }, { $set: { "data.actualizacion": ` No se encontro un registro con el identificador: ${JSON.stringify(identificadorRegistro)}` } })
            }
        }
        rtaReturn.error = true;
        rtaReturn.msj = 'Coleccion no guardada, ocurrio un error al actualizar.';
        return rtaReturn;
        //return null
    } catch (error) {
        console.log("error: ", error);
        // verifica si el error sale por clave duplicada
        if (error.code) {
            // si existe idLog guarda el log del error 
            if (idLog) {
                let updateLog = await db.collection(`${coleccionDestino}Log`).updateOne(
                    { '_id': new objectID(idLog) }, { $set: { "data.actualizacion": error.code + ", " + error.keyValue } }
                )
            }
            if (error.code == 11000) {
                rtaReturn.error = true;
                rtaReturn.msj = `Error interno en el servidor, clave duplicada ${error.keyValue}`;
                return rtaReturn
            }
        }
        rtaReturn.error = true;
        rtaReturn.msj = 'Coleccion no guardada, ocurrio un error al actualizar.';
        return rtaReturn;
    }
}

const putColeccionAtomico = async (coleccion, _id, urlMongo, sesionLog, creadoEl, frontendVersion, bodyOriginal, bodyDataPut) => {
    // crea la session de mongo para hacer una transaccion
    let mongoClient = {}
    mongoClient.client = await new mongodb.MongoConexion().initDb(urlMongo, true);
    mongoClient.db = mongoClient.client.db()
    mongoClient.session = mongoClient.client.startSession()
    mongoClient.session.startTransaction({
        readConcern: { lavel: 'local' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary'
    });
    let rta = {
        error: false,
        status: 200,
        inStatus: 200,
        msj: 'Coleccion actualizada',
        valor: [],
    };
    try {

        // Primero prepara la data para el set y el push 
        let arrayItems = []
        const dataSet = {}
        const dataPush = {}

        // itera el array de sets y los carga en un objeto para enviar a la funcion putColeccion
        let counter = 1 // contador para los elementos del bodyDataPut.set
        for (const itemMongo of bodyDataPut.set) {
            let innerCounter = 1
            for (const [key, value] of Object.entries(itemMongo.data)) {
                // Si el key tiene .$. quiere decir que se busca actualizar un elemento interno de un arrayObject
                if (key.includes('.$.') && itemMongo.identificador) {
                    // carga el identificador del arrayObject el identificador se arma con 2 contadores para que sea unico
                    // Referencia de arrayFilter: https://www.mongodb.com/docs/manual/reference/operator/update/positional-filtered/
                    arrayItems.push({ [`element${counter}x${innerCounter}.id`]: Object.values(itemMongo.identificador)[0] })
                    // en el dataSet añade el identificador del arrayObject y el valor a actualizar
                    dataSet[`${key.replace('.$.', `.$[element${counter}x${innerCounter}].`)}`] = value
                    innerCounter++
                } else {
                    // si no incluye .$. es un set normal
                    dataSet[key] = value
                }
            }
            counter++
        }

        // itera el array de push y los carga en un objeto para enviar a la funcion putColeccion
        for (const itemMongo of bodyDataPut.push) {
            // itera sobre todos los elementos que quiere actualizar
            for (const [key, value] of Object.entries(itemMongo)) {
                if (Object.keys(value).length > 0) {
                    // si ya existe el key en el objeto de push, añade el value del push al array
                    if (!dataPush[key]) {
                        dataPush[key] = { $each: [] }
                    }
                    dataPush[key].$each.push(value)
                }
            }
        }

        // Actualiza los sets
        if (Object.keys(dataSet).length > 0) {
            const rtaPutColeccion = await putColeccion(coleccion, _id, "set", { data: dataSet, arrayItems }, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
            if (!rtaPutColeccion || rtaPutColeccion.error) {
                // aborta transaccion y retorna el error
                await mongoClient.session.abortTransaction();
                rta.error = true;
                rta.status = 400;
                rta.inStatus = 400;
                rta.msj = rtaPutColeccion?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar.';
                rta.valor = { data: dataSet, arrayItems }
                return rta
            }
            if (rtaPutColeccion.msj != 'Coleccion actualizada') {
                rta.msj = rtaPutColeccion.msj
            }
            rta.valor = rtaPutColeccion
        }

        // Actualiza los push
        if (Object.keys(dataPush).length > 0) {
            let rtaPutColeccion = await putColeccion(coleccion, _id, "push", dataPush, creadoEl, urlMongo, sesionLog, bodyOriginal, frontendVersion, mongoClient);
            if (!rtaPutColeccion || rtaPutColeccion.error) {
                // aborta transaccion y retorna el error
                await mongoClient.session.abortTransaction();
                rta.error = true;
                rta.status = 400;
                rta.inStatus = 400;
                rta.msj = rtaPutColeccion?.msj ?? 'Coleccion no guardada, ocurrio un error al actualizar.';
                rta.valor = dataPush
                return rta
            }
            if (rtaPutColeccion.msj != 'Coleccion actualizada') {
                rta.msj = rtaPutColeccion.msj
            }
            rta.valor = rtaPutColeccion
        }

        // hace el commmit y retorna el resultado
        await mongoClient.session.commitTransaction();
        return rta

    } catch (error) {
        console.log("error: ", error);
        await mongoClient.session.abortTransaction();
        rta.error = true;
        rta.status = 500;
        rta.inStatus = 500;
        rta.msj = 'Coleccion no guardada, ocurrio un error al actualizar.';
        rta.valor = null
        return rta
    } finally {
        await mongoClient.session.endSession();
    }
}

const postColeccionLog = async (sesion, coleccion, _id, oldData, newData, creadoEl, urlMongo, body, metodo, frontendVersion, msj = "no realizada") => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection(`${coleccion}Log`).insertOne({
            data: {
                _id: _id,
                oldData: oldData,
                newData: newData,
                sesion: sesion,
                actualizacion: msj,
                backendVersion: BACKEND_VERSION,
                frontendVersion: frontendVersion,
                body: { ...body, metodo: metodo }
            },
            creadoEl: creadoEl
        })
        return resultado
    } catch (error) {
        return null
    }
}

const putColeccionLog = async (sesion, coleccion, _id, newData, creadoEl, urlMongo, bodyPut, frontendVersion = null) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {

        let oldData = {};
        let rta = await db.collection(`${coleccion}`).findOne({ '_id': new objectID(_id) });

        let dataObjectUpdate
        let keyObjectUpdate
        let newDataObject = {};

        if (newData.identificador) {
            let id = Object.values(newData.identificador)[0]; //obtiene el id que va a actualizar o el id del push
            keyObjectUpdate = Object.keys(newData.identificador)[0].replace('.id', ''); // obtiene el nombre del objeto que se va a actualizar
            oldData[keyObjectUpdate] = { id: id }; // se carga en oldata el valor que tiene el objeto antes de actualizarse, en el caso del push es solo el id
            newDataObject[keyObjectUpdate] = { id: id }
            let arrayObject = _.get(rta, keyObjectUpdate)
            dataObjectUpdate = await arrayObject.find(objeto => objeto.id === id);
        }

        // si newData es un array es un push, la misma tiene una propiedad llamada set donde van los datos fuera del push
        let datos = newData.data
        let isPush = false
        if (!newData.data) {
            isPush = true
            keyObjectUpdate = Object.keys(newData)[0]; // obtiene el nombre del objeto que se va a actualizar
            datos = newData[keyObjectUpdate]
            newDataObject[keyObjectUpdate] = {}
            oldData[keyObjectUpdate] = { id: datos.id }
        }

        for (const key in datos) {
            if (Object.hasOwnProperty.call(datos, key) && key != 'creadoEl') {
                if (key.includes('.$.')) {
                    let keyArray = key.split('.$.')[1]; //obtiene el key del objeto a actualizar
                    // se carga en oldata el valor que tiene el objeto antes de actualizarse
                    if (dataObjectUpdate) {
                        oldData[keyObjectUpdate][keyArray] = dataObjectUpdate[keyArray]  // busca el valor en el objeto anterior
                    }
                    newDataObject[keyObjectUpdate][keyArray] = datos[key]
                } else {
                    // se carga en oldata el valor que tiene el objeto antes de actualizarse
                    if (isPush) { // pregunta si es un push
                        newDataObject[keyObjectUpdate][key] = datos[key]
                    } else {
                        oldData[key] = _.get(rta, key)
                        newDataObject[key] = datos[key]
                    }

                }
            }
        }

        // busca si existen x numero de logs con ese id, si existen mas elimina el ultimo
        const cantidadDocs = await db.collection(`${coleccion}Log`).countDocuments({ 'data._id': _id });
        if (cantidadDocs >= parseInt(process.env.MAXIMODELOGS)) {
            // busca el creadoEl mas viejo y lo elimina
            const resultado = await db.collection(`${coleccion}Log`).find({ 'data._id': _id }).sort({ 'creadoEl': 1 }).limit(1);
            const resultadoArray = await resultado.toArray()
            if (resultadoArray.length > 0) {
                const resultadoDelete = await db.collection(`${coleccion}Log`).deleteOne({ '_id': new objectID(resultadoArray[0]._id.toString()) });
            }

        }

        const resultado = await postColeccionLog(sesion, coleccion, _id, oldData, newDataObject, creadoEl, urlMongo, bodyPut, 'put', frontendVersion)

        if (resultado.insertedId) {
            return resultado.insertedId.toString();
        }
        return null
    } catch (error) {
        return null
    }
}

const getColeccionValidaData = async (urlMongo, coleccion, _id) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        //const { limit = 5, desde = 0 } = req.query
        //const resultado = await db.collection('scope').find().limit(parseInt(limit)).skip(parseInt(desde))
        const resultado = await db.collection(`${coleccion}ValidaData`).find({ [`data._id`]: _id });
        const resultadoArray = await resultado.toArray()
        let resultadoReturn = resultadoArray.map((item) => {
            item[`idValidacion`] = item._id;
            delete item._id;
            return item;
        });
        if (resultadoReturn.length > 0) {
            return resultadoReturn
        }
        return []
    } catch (error) {
        return null;
    }
}

const getColeccionValidaDataIdValidacion = async (coleccion, _id, idValidacion, urlMongo = process.env.MONGODB) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection(`${coleccion}ValidaData`).findOne(
            {
                '_id': new objectID(idValidacion),
                'data._id': _id
            }
        );
        if (resultado._id) {
            return [{
                _id: resultado.data._id,
                idValidacion: resultado._id.toString(),
                versionColeccion: resultado.data.versionColeccion,
                data: resultado.data.dataPut,
                estado: resultado.estado,
                creadoEl: resultado.creadoEl,
                resultado: resultado.data.resultado,
                body: resultado.data.body
            }]
        }
        return []
    } catch (error) {
        return null;
    }
}

const getColeccionValidaDataPendientes = async (urlMongo, coleccion) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        //const { limit = 5, desde = 0 } = req.query
        //const resultado = await db.collection('scope').find().limit(parseInt(limit)).skip(parseInt(desde))
        const resultado = await db.collection(`${coleccion}ValidaData`).find({ estado: 'W' });
        const resultadoArray = await resultado.toArray()
        let resultadoReturn = resultadoArray.map((item) => {
            item[`idValidacion`] = item._id;
            delete item._id;
            return item;
        });

        if (resultadoArray.length > 0) {
            return resultadoArray
        }
        return []
    } catch (error) {
        return null;
    }
}

const postColeccionValidaData = async (coleccion, _id, versionColeccion, data, estado, creadoEl, urlMongo, sesionLog, frontendVersion, body) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        //data.creadoEl = creadoEl;
        const resultado = await db.collection(`${coleccion}ValidaData`).insertOne({
            //idColeccion: idColeccion, 
            //versionColeccion: versionColeccion, 
            data: {
                _id: _id,
                dataPut: { ...data },
                versionColeccion: versionColeccion,
                resultado: '',
                backendVersion: BACKEND_VERSION,
                frontendVersion: frontendVersion,
                body: body
            },
            estado: estado,
            creadoEl: creadoEl,
            idAuth: sesionLog._id,
            coleccionAuth: sesionLog.coleccion,
            //resultado:''
        })
        if (resultado.insertedId) {
            return resultado.insertedId.toString()
        }
        return null
    } catch (error) {
        return null;
    }
}

const putColeccionValidaData = async (coleccion, _id, idValidacion, estado, res, urlMongo = process.env.MONGODB) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection(`${coleccion}ValidaData`).updateOne(
            // Busca el documento
            { '_id': new objectID(idValidacion), 'data._id': _id },
            {
                $set: {
                    'estado': estado,
                    'data.resultado': res
                }
            }
        )
        if (resultado.modifiedCount > 0) {
            return idValidacion
        }
        return null
    } catch (error) {
        return null;
    }
}

const actualizaColeccionDataPorLink = async (urlMongo, coleccion, _id, keyData, keyDataValor) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const creadoEl = await getCreadoEl();
        // primero determina que el valor no se modifico luego de generar la solicitud de validacion
        let resultado = await db.collection(`${coleccion}`).findOne(
            { '_id': new objectID(_id) }
        );
        if (resultado._id) {

            if (resultado.data[`${keyData}`] === keyDataValor) {
                let resultadoUpdate = await db.collection(`${coleccion}`).updateOne(
                    // Busca el documento
                    { '_id': new objectID(_id) },
                    {
                        $set: {
                            [`data.${keyData}_V`]: 'S',
                            [`creadoEl`]: creadoEl
                        }
                    }
                )
                if (resultadoUpdate.modifiedCount > 0 || resultadoUpdate.matchedCount > 0) {
                    return resultado
                }
            }
        }
        return null
    } catch (error) {
        console.log("error: ", error);

        return null;
    }
}

const getColeccionGetSesionesActivas = async (urlMongo, coleccion, _id) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('sesiones').find({ 'coleccion': coleccion, 'idColeccion': _id });
        const resultadoArray = await resultado.toArray()
        let resultadoReturn = resultadoArray.map((item) => {
            item[`idSesion`] = item._id;
            delete item._id;
            return item;
        });
        if (resultadoReturn.length > 0) {
            return resultadoReturn
        }
        return []
    } catch (error) {
        return null;
    }
}

const deleteColeccionSesionActiva = async (urlMongo, idSesion) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('sesiones').deleteOne({ '_id': new objectID(idSesion) });
        if (resultado.deletedCount > 0) {
            return 'ok'
        }
        return null
    } catch (error) {
        return null;
    }
}

const getColeccionData = async (urlMongo, coleccion, _id) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection(`${coleccion}`).findOne({ '_id': new objectID(_id) });
        if (resultado._id) {
            return resultado.data;
        }
        return null
    } catch (error) {
        return null;
    }
}

const getColeccionSesionAppCliente = async (urlMongo, coleccion, _id, idAppCliente) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo);
    try {
        const resultado = await db.collection('sesiones').find({ 'coleccion': coleccion, 'idColeccion': _id, "idAppCliente": idAppCliente }).sort({ 'expira': -1 }).limit(1);

        const resultadoArray = await resultado.toArray()
        if (resultadoArray.length > 0) {
            return [{ idSesion: resultadoArray[0]._id.toString() }];
        } else {
            //recupera nombre de la app cliente
            let nombreAppCliente = null;
            let logoAppCliente = null;
            const resultadoAppCliente = await db.collection('appCliente').findOne({ '_id': new objectID(idAppCliente) });
            if (resultadoAppCliente) {
                nombreAppCliente = resultadoAppCliente.data.nombre;
                logoAppCliente = resultadoAppCliente.data.logo;
            } else {
                return null
            }
            //recupera scope de la app cliente para el ciudadano
            let scopeAppCliente = [];
            const resultadoScopeAppCliente = await db.collection('scopeAppCliente').findOne({ 'idCiudadano': _id, "clientId": idAppCliente });
            if (resultadoScopeAppCliente) {
                scopeAppCliente = resultadoScopeAppCliente.scope;
            }
            const inicio = await getCreadoEl();
            const expira = await getExpiraEl(12, 0, 0);
            const resultadoPost = await db.collection('sesiones').insertOne(
                {
                    coleccion: coleccion,
                    idColeccion: _id,
                    agente: "cdmisiones.net.ar",
                    ipSesion: null,
                    inicio: inicio,
                    expira: expira,
                    idAppCliente: idAppCliente,
                    nombreAppCliente: nombreAppCliente,
                    logoAppCliente: logoAppCliente,
                    scopeAutorizados: scopeAppCliente,
                    usos: 0,
                    otp: "N",
                    facetec: "N"
                }
            )
            if (resultadoPost.insertedId) {
                return { idSesion: resultadoPost.insertedId.toString() };
            }

        }
        return null
    } catch (error) {
        return null;
    }
}

/**
 * Funcion que busca y actualiza un documento en una coleccion de mongo
 * @param {string} urlMongo - url de la base de datos
 * @param {string} coleccion - nombre de la coleccion
 * @param {object} consulta - consulta para buscar el documento
 * @param {object} dataToSet - datos a actualizar
 * @param {object} sort - sort para la consulta
 * @returns {Promise<array> | null} - retorna un array con el documento actualizado
 */
const findAndUpdate = async ({ urlMongo, coleccion, consulta, dataToSet, sort }) => {
    let db = await new mongodb.MongoConexion().initDb(urlMongo); // inicia la conexion a la base de datos
    try {
        const creadoEl = await getCreadoEl(); // obtiene un creadoEl
        // crea un objeto con los campos extra que se le pueden pasar a la funcion
        const extraFields = {
            returnDocument: 'after' // retorna el documento actualizado
        }
        if (sort) extraFields.sort = sort // si se le pasa un sort lo agrega al objeto
        // busca y actualiza el documento
        const resultado = await db.collection(`${coleccion}`).findOneAndUpdate(
            consulta,
            { $set: { ...dataToSet, creadoEl } },
            {
                ...extraFields
            }
        )
        // Retorna el documento actualizado
        if (resultado.value) return [resultado.value]
        return []
    } catch (error) {
        return null;
    }
}


module.exports = {
    getColeccionKey,
    getColeccion,
    postColeccion,
    putColeccion,
    putColeccionEstado,
    getColeccionValidaData,
    getColeccionValidaDataIdValidacion,
    postColeccionValidaData,
    putColeccionValidaData,
    getColeccionValidaDataPendientes,
    actualizaColeccionDataPorLink,
    getColeccionGetSesionesActivas,
    deleteColeccionSesionActiva,
    getColeccionData,
    getColeccionSesionAppCliente,
    putColeccionAtomico,
    getPorGrupos,
    findAndUpdate
}