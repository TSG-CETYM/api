const { armaReturn } = require("../helpers/funciones");

const TIPOS_PERMITIDOS = ['DNI','PREBA_VIDA'];

const repositorPost = async (req = request,res = response) => {
    try {
        const { type, data } = req.body;
        // Verifica que venga el type y que sea uno de los permitidos
        if(!type || !data || !TIPOS_PERMITIDOS.includes(type)){
            res.status(400);
            let rtaReturn = await armaReturn(400,'Type no valido.','')
            return res.json(rtaReturn)
        }

        let rta = {
            ok: false,
            msg: '',
            data: {}
        }

        // Analiza que type llega, y ejecuta la funcion correspondiente
        switch (type) {
            case 'DNI':
                // Ejecuta la funcion para el DNI
                rta = await dniValidationController(data);
                break;
            case 'PREBA_VIDA':
                // Ejecuta la funcion para la prueba de vida
                rta = await livenessController(data);
                break;
            default:
                break;
        }
        
        
        // Retorna la respuesta
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',rta)
        return res.json(rtaReturn)

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}


// Funcion encargada de validar el DNI
const dniValidationController = async (data) => {
    try {
        const { frente, dorso } = data;

        if (!frente || !dorso) {
            return {
                ok: false,
                msg: 'Frente y dorso son requeridos',
                data: {}
            }
        }


        return {
            ok: true,
            msg: 'DNI validado correctamente',
            data: {}
        }

    } catch (error) {
        return {
            ok:false,
            msg: 'Error interno en el servidor',
            data: {}
        }
    }
    
}

// Funcion encargada de validar la prueba de vida
const livenessController = async (data) => {
    try {
        const { fotoLejos, fotoCerca } = data;

        if (!fotoLejos || !fotoCerca) {
            return {
                ok: false,
                msg: 'FotoLejos y FotoCerca son requeridos',
                data: {}
            }
        }


        return {
            ok: true,
            msg: 'Prueba de vida validada correctamente',
            data: {}
        }
        
    } catch (error) {
        return {
            ok:false,
            msg: 'Error interno en el servidor',
            data: {}
        }
    }
    
}



module.exports = {
    repositorPost
}