const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const {
  getEstadisticasTotalYPrecio,
  macroViewController
} = require('../controllers/transaccionesAgrupadas');

router.post('/estadisticasGenerales', [validaToken], getEstadisticasTotalYPrecio);
router.post('/transacciones/macro', [validaToken], macroViewController);

module.exports = router;
