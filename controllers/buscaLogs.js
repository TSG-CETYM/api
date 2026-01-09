// Controller para ruta encargada de buscar logs por dia y aplicando filtros a los mismos
const fs = require('fs');
const { access } = require('fs/promises');
const { armaReturn } = require("../helpers/funciones");
const path = require('path');
const readline = require('readline');
const { once } = require('node:events');

function formatearFecha(fechaEntrada) {
    const fecha = new Date(fechaEntrada);

    if (isNaN(fecha.getTime())) {
        return null; // Fecha no válida
    }

    const año = fecha.getUTCFullYear();
    const mes = String(fecha.getUTCMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getUTCDate()).padStart(2, '0');

    return `${año}-${mes}-${dia}`;
}

function preparaConsulta(dataConsulta) {
    // iterar las propiedades del objeto
    for (const key in dataConsulta) {
        // si es un objeto y el mismo tiene una propiedad $date lo convierte a Date
        if (typeof dataConsulta[key] == 'object' && !Array.isArray(dataConsulta[key]) && dataConsulta[key].hasOwnProperty('$date')) {
            dataConsulta[key] = new Date(dataConsulta[key]['$date'])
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
    return dataConsulta;
}


/**
 * Evalúa si un objeto `doc` cumple con el filtro `criterios`.
 * Admite operadores lógicos ($and, $or, $not) y de comparación.
 */
function match(criterios, doc) {
    // Analiza si viene con operadores lógicos, si vienen debemos entrar en recursividad
    if (criterios.$and) return criterios.$and.every(c => match(c, doc));
    if (criterios.$or) return criterios.$or.some(c => match(c, doc));
    if (criterios.$not) return !match(criterios.$not, doc);

    return Object.entries(criterios).every(([key, condition]) => {
        // Se obtiene el valor del documento usando la clave
        const value = key.split('.').reduce((o, k) => o?.[k], doc);

        // Si la condición NO es un objeto, se interpreta como igualdad exacta
        if (typeof condition !== 'object' || condition === null) return value === condition;
        // Operadores de comparación
        if ('$eq' in condition) return value === condition.$eq;
        if ('$ne' in condition) return value !== condition.$ne;
        if ('$in' in condition) return condition.$in.includes(value);
        if ('$nin' in condition) return !condition.$nin.includes(value);
        if ('$gt' in condition) return value > condition.$gt;
        if ('$gte' in condition) return value >= condition.$gte;
        if ('$lt' in condition) return value < condition.$lt;
        if ('$lte' in condition) return value <= condition.$lte;
        if ('$regex' in condition) return new RegExp(condition.$regex, condition.$options || '').test(value);

        // Si llega aquí, la sintaxis no se reconoce
        throw new Error(`Operador no soportado en ${JSON.stringify(condition)}`);
    });
}



/**
 * Lee un archivo .jsonl y produce los objetos que cumplan con `criterios`.
 * @param {object}  criterios    Filtros en la sintaxis definida en `match`
 * @param {string}  filePath    Ruta absoluta o relativa del archivo .jsonl
 * @yields {object}             Objeto que coincide con los filtros
 */
async function* streamJsonl(criterios = {}, filePath, { signal } = {}) {
    const consulta = preparaConsulta(criterios); // Prepara la consulta para que sea compatible con el match
    
    const archivo = path.resolve(filePath);
    // crea la interfaz de lectura línea por línea
    const rl = readline.createInterface({
        input: fs.createReadStream(archivo, { signal }),
        crlfDelay: Infinity, // Reconoce los saltos de línea,
        signal // Permite cancelar la lectura si se aborta
    });

    try {
        // Itera sobre cada línea del archivo
        for await (const linea of rl) {
            if (!linea.trim()) continue; // omite líneas vacías
            try {
                const wrap = JSON.parse(linea);  // envoltorio donde viene el mensaje
                const payload = JSON.parse(wrap.message); // payload del mensaje
                const fechaUtc = new Date(wrap.timestamp);

                // Ajustar manualmente a UTC-3 (Argentina)
                const fechaArgentina = new Date(fechaUtc.getTime() - 3 * 60 * 60 * 1000);

                // Verifica si el mensaje cumple con los criterios
                if (match(consulta, { ...payload, timestamp: fechaArgentina, responseTime: wrap.responseTime })) {
                    const { status, method, reqBody, resBody, apiName, route } = payload; // desestructuramos el payload del mensaje
                    const {
                        appCliente,
                        sesionToken,
                        sesionLog,
                        restablecePasswordMiddleware,
                        esquemaFunction,
                        yerbaLog,
                        pasaSeguridad,
                        ...resto
                    } = reqBody


                    // Enviamos solo la data relevante
                    yield {
                        apiName,
                        route,
                        status,
                        method,
                        reqBody: resto,
                        resBody,
                        yerbaLog,
                        timestamp: fechaArgentina
                    };
                }
            } catch (e) {
                console.error(`Error al procesar la línea: ${linea}`, e);
                continue; // Si hay un error en el parseo, saltamos a la siguiente línea
            }
        }
    } catch (error) {
        // Manda el error al controlador
        throw error;
    } finally {
        // Cierra la interfaz de lectura
        rl.close();
    }
}



const buscaLogController = async (req, res) => {
    try {
        const { fechaLog, consulta, limit = 25 } = req.body ?? {};
        if (!fechaLog || !consulta) {
            return res.status(400).json(await armaReturn(400, 'Faltan datos para realizar la accion.', ''));
        }


        const fecha = formatearFecha(fechaLog);
        if (!fecha) return res.status(400).json(await armaReturn(400, 'La fecha enviada no es valida', ''));
        let enviados = 0; // Contador de mensajes enviados

        // Comprobamos que el archivo existe y tiene permisos
        const rutaArchivo = `${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/apilogs/apiActividad_${fecha}.jsonl`
        try {
            await access(rutaArchivo);
        } catch {
            return res.status(400).json(await armaReturn(400, 'No existen logs para la fecha enviada', ''));
        }

        // Creamos un controlador de abortos para cancelar la lectura si el cliente cierra la conexión
        const abortController = new AbortController();
        req.on('close', () => abortController.abort());

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Transfer-Encoding', 'chunked');
        res.write('{"inStatus":200,"msgStatus":"ok","data":[');

        let first = true;
        try {
            for await (const row of streamJsonl(consulta, rutaArchivo, { signal: abortController.signal })) {
                // Enviamos el chunk al cliente y esperamos a que se pueda escribir
                // Once 'drain' asegura que el buffer de escritura se haya vaciado antes de continuar
                if (!res.write((first ? '' : ',') + JSON.stringify(row))) await once(res, 'drain');
                first = false;
                enviados++;
                if (enviados >= limit) {
                    // Si hemos alcanzado el límite, salimos del bucle
                    abortController.abort();
                    break;
                }
            }
            res.write('],"dataRequerida":[],"dataNoSoportada":[],"dataError":[]}');
        } catch (err) {
            console.error(err);
            res.write(first ? '],' : '],');
            res.write('"dataRequerida":[],"dataNoSoportada":[],"dataError":[{"error":"interno"}]}');
        } finally {
            // Cerramos la respuesta
            res.end();
        }

    } catch (error) {
        console.error('Error buscaLogController:', error);
        if (!res.headersSent) res.status(500).json(await armaReturn(500, 'Error interno del servidor', ''));
        else res.end();
    }
};


module.exports = {
    buscaLogController
};