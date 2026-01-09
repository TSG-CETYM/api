const { armaReturn, buscaFunciones } = require("../helpers/funciones");
const { getColeccionBase } = require("../dataBase/coleccionBase.js");

async function generaPathObject(data) {
    try {
        // funcion encargada de generar los paths de los objetos
        let error = false;
        let dataPaths = {};
        let arrayPathsData = [];

        async function generatePaths(obj, parentKey = "", isArrayObject = false) {
            let paths = {};
            for (let key in obj) {
                if (obj.hasOwnProperty(key)) {
                    let fullPath = parentKey ? `${parentKey}.${key}` : `data.${key}`;

                    if (Array.isArray(obj) && typeof obj[key] == 'object' && !(obj[key] instanceof Date)) {
                        const parentOriginal = parentKey;
                        parentKey = parentKey + ".$";
                        fullPath = parentKey;
                        arrayPathsData[fullPath] = [...arrayPathsData[fullPath] ?? []]
                        if (obj[key].idNew) {
                            arrayPathsData[fullPath].push({ ...obj[key] })
                        } else {
                            arrayPathsData[fullPath].push({ ...await generatePaths(obj[key], fullPath, true) })
                        }

                        parentKey = parentOriginal;
                        continue;
                    }

                    if ((typeof obj[key] === 'object' && !(obj[key] instanceof Date)) && (!Array.isArray(obj[key]) || ((typeof obj[key][0] == 'object' && !(obj[key][0] instanceof Date)) && !Array.isArray(obj[key][0])))) {
                        paths = { ...paths, ...await generatePaths(obj[key], fullPath, isArrayObject) };
                    } else {
                        if ((Array.isArray(obj[key]) && (Array.isArray(obj[key][0]) || (typeof obj[key][0] != 'object' && !(obj[key] instanceof Date)))) || (!Array.isArray(obj[key]) || (typeof obj[key][0] == 'object' && !(obj[key][0] instanceof Date)))) {
                            if (isArrayObject) {
                                paths[fullPath] = obj[key];
                            } else {
                                dataPaths[fullPath] = obj[key];
                            }
                        }
                    }
                }
            }
            if (error) return null;
            return paths;
        }

        let result = await generatePaths(data);

        return {
            error: result ? false : true,
            data: dataPaths,
            arrayPathsData: arrayPathsData,
            msj: result ? '' : 'Error al no contar con soporte para arrays sin id'
        };
    } catch (error) {
        return { error: true, data: {}, arrayPathsData: {}, msj: 'Error en el servidor generando paths' };
    }
}


const creaDataPut = async (datos) => {
    try {
        let set = []
        let push = []

        let result = await generaPathObject(datos, true)

        for (const key in result.arrayPathsData) { // recorre los paths de los arrays de objetos
            if (Object.hasOwnProperty.call(result.arrayPathsData, key)) {
                const arrayPath = result.arrayPathsData[key];
                let datosPush = [] // array para push
                let datosSet = [] // array para sets
                for (let i = 0; i < arrayPath.length; i++) {
                    if (arrayPath[i][`${key}.id`]) { // pregunta si es un set o un put, es un put cuando no viene el path, viene el objeto tal cual
                        const { [`${key}.id`]: id, [`${key}.idNew`]: idNew, ...resto } = arrayPath[i];
                        if (idNew) {
                            return { error: true, msj: 'No se puede realizar un set con un idNew' };
                        }
                        // carga el valor a modificar y el identificador del objeto
                        datosSet.push({ identificador: { [`${key.replace('.$', '')}.id`]: id }, data: { ...resto } })
                    } else {
                        const { ['id']: id, [`idNew`]: idNew, ...resto } = arrayPath[i];
                        if (!idNew) {
                            return { error: true, msj: 'No se puede realizar un push con un id' };
                        }
                        // carga la data para el push
                        datosPush.push({ [`${key.replace('.$', '')}`]: { ...resto, id } })
                    }
                }
                push.push(...datosPush)
                set.push(...datosSet)
            }
        }

        if (Object.keys(result.data).length > 0) {
            set.push({ data: result.data })
        }

        return { set: set, push: push }
    } catch (error) {
        return { error: true, msj: 'Error interno creando paths' };
    }

}


// Busca campos con relacion para cargarlos en el socket
function encontrarCamposConRelacion(objeto, rutaActual = '', camposConRelacion = []) {
    try {
        // Iterar sobre las propiedades del objeto
        Object.entries(objeto.properties).forEach(([clave, valor]) => {
            // Construir la ruta completa a la propiedad actual
            const nuevaRuta = rutaActual ? `${rutaActual}.${clave}` : clave;

            // Si el objeto actual es el que buscamos con la relación "ON", lo agregamos a la lista
            if (valor.relation === 'ON') {
                camposConRelacion.push(`data.${nuevaRuta}`);
            }

            // Si el valor es un objeto y tiene propiedades, llamamos recursivamente a la función
            if ((typeof valor === 'object' && !(valor instanceof Date)) && valor.properties && valor !== null && !Array.isArray(valor)) {
                encontrarCamposConRelacion(valor, nuevaRuta, camposConRelacion);
            }
        });

        return camposConRelacion;
    }
    catch (error) {
        return [];
    }
}






const validaDatos = async (req,res,next ) => {
    let rtaReturn;
    let dataRequerida= [];
    let dataNoSoportada= [];
    let dataError = [];
    let camposNotificaSocket = []; // Guarda los campos que se deben notificar por socket
    try {

        const metodoPath = req.method;
        
        // Guarda la informacion del request para poder usarlo
        req.body.requestInfo = {
            metodo: metodoPath,
            url: req.originalUrl,
            params: req.params,
            query: req.query
        }

        const { coleccion,versionColeccion, data, functionType, function : functionBody } = req.body;

        const bodyOriginal = {coleccion,versionColeccion, data}        

        if (!coleccion ||  ((!versionColeccion || !data) && (!req.path.startsWith('/ValidaDataId') && !req.path.startsWith('/estado')))) {
                res.status(400);  
            rtaReturn = await armaReturn(400, "Faltan datos para realizar la acción",'')
              return res.json(rtaReturn)
        }
        
        // en cambio de estado no se manda version de la coleccion por eso si no viene se pone 1 para buscarla
        const datosColeccion = await getColeccionBase(req.body.sesionToken.urlMongo, coleccion, versionColeccion ?? '1');

        
        if (!datosColeccion || datosColeccion.length === 0 || !datosColeccion[0].data || !datosColeccion[0].data.esquema) {
             rtaReturn = await armaReturn(400, "No se encontró la colección solicitada",'')
             return res.json(rtaReturn)
        }
        const esquema = JSON.parse(datosColeccion[0].data.esquema)
        
        
        // Busca los campos con relación para cargarlos en el socket
        const camposRelacion = encontrarCamposConRelacion(esquema)
        camposNotificaSocket.push(...camposRelacion)
        // Verificamos si la coleccion tiene el campo keyLogin, esto quiere decir que es una coleccion usada para login
        // Por lo tanto se debe notificar por socket el campo _id
        if(datosColeccion[0].data.keyLogin && Array.isArray(datosColeccion[0].data.keyLogin) && datosColeccion[0].data.keyLogin.length > 0){
            camposNotificaSocket.push('_id')
        }
    
        // Si tiene una funcion la misma se carga en el body con el nombre de esquemaFunction para ejecutarla
        if( functionBody && functionType ){
            req.body.esquemaFunction = functionBody
            req.body.esquemaFunctionType = functionType
        }



        // Verifica si contiene el campo de socket dentro del esquema, si es el caso cargamos ese campo al body para después notificarlo
        if (esquema.socket && typeof esquema.socket == 'object' && Object.keys(esquema.socket).length > 0) {
            req.body.esquemaSocketNotifica = esquema.socket;
        }
        
        // Si el path es /ValidaDataId o /estado no se verifica la data ya que no viene en el body
        // Carga los campos para notificar al socket en el body y continua con la ejecución
        if(req.path.startsWith('/ValidaDataId') || req.path.startsWith('/estado')){
            req.body.camposNotificaSocket =camposNotificaSocket // Carga al body los campos que se deben notificar por socket
            return next()
        }
        
        // Aqui almacena los campos que son auto generados para despues validarlos en el controller.
        let containsKeysAutoGenerate = false

        async function verifica_key_keyTipo_keyData(json, schema, currentPath = '') {
            const unsupportedKeys = [];
            const typeErrorKeys = [];
            const typeErrorDatoKeys = [];
        
            const validaType = (expectedType, value) => {
                switch (expectedType) {
                    case "arrayObjects":
                    case "array":
                        return Array.isArray(value);
                    case "number":
                        return typeof value === "number";
                    case "string":
                    case "jsonString":
                        // Si es un jsonString, intenta parsear el valor
                        if (expectedType === "jsonString") {
                            try {
                                JSON.parse(value);
                                return true;
                            } catch (error) {
                                return false;
                            }
                        }
                        return typeof value === "string";
                    case "boolean":
                        return typeof value === "boolean";
                    case "object":
                        return typeof value === "object";
                    case "autoGenerate":
                    case "label":
                        return false;  // Siempre genera error en este caso
                    case "date":
                        const date = new Date(value);
                        if (!isNaN(date.getTime())) {
                            return date;  // Devuelve la fecha si es válida
                        }
                        return false;
                    default:
                        return false; // Otros tipos no especificados
                }
            };
        
            const validaDatoKey = async (key, value, expectedType, schemaProps, newPath) => {
                const isValidKey = validaType(expectedType, value);
                if (!isValidKey) {
                    typeErrorKeys.push(newPath);
                }
                
                if (expectedType === "date" && isValidKey) {
                    // isValidKey devuelve un Date si es valida la fecha
                    // Remplaza el valor por la fecha en formato ISO
                    json[key] = isValidKey;
                }
        
                if (schemaProps.functionValidate || schemaProps.functionGenerate || schemaProps.requiredValidate) {
                    await ejecutaFunction(schemaProps, value, newPath, key);
                }
            };
        
            const ejecutaFunction = async (schemaProps, value, newPath, key) => {
                let parametros = [];
        
                if (schemaProps.functionParams?.length > 0) {
                    parametros = schemaProps.functionParams.map(param => {
                        try {
                            param = JSON.parse(param.replace(/'/g, '"'));
                        } catch (error) {}
        
                        return param._valor ? { "valor": json[param._valor] } : { "valor": param };
                    });
                }
        
                if (schemaProps.type !== 'arrayObjects' && schemaProps.type !== 'object') {
                    if (schemaProps.functionValidate) {
                        const rta = await buscaFunciones(schemaProps.functionValidate, parametros, req.body);
                        if (rta.error) typeErrorDatoKeys.push(newPath);
                    }
        
                    if (schemaProps.functionGenerate && metodoPath === 'POST') {
                        const rta = await buscaFunciones(schemaProps.functionGenerate, parametros, req.body);
                        if (!rta.error) {
                            json[key] = rta.valor;
                        } else {
                            typeErrorDatoKeys.push(newPath);
                        }
                    }
        
                    if (schemaProps.requiredValidate) {
                        if (!agregarKeyPorDefecto(json, `${key}_V`, "N")) {
                            typeErrorDatoKeys.push(`${newPath}_V`);
                        }
                    }
                }
            };
        
            try {
                for (const key in json) {
                    const newPath = currentPath ? `${currentPath}.${key}` : key;
        
                    if (!schema.properties?.[key]) {
                        unsupportedKeys.push(newPath);
                    } else {
                        const expectedType = schema.properties[key].type;
                        const value = json[key];
        
                        await validaDatoKey(key, value, expectedType, schema.properties[key], newPath);
        
                        if (expectedType === 'object' && schema.properties[key].properties) {
                            const result = await verifica_key_keyTipo_keyData(value, schema.properties[key], newPath);
                            unsupportedKeys.push(...result.unsupportedKeys);
                            typeErrorKeys.push(...result.typeErrorKeys);
                            typeErrorDatoKeys.push(...result.typeErrorDatoKeys);
                        }
        
                        if (expectedType === 'arrayObjects' && Array.isArray(value)) {
                            for (const item of value) {
                                const result = await verifica_key_keyTipo_keyData(item, schema.properties[key], newPath);
                                unsupportedKeys.push(...result.unsupportedKeys);
                                typeErrorKeys.push(...result.typeErrorKeys);
                                typeErrorDatoKeys.push(...result.typeErrorDatoKeys);
                            }
                        }
                    }
                }
        
                return { unsupportedKeys, typeErrorKeys, typeErrorDatoKeys };
            } catch (error) {
                return {
                    unsupportedKeys: [...unsupportedKeys, 'error en el servidor'],
                    typeErrorKeys: [...typeErrorKeys, error.toString()],
                    typeErrorDatoKeys: [...typeErrorDatoKeys, 'Servidor']
                };
            }
        }

        const rta = await verifica_key_keyTipo_keyData(data, esquema);
        dataNoSoportada = rta.unsupportedKeys;

        dataError = [...rta.typeErrorDatoKeys, ...rta.typeErrorKeys];

        async function keyFaltantes(json, schema, currentPath = '',isArrayObject = false,itemArrayNew = false) {
            let missingKeys = [];
            for (const key in schema.properties) {
                const newPath = currentPath ? `${currentPath}.${key}` : key;
                
                // Si se va a generar un campo y no es el id se agrega al array de keys auto generados
                if (schema.properties[key].functionGenerate && key != 'id') containsKeysAutoGenerate = true
                
                // Se analiza si tiene una funcion de generacion de datos o si es requerido,
                // ademas se verifica si no esta en el json enviado,
                // exepto si es un array de objetos y se esta creando un nuevo item
                if ((schema.properties[key].required || schema.properties[key].functionGenerate) && (json === undefined || !json.hasOwnProperty(key) || (itemArrayNew && isArrayObject))) {
                    
                    
                    if(schema.properties[key].required){
                        if(!schema.properties[key].functionGenerate && (json === undefined || !json.hasOwnProperty(key))){
                            if(schema.properties[key].default){ 
                                //aca agrega el key si tiene default
                                //data[newPath] = schema.properties[key].default
                                if((isArrayObject && metodoPath === 'PUT' && itemArrayNew === true)|| metodoPath === 'POST'){
                                    agregarKeyPorDefecto(json, key, schema.properties[key].default);
                                }
                            // Si no tiene valor por defecto y no esta en el json se agrega al array de keys faltantes. Siempre y cuando sea un post o un put de un nuevo item
                            }else if (metodoPath === 'POST' || (isArrayObject && metodoPath === 'PUT' && itemArrayNew === true)) {
                                missingKeys.push(newPath);
                            }        
                        }else if (schema.properties[key].functionGenerate) {
                            
                            let parametros = []
                            if(schema.properties[key].functionParams){
                                    if(schema.properties[key].functionParams.length > 0){
                                        for (let i = 0; i < schema.properties[key].functionParams.length; i++) {

                                            let str = schema.properties[key].functionParams[i]
                                            try {
                                                str = str.replace(/'/g, '"');
                                                schema.properties[key].functionParams[i] = JSON.parse(str);    
                                            } catch (error) {

                                            }

                                            if(schema.properties[key].functionParams[i]._valor) {
                                                parametros.push({"valor":json[schema.properties[key].functionParams[i]._valor]})
                                            }else{
                                                parametros.push({"valor":schema.properties[key].functionParams[i]})    
                                            }
                                            //parametros.push(json[schema.properties[key].functionParams[i]])
                                        }
                                    }
                            }
                            
                            
                            // Si es un array de objetos y es un nuevo item se agrega el key con el valor de la funcion
                            if(key === "id" && metodoPath === 'PUT' && isArrayObject && itemArrayNew === true){
                                if(!agregarKeyPorDefecto(json, `${key}New`, true)) dataError.push(newPath);
                            }
                            
                            if((isArrayObject && metodoPath === 'PUT' && itemArrayNew === true) || metodoPath === 'POST'){
                                let rta = await buscaFunciones(schema.properties[key].functionGenerate, parametros, req.body)
                                if(rta.error === false){
                                    if(!agregarKeyPorDefecto(json, `${key}`, rta.valor)) dataError.push(newPath);
                                }else{
                                    dataError.push(newPath)
                                }
                            } 
                        }
                    }
                } else if (json && json[key] !== undefined && (schema.properties[key].type === 'object' || schema.properties[key].type === 'arrayObjects')) {
                    if (schema.properties[key].type === 'arrayObjects') {
                        
                         for (let index = 0; index < json[key].length; index++) {
                             let item = json[key][index];
                             
                             // Analiza que el array de objetos tenga la propiedad estado y no este vacia
                             // Si no tiene id y es un post tambien se verifica (si no tiene id es un nuevo item)
                             if((!item.hasOwnProperty('estado') || item.estado == '') && (!item.id || metodoPath === 'POST') ){
                                dataError.push(`${newPath}.${index}.estado`)
                             }


                             let result = await keyFaltantes(item, schema.properties[key], `${newPath}`,true,!item.id);
                             missingKeys = missingKeys.concat(result);
                         }
                    } else {
                         missingKeys = missingKeys.concat(await keyFaltantes(json[key], schema.properties[key], newPath,false));
                    }
                }
            }
            return missingKeys;
        }

        function agregarKeyPorDefecto(obj, pathString, value) {
            try {
                const path = pathString.split('.');
                for (let i = 0; i < path.length - 1; i++) {
                    if (!obj.hasOwnProperty(path[i])) {
                        obj[path[i]] = {};
                    }
                    obj = obj[path[i]];
                }
                obj[path[path.length - 1]] = value;
                return true
            } catch (error) {
                return false                
            }
        }
       
        dataRequerida = await keyFaltantes(data, esquema);

        // if(metodoPath != 'POST'){
        //     console.log("dataRequerida",dataRequerida);
        //     dataRequerida = []
        // }
        if (dataRequerida.length > 0 || dataNoSoportada.length > 0 || dataError.length > 0 ) {
            res.status(400);
            rtaReturn = await armaReturn(400, "Error validando datos",'',dataRequerida,dataNoSoportada,dataError)
            return res.json(rtaReturn)         
        }else{

            req.body.bodyDataPut = []
            if (metodoPath == 'PUT') {
                // crea data para enviar a mongo
                let rtaCreaDataPut = await creaDataPut(data)

                if(!rtaCreaDataPut || rtaCreaDataPut.error){
                    res.status(500);
                    rtaReturn = await armaReturn(500, `Error generando path de datos ${rtaCreaDataPut.msj ?? ''}`,'',dataRequerida,dataNoSoportada,dataError)
                    return res.json(rtaReturn)
                }
                req.body.bodyDataPut = rtaCreaDataPut
            }

            req.body.data = data //dataMongo 
            req.body.estadoInicial = datosColeccion[0].data.estadoInicial
            req.body.requiereValidacion = datosColeccion[0].data.requiereValidacion
            req.body.bodyOriginal=bodyOriginal
            req.body.camposNotificaSocket =camposNotificaSocket // Carga al body los campos que se deben notificar por socket
            req.body.containsKeysAutoGenerate = containsKeysAutoGenerate // Carga al body si contiene campos auto generados
            if (containsKeysAutoGenerate) req.body.esquemaDeLaColeccion = esquema // Unicamente si contiene campos auto generados se carga el esquema de la coleccion
            next()

        }
    } catch (error) {
        res.status(500);
        rtaReturn = await armaReturn(500, "Error validando datos",'',dataRequerida,dataNoSoportada,dataError)
        return res.json(rtaReturn)
    }
}


module.exports = {
    validaDatos,
    creaDataPut
}