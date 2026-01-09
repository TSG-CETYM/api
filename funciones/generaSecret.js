const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
exports.function = async  (parametros) =>{
    try {
        let newSecret = uuidv4();
        const newSecretEncriptada = crypto.createHmac('sha256', process.env.SECRETORPRIVATEKEY)
              .update(newSecret)
              .digest('hex');
        return {"error":false,"valor":newSecretEncriptada}
    } catch (error) {
        return {"error":true,"valor":""}
    }
}

