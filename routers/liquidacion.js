const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const {
  liquidacionesController,
  revierteLiquidacionesController
} = require('../controllers/liquidacion');

router.post('/liquidacion', [validaToken], liquidacionesController);
router.post('/revierteLiquidacion', [validaToken], revierteLiquidacionesController);

module.exports = router;
