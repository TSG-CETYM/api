// helpers/logger.js
const { redisClient } = require('./redis');

// Cliente de escritura/lectura (pubClient)
const pub = redisClient.getPubClient();

/**
 * Publica un evento JSON en el canal indicado
 * (usamos el helper publish del wrapper, que ya envía por pubClient)
 */
function publishEvent(channel, payload) {
  redisClient.publish(channel, JSON.stringify(payload));
}

/**
 * Incrementa el contador diario de <ruta, status>
 * y asigna un TTL de 7 días a la clave.
 */
function incDailyMetric(route, status) {
  const dia = new Date().toISOString().slice(0, 10);
  const key = `metric:${dia}:${route}:${status}`;

  pub.incr(key);                       // contador +1
  pub.expire(key, 7 * 24 * 3600);      // TTL 7 días
}

module.exports = { publishEvent, incDailyMetric };
