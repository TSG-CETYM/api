
const { putColeccionPassword,postColeccionPassword} = require("../dataBase/coleccionPassword");
const { getColeccion } = require("../dataBase/coleccion");
const { getUltimoPassword } = require("../dataBase/coleccionPassword");
const { armaReturn, generarToken, enviaLinkCorreo, configuracionColores } = require("../helpers/funciones");

const coleccionPasswordPost = async (req = request,res = response) => {
    try{
        const {coleccion,_id, password  } = req.body;
        if(!coleccion){
            res.status(400);
            let rtaReturn = await armaReturn(400,'coleccion no enviada','')
            return res.json(rtaReturn)
        }
        if(!_id){
            res.status(400);
            let rtaReturn = await armaReturn(400,'_id no enviado','')
            return res.json(rtaReturn)
            //res.status(400);
            //return res.json({inStatus:400,msg: 'idColeccion no enviada'});
        }
        if(!password || password.length == 0){
            res.status(400);
            let rtaReturn = await armaReturn(400,'password no enviado','')
            return res.json(rtaReturn)
            //res.status(400);
            //return res.json({inStatus:400,msg: 'password no enviado'});
        }

        // Verifica que el usuario exista en esa coleccion
        const usuario = await getColeccion(coleccion,_id,req.body.sesionToken.urlMongo);
        if(!usuario || usuario.length == 0){
            res.status(500);
            let rtaReturn = await armaReturn(400,'El usuario no existe','')
            return res.json(rtaReturn)
        }

        // Verificamos que el usuario no tenga un password ya creado con anterioridad
        const passwordUsuario = await getUltimoPassword(req.body.sesionToken.urlMongo, coleccion, _id);
        if(passwordUsuario){
            res.status(400);
            let rtaReturn = await armaReturn(400,'El usuario ya tiene un password creado','')
            return res.json(rtaReturn)
        }

         // analiza data entrante para la coleccion entrante
        const rtaPosPassword = await postColeccionPassword(req.body.sesionToken.urlMongo,coleccion,_id,password);
        if(rtaPosPassword){
            res.status(200);
            let rtaReturn = await armaReturn(200,'password creado de forma exitosa','')
            return res.json(rtaReturn)            
        }
        res.status(500);
        let rtaReturn = await armaReturn(510,'no se pudo crear el nuevo password','')
        return res.json(rtaReturn)                    
    }catch(error){
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}

const coleccionPasswordPut = async (req = request,res = response) => {
    let restablecePassword = false
    let valores = {};
    try{
        const { currentPassword, newPassword } = req.body;
        restablecePassword = req.body.restablecePasswordMiddleware ?? false
        let coleccion = req.body.sesionToken.coleccion ;
        if (restablecePassword) {
            valores = await configuracionColores(req.body.sesionToken.estilos)
        }
        let _id =req.body.sesionToken._id;
        if(!coleccion){
            if (restablecePassword) {
                return  res.render('newPasswordColeccion',{inStatus:500,msj:'Error al verificar coleccion',
                codigo:req.body.codigo,
                ...valores
                });
            }
            res.status(400);
            let rtaReturn = await armaReturn(400,'coleccion no enviada','')
            return res.json(rtaReturn)
            //res.status(400);
            //return res.json({inStatus:400,msg: 'coleccion no enviada'});
        }
        if(!_id){
            if (restablecePassword) {
                return  res.render('newPasswordColeccion',{inStatus:500,msj:'Error al verificar id',
                codigo:req.body.codigo,
                ...valores
                });
            }
            res.status(400);
            let rtaReturn = await armaReturn(400,'_id no enviado','')
            return res.json(rtaReturn)
            //res.status(400);
            //return res.json({inStatus:400,msg: 'idColeccion no enviada'});
        }
        if(!currentPassword || currentPassword.length == 0 || !newPassword || newPassword.length == 0){
            if (restablecePassword) {
                return  res.render('newPasswordColeccion',{inStatus:500,msj:'Error al verificar contraseñas',
                codigo:req.body.codigo,
                ...valores
                });
            }
            res.status(400);
            let rtaReturn = await armaReturn(400,'password no enviado','')
            return res.json(rtaReturn)
            //res.status(400);
            //return res.json({inStatus:400,msg: 'password no enviado'});
        }        
         // analiza data entrante para la coleccion entrante
        const rtaPosPassword = await putColeccionPassword(req.body.sesionToken.urlMongo,coleccion,_id,currentPassword, newPassword, restablecePassword);
        if(rtaPosPassword){
            if(rtaPosPassword == "utilizado" || rtaPosPassword == "noCoinciden"){
                const msj = rtaPosPassword == 'utilizado' ? 'no puede volver a reutilizar un password, cree un password distinto a los utilizados anteriormente' : 'el password actual no coincide con el enviado'
                if (restablecePassword) {
                    return  res.render('newPasswordColeccion',{inStatus:500,msj:msj,
                    codigo:req.body.codigo,
                    ...valores
                    });
                }
                res.status(400);
                let rtaReturn = await armaReturn(450,msj,'')
                return res.json(rtaReturn)
            }
            if (restablecePassword) {
                // vista de ok
                return  res.render('passwordRestablecida',{inStatus:0,msj:'',
                ...valores
                });
            }
            res.status(200);
            let rtaReturn = await armaReturn(200,'password creado de forma exitosa','')
            return res.json(rtaReturn)            
        }
        if (restablecePassword) {
            return  res.render('newPasswordColeccion',{inStatus:500,msj:'No se pudo crear el nuevo password',
            codigo:req.body.codigo,
            ...valores
            });
        }
        res.status(500);
        let rtaReturn = await armaReturn(510,'no se pudo crear el nuevo password','')
        return res.json(rtaReturn)                    
    }catch(error){
        if (restablecePassword) {
            return  res.render('newPasswordColeccion',{inStatus:500,msj:'error interno en el servidor',
            codigo:req.body.codigo,
            ...valores
            });
        }
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}

const recuperaPasswordPost = async (req = request,res = response) => {
    try {
        // Obtiene el id y la coleccion a la cual pertenece el id
        const { _id, coleccion  } = req.body;

        const usuario = await getColeccion(coleccion,_id,req.body.sesionToken.urlMongo);
        if(!usuario || usuario.length == 0){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno generar proceso de validación','')
            return res.json(rtaReturn)
        }

        // Obtiene el ultimo password utilizado
        const passwordUsuario = await getUltimoPassword(req.body.sesionToken.urlMongo, coleccion, _id);
        if(!passwordUsuario || !passwordUsuario.password){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno generar proceso de validación','')
            return res.json(rtaReturn)
        }

        // Crea un token que contenga el _id, coleccion del usuario, el idAppCliente y la fecha de creacion del ultimo password
        const token = await generarToken({ _id, coleccion, clientId: req.body.sesionToken.idAppCliente, creadoEl:passwordUsuario.creadoEl }, '5m');
        if (!token) {
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno generar proceso de validación','')
            return res.json(rtaReturn)
        }

        // Crea el link para enviar el email
        const link = `${process.env.URLCiudadanoDigital}/api/coleccionPassword/${token}`;

        // Mandar el email con el link
        const enviaLink = await enviaLinkCorreo(usuario[0].data.email,link,usuario[0].data.nombre, 'recuperaPassword');
        if(!enviaLink){
            res.status(500);
            let rtaReturn = await armaReturn(510,'error interno al enviar el link de validación','')
            return res.json(rtaReturn)
        }

        res.status(200);
        let rtaReturn = await armaReturn(200,'ok','')
        return res.json(rtaReturn)            

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}

const recuperaPasswordGet = async (req = request,res = response) => {
    try {
        // Renderiza la pagina para cambiar el password
        const { codigo } = req.params
        let estilos = await configuracionColores(req.body.sesionToken.estilos);

        return res.render('newPasswordColeccion', {inStatus:0,msj:'',codigo:codigo,...estilos});

    } catch (error) {
        res.status(500);
        let rtaReturn = await armaReturn(500,'error interno en el servidor','')
        return res.json(rtaReturn)
    }
}

module.exports = {
    coleccionPasswordPost,
    coleccionPasswordPut,
    recuperaPasswordPost,
    recuperaPasswordGet
}