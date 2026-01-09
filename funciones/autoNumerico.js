const mongodb = require('../dataBase/conexionMongo');

exports.function = async  (parametros,body) =>{
    try {

        let db = await new mongodb.MongoConexion().initDb(body.sesionLog.urlMongo);

        // Comprueba que se envie la coleccion, el campo de ordenacion y al menos un criterio de busqueda
        if (!parametros || parametros.length < 3 || parametros.length % 2 != 0) {
            return {"error":true,"valor":"error"}
        }

        const coleccion = parametros[0].valor; //transaccion

        
        const campoOrdenacion = parametros[1].valor; // data.infoComprobante.numeroComprobante

        const criteriosBusqueda = {}; 
        
        // Obtengo los criterios de busqueda
        for (let i = 2; i < parametros.length; i += 2) {
            criteriosBusqueda[parametros[i].valor] = parametros[i + 1].valor;
        }

        //{
            //data.infoComprobante.idComprobante: idComprobante (150)
        //}

        // Busca el ultimo registro de la coleccion con ese criterio y devuelve el valor del campo de ordenacion incrementado en 1
        const resultado = await db.collection(`${coleccion}`)
            .find(criteriosBusqueda)
            .sort({ [campoOrdenacion]: -1 })
            .limit(1);
    
        const rtaArray = await resultado.toArray();
        let autoNumerico = 0;
        
        if (rtaArray.length > 0) {
            const keys = campoOrdenacion.split('.');
            let currentValue = rtaArray[0];
            for (const key of keys) {
                if (currentValue[key]) {
                    currentValue = currentValue[key];
                } else {
                    return {"error":true,"valor":"error"}
                }
            }
            autoNumerico = currentValue;
        }

        autoNumerico += 1;
        return {"error":false,"valor":autoNumerico}
    } catch (error) {
        return {"error":true,"valor":"error"}
    }
}