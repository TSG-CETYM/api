const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const {
  registraNuevasActividades,
  registroUsuario,
  generaReporteNuevosContribuyentesATM
} = require('../controllers/registroUsuario');

router.post('/registraNuevasActividades', [validaToken], registraNuevasActividades);
router.post('/registro', [validaToken], registroUsuario);
router.post('/informeNuevoContribuyente', [validaToken], generaReporteNuevosContribuyentesATM);

module.exports = router;
