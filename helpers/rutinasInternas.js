const { notificacionesGet,procesaNotificacion, limpiaSesions, limpiaCodigoAutorizacion,
     limpiaSolicitudes} = require("../dataBase/rutinasInternas");


let checkProcesos = {
    notificaciones: false,
}

const notificacionesRutina  = async () => {
    if (checkProcesos.notificaciones == false) {
        checkProcesos.notificaciones = true
        try {
            const resultado = await notificacionesGet();
            if(resultado){
                for (const notificacion of resultado) {
                    await procesaNotificacion(notificacion)
                }
            }
            checkProcesos.notificaciones = false
            return 
        } catch (error) {
            checkProcesos.notificaciones = false
            return ;
        }   
    }
    return ;
}



const limpiaSesionRutina  = async () => {
    limpiaSesions();
   return ;
}

const limpiaCodigoAutorizacionRutina  = async () => {
    limpiaCodigoAutorizacion();
   return ;
}


const limpiaSolicitudesRutina  = async () => {
    limpiaSolicitudes();
   return ;
}







module.exports = {
    notificacionesRutina,
    limpiaSesionRutina,
    limpiaCodigoAutorizacionRutina,
    limpiaSolicitudesRutina,
}