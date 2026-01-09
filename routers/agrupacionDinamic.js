const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { agrupacionDinamica } = require('../controllers/agrupacionDinamic');

router.post('/', [validaToken], agrupacionDinamica);

module.exports = router;
