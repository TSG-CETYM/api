exports.function = async  (parametros) =>{
    try {
        const data = parametros[0].valor
        let dataParseada = JSON.parse(data) // parsea la data para ver si es un json valido
        if (dataParseada) {
            return {"error":false,"valor":""}
        }
        return {"error":true,"valor":""}
    } catch (error) {
        return {"error":true,"valor":""}
    }
}