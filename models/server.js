const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const compression = require('compression');
const { redisClient } = require('../helpers/redis');
const { RedisEventManager } = require('../helpers/RedisEventManager');
const { validaTokenSinRefreshToken } = require('../middlewares/validacionToken');
const mongodb = require('../dataBase/conexionMongo');
const crypto = require('crypto');
const { logApi } = require('../middlewares/logApiRest');
const helmet = require('helmet');
const fetch = require('node-fetch');

// Importa rutinas internas
const {
  notificacionesRutina,
  limpiaCodigoAutorizacionRutina,
  limpiaSesionRutina,
  limpiaSolicitudesRutina,
  // Otros procesos si los requieres...
} = require("../helpers/rutinasInternas");

global.tokenATM = {
  token: null,
  expiresAt: null
};


// Configuración de encriptación (ejemplo con AES-256-CBC)
const algorithm = 'aes-256-cbc';
// Clave secreta, debe tener 32 bytes para AES-256
const key = crypto
  .createHash('sha256')
  .update(String('clave-secreta'))
  .digest('base64')
  .substr(0, 32);

function encrypt(text) {
  // Genera un IV (vector de inicialización) para cada encriptación
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(algorithm, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  // Retorna el IV y el texto encriptado concatenados, separados por dos puntos
  return iv.toString('hex') + ':' + encrypted;
}



class Server {

  constructor() {

    this.app = express();

    this.app.set('views', path.join(__dirname, 'views'))
    this.app.set('view engine', 'ejs');

    this.app.set('trust proxy', true);
    this.app.disable('x-powered-by');

    this.middleware();

    this.port = process.env.PORT;
    this.coleccion = '/api/coleccion';
    this.coleccionPassword = '/api/coleccionPassword';
    this.coleccionValidaDataLink = '/api/coleccionValidaDataLink';
    this.otp = '/api/otp';
    this.subeArchivo = '/api/subeArchivo';
    this.notificaciones = '/api/notificaciones';
    this.scope = '/api/scope'
    this.repositorio = '/api/repositorio';
    this.validacion = '/api/validacion';

    // Cetym

    this.agrupacionDinamica = '/api/agrupacionDinamica'; //agrupacionDinamic.js
    this.anulaRegistro = '/api/anulaRegistro'; // anulacionRegistros.js
    this.getLogs = '/api/getLogs'; // buscaLogs.js
    this.certificadoProduccionPrimaria = '/api/certificadoProduccionPrimaria'; // creaCertificados
    this.certificadoA = '/api/certificadoA'; // creaCertificados
    this.eliminaUsuario = '/api/eliminaUsuario'; // eliminaUsuario.js
    this.enviaEmailValidacion = '/api/enviaEmailValidacion'; // enviaEmailValidacion
    this.firmaPDF = '/api/firmaPDF'; // firmaPDF.js
    // historialAuditoria.js
    this.getAuditorias = '/api/getAuditorias';
    this.auditoria = '/api/auditoria';
    this.respuestaAuditoria = '/api/respuestaAuditoria';
    this.cancelaAuditoria = '/api/cancelaAuditoria';
    this.generaReporteAuditoria = '/api/generaReporteAuditoria';
    this.reporteAuditoria = '/api/reporteAuditoria';
    this.asignaAuditoria = '/api/asignaAuditoria';
    // liquidacion.js
    this.liquidacion = '/api/liquidacion';
    this.revierteLiquidacion = '/api/revierteLiquidacion';
    // registroUsuario.js
    this.registraNuevasActividades = '/api/registraNuevasActividades';
    this.registro = '/api/registro';
    this.informeNuevoContribuyente = '/api/informeNuevoContribuyente';
    // resetPassword.js
    this.resetPassword = '/api/resetPassword';
    this.verificaCodigoPassword = '/api/verificaCodigoPassword';
    this.newPassword = '/api/newPassword';
    this.revierteTransaccionYerba = '/api/revierteTransaccionYerba'; //revierteTransaccionYerba.js
    // totalizador.js
    this.getTotalizadores = '/api/getTotalizadores';
    this.informeCertificadosA = '/api/informeCertificadosA';
    this.informeTotalizadores = '/api/informeTotalizadores';
    this.informeRegistroPesaje = '/api/informeRegistroPesaje';
    // transaccionesAgrupadas.js
    this.estadisticasGenerales = '/api/estadisticasGenerales';
    this.transaccionesMacro = '/api/transacciones/macro';
    this.trazabilidad = '/api/trazabilidad';// trazabilidad.js
    this.validaCorreoUsuario = '/validaCorreoUsuario'; // validaCorreoUsuario.js  GET

    // Carga de rutas fijas
    this.registrarRutasEstaticas();

    this.configuraEscuhaEventosRedis()
  }



  middleware() {
    // Inicializa res.locals.erroresCapturador en cada request
    this.app.use((req, res, next) => {
      res.locals.erroresCapturador = [];
      next();
    });


    //    this.app.use(helmet()); // Aplica todas las protecciones seguras recomendadas

    //this.app.use(cors());
    const allowedOrigins = [
      'https://app.cetym.ar',
      'https://app.test.cetym.ar',
      'https://admin.cetym.ar',
      'https://admin.test.cetym.ar',
      'https://miapp.cetym.ar',
      'http://localhost:8001',
      'http://localhost:9001'
    ];

    const corsOptionsDelegate = function (req, callback) {
      const origin = req.header('Origin');

      let corsOptions = {
        origin: false // Bloquea por defecto
      };

      if (allowedOrigins.includes(origin)) {
        corsOptions = {
          origin: origin,
          credentials: true,
          methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization', 'signature', 'token']
        };
      }

      callback(null, corsOptions);
    };

    this.app.use(cors(corsOptionsDelegate));


    this.app.use(compression())
    // this.app.use(helmet.hsts({ maxAge: 31536000 })); // HSTS 1 año
    // this.app.use(helmet.hidePoweredBy()); // Oculta cabecera X-Powered-By        
    this.app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
    this.app.use(bodyParser.json({ limit: '10mb' }));
    this.app.use(logApi);

    // this.app.use((req, res, next) => {
    //   // Guarda la referencia original de res.json
    //   const originalJson = res.json;

    //   // Sobrescribe res.json
    //   res.json = function (data) {
    //     // Aquí puedes agregar el log
    //     // Llama a la implementación original de res.json
    //     originalJson.call(this, data);
    //   };

    //   next();
    // });
  }


  registrarRutasEstaticas() {
    this.app.use(this.coleccion, require('../routers/coleccion'))
    this.app.use(this.coleccionPassword, require('../routers/coleccionPassword'))
    this.app.use(this.coleccionValidaDataLink, require('../routers/coleccionValidaDataLink'))
    this.app.use(this.otp, require('../routers/otp'))
    this.app.use(this.subeArchivo, require('../routers/subeArchivo'))
    this.app.use(this.notificaciones, require('../routers/notificaciones'))
    this.app.use(this.scope, require('../routers/scope'))
    this.app.use(this.repositorio, require('../routers/repositorio'))
    this.app.use(this.validacion, require('../routers/validacion'))

    // Rutas estáticas con múltiples endpoints
    this.app.use('/api', require('../routers/historialAuditoria'))
    this.app.use('/api', require('../routers/liquidacion'))
    this.app.use('/api', require('../routers/registroUsuario'))
    this.app.use('/api', require('../routers/resetPassword'))
    this.app.use('/api', require('../routers/totalizador'))
    this.app.use('/api', require('../routers/transaccionesAgrupadas'))
    this.app.use('/api', require('../routers/creaCertificados'))

    // Rutas estáticas individuales
    this.app.use(this.agrupacionDinamica, require('../routers/agrupacionDinamic'))
    this.app.use(this.anulaRegistro, require('../routers/anulacionRegistros'))
    this.app.use(this.getLogs, require('../routers/buscaLogs'))
    this.app.use(this.eliminaUsuario, require('../routers/eliminaUsuario'))
    this.app.use(this.enviaEmailValidacion, require('../routers/enviaEmailValidacion'))
    this.app.use(this.firmaPDF, require('../routers/firmaPDF'))
    this.app.use(this.revierteTransaccionYerba, require('../routers/revierteTransaccionYerba'))
    this.app.use(this.trazabilidad, require('../routers/trazabilidad'))
    this.app.use(this.validaCorreoUsuario, require('../routers/validaCorreoUsuario'))

    // Archivos estáticos para acceso público y privado
    this.app.use("/publico", express.static(`${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/publico`));
    this.app.use("/privado", [validaTokenSinRefreshToken], express.static(`${process.env.BASE_PATH_PUBLICO_Y_PRIVADO}/privado`));
    //this.app.use("/publico", express.static(path.join('/mnt/nodejs', 'publico')));
    //this.app.use("/privado", [validaTokenSinRefreshToken], express.static(path.join('/mnt/nodejs', 'privado')));
  }


  async registrarRutasDinamicas() {
    try {
      // Inicializa la conexión a MongoDB (ajusta según tu implementación)
      let db = await new mongodb.MongoConexion().initDb(process.env.MONGODB);
      const resultado = await db.collection('rutasDinamicas').find({ 'estado': 'A' });
      const resultadoArray = await resultado.toArray();

      const { Router } = require('express');
      const router = Router();

      if (resultadoArray.length > 0) {
        resultadoArray.forEach((rutaConfig) => {
          try {
            // Usa el router en la aplicación una vez que se han registrado todas las rutas
            const method = rutaConfig.data.verbo.toLowerCase(); // Ejemplo: 'post'
            // Requerir el módulo de la función
            const functionModule = require(`../controllers/${rutaConfig.data.funcion}`);
            const handlerFunction = functionModule[rutaConfig.data.funcionNombre];

            // Inicializa el array de middlewares para cada ruta
            let middlewareFunc = [];

            // Procesa los middlewares configurados para la ruta
            for (let i = 0; i < rutaConfig.data.funcionIntermedia.length; i++) {
              // Se asume que cada middleware es una cadena que se puede dividir en dos partes
              let middleware = rutaConfig.data.funcionIntermedia[i].split(',');
              const middlewareJS = require(`../middlewares/${middleware[0]}`);
              const middlewareFunction = middlewareJS[middleware[1]];
              if (middlewareFunction) {
                middlewareFunc.push(middlewareFunction);
              }
            }
            router[method](rutaConfig.data.ruta, middlewareFunc, handlerFunction);
            this.app.use(router);
          } catch (error) {
            console.log(`Error al registrar la ruta dinámica ${rutaConfig.data.ruta}:`, error);

          }
        });
        // Verifica que handlerFunction sea realmente una función
      }
    } catch (error) {
      console.error(error);
    }
  }


  // Método que inicializa todas las rutas (estáticas y dinámicas)
  async iniciarRutas() {
    // Las rutas fijas ya se registraron en el constructor mediante registrarRutasEstaticas()
    //await this.registrarRutasDinamicas();
  }



  configuraEscuhaEventosRedis() {
    // Inicializa el listener de eventos de redis
    new RedisEventManager(redisClient)
  }


  async cargarContextoApi() {
    try {
      const response = await fetch(`https://eco.cetym.ar/quien-soy`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      global.entornoSistema = data;
      console.log('🧠 Contexto del sistema cargado:', global.entornoSistema);
    } catch (error) {
      console.error('❌ Error al obtener el contexto del sistema (/quien-soy):', error.message);
      global.entornoSistema = {};
    }
  }

  async listen() {

    await this.cargarContextoApi();

    // Inicializa rutas dinámicas antes de arrancar el servidor
    await this.iniciarRutas();

    this.app.listen(this.port, () => {
      console.log('Servidor corriendo en puerto', this.port);
      setInterval(notificacionesRutina, 20000);
      setInterval(limpiaSolicitudesRutina, 900000);
      setInterval(limpiaSesionRutina, 900000);
      setInterval(limpiaCodigoAutorizacionRutina, 900000);
    });
  }
}

module.exports = Server;