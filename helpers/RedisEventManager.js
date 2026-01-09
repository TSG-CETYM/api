

/*
* Clase encargada de gestionar los eventos de Redis
*/
class RedisEventManager {
    constructor(redisClient) {
        if (RedisEventManager.instance) return RedisEventManager.instance
        RedisEventManager.instance = this;

        this.redisClient = redisClient;
        
        // Administra los canales que se deben suscribir y sus manejadores de eventos cuando se recibe un mensaje
        this.channelHandlers = {
        };
        
        
        // Funcion encargada de suscribirse a los canales
        this.subscribeToChannels();
        

        return this;
    }

    // Funcion encargada de suscribirse a los canales
    async subscribeToChannels() {
        // Itera los canales y se suscribe a cada uno, asignando el manejador de eventos correspondiente a cada canal en su escucha
        for (const channel in this.channelHandlers) {
            try {
                await this.redisClient.subscribe(channel, (message) => {
                    this.channelHandlers[channel](message);
                });    
            } catch (error) {
                console.error(`Error al suscribirse al canal ${channel}: ${error}`);
            }
        }
    }

}

module.exports = {RedisEventManager};
