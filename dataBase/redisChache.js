
const crypto = require('crypto');

let {redisClient} = require('../helpers/redis');

/**
    Genera una nueva clave para almacenar en cache.
    @param {object} data - Datos con los cuales se generará la clave.
    @param {string} idAppCliente - ID de la aplicación cliente (opcional).
    @returns {Promise<string>} - Una promesa que se resuelve con la clave generada.
*/
const newKeyRedis = async (data, idAppCliente = '') => {
    try {
        const keyFind = await hashJSON(data, idAppCliente);
        return keyFind;
    } catch (error) {     
        console.log('Error al generar key', error); 
        return null;
    }
}

const findRedis = async (keyCacheBuscar) => {
    try {
        if(redisClient.pubClient.status == 'ready'){
            // console.log("keyCacheBuscar: ", keyCacheBuscar);
            let resultkeyCache = await findRedis_con_Timeout(redisClient.pubClient, keyCacheBuscar, 2000)
            if(resultkeyCache){
                return JSON.parse(resultkeyCache);
            }
        }
        return null;
    } catch (error) {     
        console.log('Error al buscar en cache', error);
        return null;
    }
}

const putRedis = async (newKey,nombrefuncion,respuesta, colecciones = []) => {
    try {
        let tiempoExpira = 300;
        if (nombrefuncion == 'validaToken') {
            tiempoExpira = 60 * 60 * 23; // 24 horas
        }

        if(respuesta){
            await redisClient.pubClient.setex(`${process.env.BASE_REDIS}:${newKey}`, tiempoExpira, JSON.stringify(respuesta));
            // Si la funcion no es validaToken, se agrega la clave a las listas de claves relacionadas
            if (nombrefuncion != "validaToken") {
                let ids = respuesta.map((item) => item._id); //Obtiene los ids de los documentos
                if (ids.length > 0) {
                    for (const id of ids) {
                        //Agrega la clave a la lista de claves relacionadas con el id
                        await redisClient.pubClient.sadd(`uuid:${id}`, `${process.env.BASE_REDIS}:${newKey}`);
                    }
                    //Agrega la clave a la lista de claves relacionadas con la coleccion
                    for (const coleccion of colecciones) {
                        await redisClient.pubClient.sadd(`coleccion:${coleccion}`, `${process.env.BASE_REDIS}:${newKey}`);    
                    }
                }
            }
        }
    } catch (error) {
        console.log('Error al guardar en cache', error);    
    }
}

const findRedis_con_Timeout = (client, key, timeout) => {
    try {
        
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error('Redis get operation timed out'));
        }, timeout);

        client.get( `${process.env.BASE_REDIS}:${key}`, (err, result) => {
            clearTimeout(timer);
            if (err) {
                return reject(err);
            }
            resolve(result);
        });
    });
    } catch (error) {
        return null;
    }

};

async function hashJSON(json, idAppCliente) {
    return new Promise((resolve, reject) => {
        try {
            // Convierte el JSON en una cadena
            const jsonString = JSON.stringify(json);
        
            // Crea un objeto hash con el algoritmo deseado
            const hash = crypto.createHash('sha256');
        
            // Actualiza el hash con la cadena JSON
            hash.update(jsonString);
        
            // Calcula el hash (en formato hexadecimal)
            const digest = hash.digest('hex');
        
            resolve(`${idAppCliente}:${digest}`);
        } catch (error) {
            reject(error);
        }
    });
}



// Función para buscar claves en todos los nodos maestros del cluster
const buscaKeysEnCluster = async (key) => {
    const keys = await getCacheKeysFromNode(redisClient.pubClient, key);
    return [...new Set(keys)]; // Eliminar duplicados
};

const getCacheKeysFromNode = (node, key) => {
    return new Promise((resolve, reject) => {
        node.smembers(key, (err, cacheKeys) => {
            if (err) return reject(err);
            resolve(cacheKeys);
        });
    });
};


const runFunctionWithRetries = async (func, maxRetries = 3 , delay = 10) => {
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    let attempts = 0;
    while (attempts < maxRetries) {
        try {
            return await func();
        } catch (error) {
            console.log('error al ejecutar funcion', attempts);
            attempts++;
            if (attempts >= maxRetries) {
                throw error;
            }
            await sleep(delay); // Espera una determinada cantidad de tiempo para volver a reintentarlo
        }
    }
};





/**
 * Elimina las claves y valores relacionados con el ID o coleccion en cache.
 * 
 * @param {object} - Objeto con los datos para eliminar la cache (id o coleccion).
 * @param {string} id - El ID del documento a eliminar (cuando se debe eliminar la cache relacionada con un id en particular).
 * @param {string} coleccion - La colección a la que pertenece el documento (cuando se hace un POST y se debe eliminar la cache relacionada con la coleccion).
 * @returns {Promise<void>} - Una promesa que se resuelve cuando todas las claves y valores relacionados han sido eliminados.
 */
const eliminaCache = async (keyABuscar) => {
    try {
        if (keyABuscar === undefined) return;
        
        const keys = await runFunctionWithRetries(() => buscaKeysEnCluster(keyABuscar)); // Busca en todos los nodos maestros las claves relacionadas
        
        for (const key of keys) {
            try {
                await runFunctionWithRetries(async () => {
                    await redisClient.pubClient.del(key); // Elimina la clave
                    redisClient.pubClient.srem(keyABuscar, key); // Elimina la clave de la lista de claves relacionadas
                });
            } catch (error) {
                console.error(`Error al procesar la clave ${key}`, error);
            }
        }
    } catch (error) {
        console.log('Error al eliminar cache', error);
    }
}



/**
 * Elimina las claves y valores relacionados con el ID o coleccion en cache.
 * 
 * @param {object} - Objeto con los datos para eliminar la cache (id o coleccion).
 * @param {Array<string>} ids - ID's de documentos a eliminar su cache (cuando se debe eliminar la cache relacionada con un id en particular).
 * @param {Array<string>} colecciones - Las colecciónes a la que pertenece un documento (cuando se hace un POST y se debe eliminar la cache relacionada con la coleccion).
 * @returns {Promise<void>} - Una promesa que se resuelve cuando todas las claves y valores relacionados han sido eliminados.
 */
async function eliminaCacheKeys({ids, colecciones}){
    try {
        //console.log("eliminaCacheKeys: ", ids, colecciones);
        if (colecciones && colecciones.length > 0) {
            // Agerga el prefijo de las claves a eliminar
            for (const coleccion of colecciones) {
                await eliminaCache(`coleccion:${coleccion}`);
            }
        }

        if (ids && ids.length > 0){
            // Agerga el prefijo de las claves a eliminar
            for (const id of ids) {
                await eliminaCache(`uuid:${id}`);
            }
        }

        return
    } catch (error) {
        console.log(error);
        return null
    }
}








module.exports = {
    newKeyRedis,
    findRedis,
    putRedis,
    eliminaCacheKeys
}