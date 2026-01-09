const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const {
  creaCertificadoPP,
  creaCertificadoA
} = require('../controllers/creaCertificados');

router.post('/certificadoProduccionPrimaria', [validaToken], creaCertificadoPP);
router.post('/certificadoA', [validaToken], creaCertificadoA);

module.exports = router;
