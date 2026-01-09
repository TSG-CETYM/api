exports.function = async  (parametros) =>{
    try {
        let error = false
        async function validar(datos, isArrayObject = false){
            try {
                for (const key in datos.properties) {
                    if (Object.hasOwnProperty.call(datos.properties, key)) {
                        const element = datos.properties[key];
                        if (isArrayObject && (key == 'id' && (!element.functionGenerate || element.type != 'string'))) {
                            error = true
                            return error
                        }
                        if(element.type === 'object' || element.type === 'arrayObjects'){
                            if(element.type === 'arrayObjects' && (!element.required || !element.properties['id'])){
                                error = true
                                return error
                            }
                            await validar(element, element.type === 'arrayObjects' ? true : false)
                        }
                    }
                }
                
                return error
            } catch (error) {
                error = true
                return error
            }
           
        }
        const esquema = JSON.parse(parametros[0].valor)
        if (esquema) {
            let validaError = await validar(esquema)
            if (validaError) {
                return {"error":true,"valor":""}
            }
        }else{
            return {"error":true,"valor":""}
        }
        return {"error":false,"valor":""}
    } catch (error) {
        return {"error":true,"valor":""}
    }
}
