
const { getNotificacionesPush } = require("../dataBase/notificaciones");
const { armaReturn,getCreadoEl } = require("../helpers/funciones");


const notificacionesPush = async (req = request,res = response) => {
    try {
        let rtaData = [];
        const { idAppCliente,creadoEl,coleccion,_id } = req.body;
        if(!Array.isArray(idAppCliente) || !Array.isArray(creadoEl)){
            res.status(400);
            let rtaReturn = await armaReturn(400,'se espera un array en los key idAppCliente y creadoEl','')
            return res.json(rtaReturn)
        }
        if(idAppCliente.length != creadoEl.length){
            res.status(400);
            let rtaReturn = await armaReturn(400,'los array idAppCliente y creadoEl deben contener el mismo número de elementos','')
            return res.json(rtaReturn)
        }
        if(!coleccion || !_id){
             res.status(400);
             let rtaReturn = await armaReturn(400,'data incompleta ','')
             return res.json(rtaReturn)
        }

        for (let indice = 0; indice < idAppCliente.length; indice++) {
            const item = await getNotificacionesPush(req.body.sesionToken.urlMongo, idAppCliente[indice],creadoEl[indice],coleccion,_id);

            rtaData.push(...item)
        }
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',rtaData)
        return res.json(rtaReturn)            

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor !','')
        return res.json(rtaReturn)
        //return res.json({inStatus:500,msg: 'error interno en el servidor'});           
    }
}

module.exports = {
    notificacionesPush
}
