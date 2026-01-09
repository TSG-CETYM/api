exports.function = async  (parametros,body) =>{
    try {
        // Valida que se envie una valor
        if (!parametros || parametros.length == 0 || !parametros[0].valor) {
            return {"error":true,"valor":"error"}                        
        }
        
        // Convierte el valor a fecha
        const fecha = new Date(parametros[0].valor);

        // Valida que sea una fecha valida
        if (isNaN(fecha.getTime())) {
            return {"error":true,"valor":"error"}                       
        }

        return {"error":false,"valor":fecha}
    } catch (error) {
        return {"error":true,"valor":"error"}
    }
}