// Controller encargado de las rutas de trazabilidad de las transacciones
const { armaReturn } = require("../helpers/funciones");
const { getColeccionKey } = require('../dataBase/coleccion');
const COLECCION_TRANSACCIONES = 'transaccion';
const MAX_NIVEL = 10;

const ProcesosIndustriales = {
    'CO': 'cosecha',
    'PE': 'pesaje',
    'SE': 'sapecadoSecadoCanchado',
    'EI': 'estacionamientoInicio',
    'ES': 'estacionamientoFin',
    'MO': 'molienda',
    'EN': 'envasado',
    'NI': 'ninguno'
}


/**
 * Objeto que describe el esquema de datos a extraer de una transacción.
 * 'fields' es un array de campos que se quieren obtener directamente del documento principal.
 * 'subObjects' es un objeto que describe los sub-objetos del documento.
 * 'references' es un objeto que describe los campos que son referencias (IDs) a otras colecciones.
 * En el caso de las referencias, se obtienen de la colección referenciada los campos especificados.
*/
const extractConfig = {
    CO: {
        fields: ["estadoProcesamiento", "cantidad", "fechaHora"],
        references: {
            idPropietario:{collection:"usuario",fields:["denominacion"]}
        },
        subObjects: {
            cosecha: {
                fields: [],
                references: {
                    idLoteOrigen: { collection: "partidaInmobiliaria", fields: ["descripcion", "seccion", "lote"] },
                }
            }
        }
    },
    PE: {
        fields: ["estadoProcesamiento", "cantidad", "precioUnitario", "fechaHora"],
        references: {},
        subObjects: {
            pesaje: {
                fields: [],
                references: {
                    idSecadero: { collection: "plantaProcesamiento", fields: ["descripcion"] },
                }
            }
        }
    },
    SE: {
        fields: ["estadoProcesamiento", "cantidad", "fechaHora"],
        references: {},
        subObjects: {
            sapecadoSecadoCanchado: {
                fields: ["humedadAlcanzada"],
                references: {
                    idSecadero: { collection: "plantaProcesamiento", fields: ["descripcion", "humedadAlcanzada"] },
                }
            }
        }
    },
    EI: {
        fields: ["estadoProcesamiento", "cantidad", "fechaHora"],
        references: {},
        subObjects: {
            estacionamientoInicio: {
                fields: ["humedadInicial"],
                references: {
                    idPlantaEstacionado: { collection: "plantaProcesamiento", fields: ["descripcion"] },
                    idDeposito: { collection: "deposito", fields: ["descripcion"] },
                }
            }
        }
    },
    ES: {
        fields: ["estadoProcesamiento", "cantidad", "fechaHora"],
        references: {},
        subObjects: {
            estacionamientoFin: {
                fields: ["periodoEstacionamiento", "humedadAdquirida"],
                references: {
                    idTipoEstacionado: { collection: "tipoEstacionado", fields: ["descripcion"] },
                    idDeposito: { collection: "deposito", fields: ["descripcion"] },
                }
            }
        }
    },
    MO: {
        fields: ["estadoProcesamiento", "cantidad", "fechaHora"],
        references: {},
        subObjects: {
            molienda: {
                fields: [],
                references: {
                    idDeposito: { collection: "deposito", fields: ["descripcion"] },
                }
            }
        }
    },
    EN: {
        fields: ["estadoProcesamiento", "cantidad", "fechaHora"],
        references: {},
        subObjects: {
            envasado: {
                fields: [],
                references: {
                    idDeposito: { collection: "deposito", fields: ["descripcion"] },
                }
            }
        }
    },

};


/**
 * Función que obtiene los datos de una transacción a partir de un esquema de datos a extraer.
 * @param {String} urlConexionMongo - URL de conexión a la base de datos
 * @param {Object} schemaDataToExtract - Esquema de datos a extraer
 * @param {Object} dataTransaccion - Datos de la transacción
 * @returns {Object} - Objeto con los datos extraídos
*/
const getDataForTransaccion = async (urlConexionMongo, schemaDataToExtract, dataTransaccion) => {
    try {
        const { fields, subObjects, references } = schemaDataToExtract
        const result = {}; // Objeto que contendrá los datos extraídos

        // Se obtienen los campos simples del documento
        for (const field of fields) {
            result[field] = dataTransaccion[field];
        }

        // Se analizan los sub-objetos
        for (const reference in references) {
            const { collection, ...restReference } = references[reference];
            result[reference] = {}; // Se inicializa un objeto vacio que contendrá los datos de la referencia

            // Si el campo de referencia existe en la transacción, se busca el registro vinculado
            if (dataTransaccion[reference]) {
                const consulta = { _id: dataTransaccion[reference] };
                console.log("consulta: ", consulta);
                console.log("collection: ", collection);
                const dataReference = await getColeccionKey(JSON.stringify(consulta), collection, null, null, null, null, null, null, urlConexionMongo);
                if (
                    !dataReference ||
                    dataReference.length === 0 ||
                    (typeof dataReference[0] === 'string' && dataReference[0] === 'error')
                ) {
                    console.log("dataTransaccion: ", dataTransaccion);
                    
                    throw new Error("Error al buscar el registro de origen");
                }

                // Se entra recursivamente con los datos de la referencia
                const resultReference = await getDataForTransaccion(urlConexionMongo, restReference, dataReference[0].data);
                if (!resultReference) throw new Error("Error al buscar el registro de origen");
                result[reference] = resultReference;
            }
        }


        // Se analizan los sub-objetos
        for (const subObject in subObjects) {
            result[subObject] = {};
            // Si el campo de sub-objeto existe en la transacción, se entra recursivamente con los datos del sub-objeto
            if (dataTransaccion[subObject]) {
                const resultSubObject = await getDataForTransaccion(urlConexionMongo, subObjects[subObject], dataTransaccion[subObject]);
                if (!resultSubObject) throw new Error("Error al buscar el datos del subObject");
                result[subObject] = resultSubObject;
            }
        }

        return result;

    } catch (error) {
        console.log(error);
        return null;
    }

}



/**
    *Función recursiva que busca los registros de origen de una transacción
    * a partir de los ids de origen. Se busca hasta un nivel máximo de profundidad.
    * @param {Array} idsOrigenes - Array con los ids de origen a buscar
    * @param {Number} nivel - Nivel de profundidad actual
    * @returns {Object} - Objeto con la trazabilidad de la transacción
*/
const buscaRegistrosOrigenes = async (urlConexionMongo, idsOrigenes, nivel = 0, ultimoProceso = null) => {
    try {
        let resultado = {}; // Objeto que contendrá la trazabilidad de la transacción
        const ultimosIdsRecorridos = []; // Se eliminan los ids duplicados
        const consulta = { _id: { "$in": [...idsOrigenes] } };  // Busca los registros de origen

        // Realizamos la consulta a la base de datos
        const registros = await getColeccionKey(JSON.stringify(consulta), COLECCION_TRANSACCIONES, null, null, null, null, null, null, urlConexionMongo);

        // Verificamos si no se encontraron registros o se produjo un error
        if (
            !registros ||
            registros.length === 0 ||
            (typeof registros[0] === 'string' && registros[0] === 'error')
        ) {
            throw new Error("Error al buscar los registros de origen");
        }

        // Si hay más de un elemento, se elimina el último (que indica el total de registros)
        if (registros.length > 1) registros.pop();

        // Iteramos sobre cada registro
        for (const registro of registros) {
            let newNivel = nivel; // Nivel de profundidad actual
            const { _id, data } = registro;

            // Si se ha cambiado el proceso industrial, se incrementa el nivel
            if (ultimoProceso && ProcesosIndustriales[data.estadoProcesamiento] != ultimoProceso) newNivel += 1;

            // Si el ultimo proceso industrial es diferente al actual, se guarda el nivel y se inicializa el objeto de origenes y de data
            if (ultimoProceso != ProcesosIndustriales[data.estadoProcesamiento]) {
                // Se guarda el nivel, se inicializa el objeto de origenes y de data
                resultado[_id] = { nivel: newNivel, procesoIndustrial: ProcesosIndustriales[data.estadoProcesamiento], origenes: {}, data: {} };
            }

            // Si existe un esquema de extracción para el estado de procesamiento, se extraen los datos            
            if (extractConfig[data.estadoProcesamiento] && ultimoProceso != ProcesosIndustriales[data.estadoProcesamiento]) {
                // Se extraen los datos de la transacción
                const dataToExtract = await getDataForTransaccion(urlConexionMongo, extractConfig[data.estadoProcesamiento], data);
                if (!dataToExtract) throw new Error("Error al extraer los datos de la transacción");
                resultado[_id].data = dataToExtract;
            }



            // Si existe ids de origen, se busca recursivamente siempre que no se supere el nivel máximo
            if (data?.idOrigen?.length > 0) {
                if (newNivel < MAX_NIVEL) {
                    const origenes = await buscaRegistrosOrigenes(urlConexionMongo, data.idOrigen, newNivel, ProcesosIndustriales[data.estadoProcesamiento]);
                    // Si no se encontraron registros de origen, se lanza un error
                    if (!origenes) throw new Error("Error al buscar los registros de origen");

                    // Si el proceso industrial cambia se guardan los datos en los origenes en el id con el proceso industrial anterior
                    // De lo contrario se guarda en el objeto resultado
                    if (ultimoProceso != ProcesosIndustriales[data.estadoProcesamiento]) {
                        resultado[_id].origenes = origenes.resultado;
                    } else {
                        resultado = { ...origenes.resultado }
                    }

                    // Se guarda los últimos ids recorridos
                    ultimosIdsRecorridos.push(...origenes.ultimosIdsRecorridos);
                } else {
                    // Si se supera el nivel máximo, se guarda el ultimo id recorrido
                    ultimosIdsRecorridos.push(_id);
                }
            }

        }

        // Analiza si el resultado tiene varios keys, si es asi, se guarda en un solo key
        if (Object.keys(resultado).length > 1) {
            // Obtengo entre los resultados el que tiene mas origenes
            let keyMasOrigenes = null;
            let cantidadOrigenes = 0;
            for (const key in resultado) {
                if (keyMasOrigenes == null) keyMasOrigenes = key;
                if (resultado[key].origenes && Object.keys(resultado[key].origenes).length > cantidadOrigenes) {
                    keyMasOrigenes = key;
                    cantidadOrigenes = Object.keys(resultado[key].origenes).length;
                }
            }

            // Solo se guarda el key con mas origenes y los otros ids los ponemos en un array con su data
            const data = {};
            for (const key in resultado) {
                if (key != keyMasOrigenes) {
                    data[key] = resultado[key];
                    delete resultado[key];
                }
            }
            resultado[keyMasOrigenes].otrosLotes = data;
        }

        return {
            resultado,
            ultimosIdsRecorridos
        };

    } catch (error) {
        console.error(error);
        return null;
    }
}



// Obtiene el id de una transaccion, partiendo de ella se obtiene la trazabilidad de la misma,
// para esto se debe busca en ella los idDeOrigenes, y asi sucesivamente.
// Esto hasta llegar a la primera transaccion que no tenga idDeOrigenes o hasta una profuncidad de 10 niveles.
const getTrazabilidad = async (req, res) => {
    try {
        // Obtiene el id de la transaccion
        const { idTransaccion } = req.body;

        if (!idTransaccion) {
            res.status(400);
            let rtaReturn = await armaReturn(400, 'idTransaccion no enviado', '')
            return res.json(rtaReturn)
        }

        const result = await buscaRegistrosOrigenes(req.body.sesionToken.urlMongo, [idTransaccion]);
        if (!result || !result.resultado) {
            res.status(500);
            let rtaReturn = await armaReturn(500, 'Error al buscar la trazabilidad', '')
            return res.json(rtaReturn)
        }

        // Arma la respuesta
        const respuesta = {
            trazabilidad: result.resultado,
            ultimosIdsRecorridos: result.ultimosIdsRecorridos,
            llegadoLimite: false
        };

        // Si la lista de ultimosIdsRecorridos tiene elementos, indica que existen ids que faltaron recorrer porque se ha llegado al limite de profundidad
        if (respuesta.ultimosIdsRecorridos.length > 0) respuesta.llegadoLimite = true;

        const rtaReturn = await armaReturn(200, 'ok', respuesta)

        return res.json(rtaReturn)

    } catch (error) {
        console.log(error);
        res.status(500);
        let rtaReturn = await armaReturn(500, 'Error interno en el servidor', '')
        return res.json(rtaReturn)
    }
}

module.exports = {
    getTrazabilidad
}