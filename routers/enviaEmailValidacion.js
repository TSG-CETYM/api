const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { enviaEmailValidacion } = require('../controllers/enviaEmailValidacion');

router.post('/', [validaToken], enviaEmailValidacion);

module.exports = router;
