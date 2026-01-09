const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const {
  totalizadorController,
  creaInformeCertAController,
  creaInformeTotalizadoresController,
  creaInformeRegistroPesajesController
} = require('../controllers/totalizador');

router.post('/getTotalizadores', [validaToken], totalizadorController);
router.post('/informeCertificadosA', [validaToken], creaInformeCertAController);
router.post('/informeTotalizadores', [validaToken], creaInformeTotalizadoresController);
router.post('/informeRegistroPesaje', [validaToken], creaInformeRegistroPesajesController);

module.exports = router;
