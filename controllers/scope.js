
const { getScope,getScopes,postScope,putScope} = require("../dataBase/scope");
const { armaReturn } = require("../helpers/funciones");



const scopePost = async (req = request,res = response) => {
    try {
        const { tipo,valorInterno,descripcion,coleccionRelacion,valorInternoRelacion,etiqueta } = req.body;
        if(!valorInterno || !tipo || !descripcion || !etiqueta){
            res.status(400);
            let rtaReturn = await armaReturn(400,'data incompleta para el agregar el scope','')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'data incompleta para el agregar el scope'});
        }
        const rtaPostScope = await postScope(tipo,valorInterno,descripcion,coleccionRelacion,valorInternoRelacion,etiqueta);
        if(!rtaPostScope){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno en el servidor','')
            return res.json(rtaReturn)
            //return res.json({inStatus:400,msg: 'error agregando el scope'});           
        }
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',rtaPostScope)
        return res.json(rtaReturn)
        //return res.json({scope:rtaPostScope});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
        //return res.json({inStatus:500,msg: 'error interno en el servidor'});           
    }
}


const scopePut = async (req = request,res = response) => {
    try {
        const { idScope } = req.params;
        const { tipo,valorInterno,descripcion,estado,coleccionRelacion,valorInternoRelacion,etiqueta } = req.body;
        if(!idScope || !tipo || !valorInterno || !descripcion || !estado || !valorInternoRelacion ){
            res.status(400);
            let rtaReturn = await armaReturn(400,'data incompleta para editar el scope','')
            return res.json(rtaReturn)            
            //return res.json({inStatus:400,msg: 'data incompleta para actualizar el scope'});
        }
        const rtaPutScope = await putScope(idScope,tipo,valorInterno,descripcion,coleccionRelacion,valorInternoRelacion,etiqueta,estado);
        if(!rtaPutScope){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno en el servidor','')
            return res.json(rtaReturn)            
            //return res.json({inStatus:400,msg: 'error actualizando el scope'});           
        }

        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',rtaPutScope)
        return res.json(rtaReturn)            
        //return res.json({scope:rtaPutScope});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)            
        //return res.json({inStatus:500,msg: 'error interno'});           
    }
}

const scopeGet = async (req = request,res = response) => {
    try {
        const { idScope } = req.params;
        let rtaGetScope
        if(!idScope ){
            rtaGetScope = await getScopes();
            
            if(!rtaGetScope){
                res.status(500);
                let rtaReturn = await armaReturn(510,'error interno en el servidor','')
                return res.json(rtaReturn)            
                //return res.json({inStatus:400,msg: 'error al obtener los scopes'});           
            }
        }else{
            rtaGetScope = await getScope(idScope);
            if(!rtaGetScope){
                res.status(500);
                let rtaReturn = await armaReturn(510,'error interno en el servidor','')
                return res.json(rtaReturn)            
                //return res.json({inStatus:400,msg: 'error al obtener el scope'});           
            }   
        }
        res.status(200);
        let rtaReturn = await armaReturn(200,'ok',rtaGetScope)
        return res.json(rtaReturn)            
        //return res.json({scope:rtaGetScope});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)            
        //return res.json({inStatus:500,msg: 'error interno'});           
    }
}

const scopeDelete = async (req = request,res = response) => {}


module.exports = {
    scopePost,
    scopePut,
    scopeGet,
    scopeDelete
}