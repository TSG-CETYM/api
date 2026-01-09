const io = require("socket.io-client")


class SocketConexion{
    constructor() {
      // Verificar si ya existe una instancia
      if (SocketConexion.instance) return SocketConexion.instance;
      SocketConexion.instance = this;
      this.socket = io(process.env.URLCiudadanoDigitalSocket,{
        transports: ['websocket', 'polling'],
      });
      this.configuraEscuchas();
      return this;
    }
  
    getSocket() {
        return this.socket;
    }

    configuraEscuchas() {

        // Configura las escuchas del socket
        this.socket.on("connect_error", (error) => {
            //console.error("Error al conectar el socket: ", error);
        })



        this.socket.on("connect", () => {
            console.log("Socket conectado.");
        });

    }

    
    notificaColeccionV1(tipo,coleccion, id, idColeccion = '') {
        try {
            switch (tipo) {
                case "notifica":
                    const coleccionMayuscula = coleccion.charAt(0).toUpperCase() + coleccion.slice(1)
                    this.socket.emit("notifica",{
                        'id' :id,
                        [`id${coleccionMayuscula}`]: idColeccion,
                        coleccion
                    });
                    break; 
                case "solicitud":
                        this.socket.emit("solicitud",{
                            'id' :id,
                            resultado :coleccion
                        });
                        break; 
                default:
                    break;
            }
            return     
        } catch (error) {
            return
        }
    }

    /**
     * Notifica a un canal de colección
     * @param {String} coleccion Nombre de la colección (canal)
     * @param {Object<string, any>} esquema  Esquema de datos a enviar al canal
     */
    notificaACanalColeccion(coleccion, esquema){
        if (coleccion && esquema){
            this.socket.emit("notificaCanalColeccion",{
                coleccion,
                esquema
            });
        }
    }

    pushSocket(listaIdsSocket,cabecera,cuerpo) {
        try {
            for (let i = 0; i < listaIdsSocket.length; i++){
                this.socket.emit("notificacionesSocket",{'canal':listaIdsSocket[i],'cabecera' :cabecera,'cuerpo': cuerpo});
            }
            return     
        } catch (error) {
            return
        }
    }
  
}

module.exports = {
    SocketConexion: new SocketConexion()
}