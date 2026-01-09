const { v4: uuidv4 } = require('uuid');

exports.function = async  () =>{
    try {
        const uuid = uuidv4();
        return {"error":false,"valor":uuid}
    } catch (error) {
        return {"error":true,"valor":""}
    }
    
}
