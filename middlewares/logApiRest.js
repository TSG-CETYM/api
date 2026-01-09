// middlewares/logApiRest.js
const { publishEvent, incDailyMetric } = require('../helpers/logger');
const { redisClient } = require('../helpers/redis');
const pub = redisClient.getPubClient();
const WINDOW_S      = 5*60;   // 5 min
const ALERT_THRESH  = 10;
const COOLDOWN_S    = 15*60;   // 15 min
const SLOW_MS       = 1500;    // umbral de “lento”

const logApi = (req, res, next) => {
  const t0 = process.hrtime.bigint();
  let bodySent;

  ['json','send','end'].forEach(m =>
    res[m] = new Proxy(res[m], {
      apply: (orig, ctx, args) => {
        if (bodySent === undefined) bodySent = args[0];
        return Reflect.apply(orig, ctx, args);
      }
    })
  );

  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0)/1e6;
    const route  = `${req.baseUrl}${req.path}`;
    const status = res.statusCode;

    // ───────── Métricas diarias ──────────
    incDailyMetric(route, status);

    // ───────── Latencias lentas (status 200) ──────────
    if (status === 200 && ms > SLOW_MS) {
      publishEvent('slowRequests', { ts:Date.now(), route, ms, ip:req.ip });
    }

    // ───────── Errores ≠ 200 ──────────
    if (status !== 200 && status !== 404) {
      const keyErr = `errors:${route}:${status}`;

      /* 1️⃣  Guardamos detalle en lista (máx 100) */
      const detalle = {
        ts : new Date().toISOString(),
        ip : req.ip,
        ms : ms.toFixed(1),
        method: req.method,
        reqBody: req.body,
        resBody: (typeof bodySent === 'string' ? bodySent.slice(0,1000) : bodySent)
      };
      pub.multi()
        .lpush(`${keyErr}:details`, JSON.stringify(detalle))
        .ltrim(`${keyErr}:details`, 0, 99)
        .incr(keyErr)                           // contador ventana
        .expire(keyErr, WINDOW_S)               // TTL ventana
        .exec();

      /* 2️⃣  Publicamos evento para el worker de alertas */
      publishEvent('apiErrors', { route, status });
    }

    // ───────── 404 especiales para “/undefined/…” ──────────
    if (status === 404) {
      const ipKey = `404:${req.ip}`;
      pub.multi()
        .incr(ipKey)
        .expire(ipKey, WINDOW_S)
        .exec();      // 1 h
      publishEvent('ip404', { ip:req.ip, path:route });
    }
  });

  next();
};

module.exports = { logApi };
