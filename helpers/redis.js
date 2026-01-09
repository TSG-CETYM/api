const { Redis } = require('ioredis');

/**
 * Clase para manejar la conexión a Redis
*/
class RedisClient {
  constructor() {
    if (RedisClient.instance) return RedisClient.instance;

    this.pubClient = null;
    this.subClient = null;
    this.subscribedChannels = new Map();

    this.configureRedis();

    RedisClient.instance = this;
    return this;
  }

  // Configurar la conexión a Redis
  async configureRedis() {
    if (this.pubClient && this.subClient) return;   // ya configurado

    this.pubClient = new Redis({
      host: process.env.SERVIDOR_REDIS,
      port: process.env.SERVIDOR_REDIS_PORT,
      retryStrategy: times => Math.min(times * 50, 3000)
    });

    this.subClient = this.pubClient.duplicate();

    this.pubClient.on('error',  err => console.error('Redis Pub Error', err));
    this.pubClient.on('connect',()  => console.log('Connected to Redis (pub)'));
    this.subClient.on('error',  err => console.error('Redis Sub Error', err));
    this.subClient.on('connect',()  => console.log('Connected to Redis (sub)'));
  }

  /*────────────────────── NUEVOS GETTERS ──────────────────────*/
  getPubClient() {            // 👈 NUEVO
    if (!this.pubClient) throw new Error('Redis aún no inicializado');
    return this.pubClient;
  }

  getSubClient() {            // 👈 NUEVO
    if (!this.subClient) throw new Error('Redis aún no inicializado');
    return this.subClient;
  }
  /*────────────────────────────────────────────────────────────*/

  // Publicar un mensaje en un canal
  async publish(channel, message) {
    if (!this.pubClient) {
      await this.configureRedis();
    }
    this.pubClient.publish(channel, message);
  }

  /**
   * Suscribirse a un canal con lógica de reintento
   */
  async subscribe(channel, callback, maxRetries = 3) {
    if (!this.subClient) {
      await this.configureRedis();
    }

    let attempts = 0;

    // Función recursiva para intentar suscribirse al canal
    const trySubscribe = async (resolve, reject) => {
      
      if (this.subscribedChannels.has(channel)) {
        return resolve(`Already subscribed to ${channel}`);
      }
      
      this.subClient.subscribe(channel, (err) => {
        if (err) {
          // Si falla, intentar de nuevo con un retardo exponencial
          if (attempts < maxRetries) {
            attempts++;
            setTimeout(() => trySubscribe(resolve, reject), Math.min(attempts * 1000, 5000));
          } else {
            reject(new Error(`Failed to subscribe to ${channel} after ${maxRetries} attempts`));
          }
        } else {
          console.log(`Subscribed to ${channel}`);
          this.subscribedChannels.set(channel, callback);
          this.subClient.on('message', (chan, msg) => {
            if (chan === channel) {
              callback(msg);
            }
          });
          resolve(`Subscribed to ${channel}`);
        }
      });
    };

    return new Promise((resolve, reject) => {
      trySubscribe(resolve, reject);
    });
  }

}

module.exports = { redisClient: new RedisClient() };

