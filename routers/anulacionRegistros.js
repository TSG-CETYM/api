const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { anulaRegistroController } = require('../controllers/anulacionRegistros');

router.post('/', [validaToken], anulaRegistroController);

module.exports = router;
