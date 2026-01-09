// Funcion simple para determinar si es una app cliente usada para test
// Para determinar si es una app cliente usada para test, podemos optar por dos metodos actualmente:
// 1. Podemos verificar la url de mongo, si es la de test.
// 2. Podemos verificar el id de la app cliente, si es el de test.

const safeParse = (str) => {
    try {
        return JSON.parse(str);
    } catch (error) {
        return [];
    }
}


// Array de urls y app cliente id permitidos para test
const URL_MONGO_TEST = process.env.URL_MONGO_TEST ? safeParse(process.env.URL_MONGO_TEST) : [];
const APP_CLIENTE_ID_TEST = process.env.APP_CLIENTE_ID_TEST ? safeParse(process.env.APP_CLIENTE_ID_TEST) : [];


/**
 * Determina si es una app cliente usada para test
 * @param {Object} param0 Objeto con los parametros
 * @param {string} param0.urlMongo - La url de mongo
 * @param {string} param0.appClienteId - El id de la app cliente
 * @returns {boolean} - true si es una app cliente de test, false en caso contrario
 */
const isAppClienteTest = ({
    urlMongo = null,
    appClienteId = null
}) => {
    
    // Primero verificamos si el appClienteId es el de test
    if (appClienteId && appClienteId != '' && APP_CLIENTE_ID_TEST.includes(appClienteId)) {
        console.log('Es app cliente de test por appClienteId');
        
        return true;
    }


    // Verificamos si la url de mongo esta en el array de urls de test
    if (urlMongo && urlMongo != '' && URL_MONGO_TEST.includes(urlMongo)) {
        console.log('Es app cliente de test por urlMongo');
        return true;
    }

    return false;
}

module.exports = {
    isAppClienteTest
}