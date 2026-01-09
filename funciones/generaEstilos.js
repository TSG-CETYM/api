exports.function = async  () =>{
    try {
        const estilos = {
            color: '#ff3b32',
            gris:0,
            urlImagen:"https://auth.cdmisiones.net.ar/publico/topimg.svg",
            urlImagenLogo: "https://auth.cdmisiones.net.ar/publico/logocdmisiones.png",
            urlImagenLogoNombre: "https://auth.cdmisiones.net.ar/publico/logo_white_new.png",
        }
        return {"error":false,"valor":estilos}
    } catch (error) {
        return {"error":true,"valor":""}
    }
    
}
