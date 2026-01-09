const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { getTrazabilidad } = require('../controllers/trazabilidad');

router.post('/', [validaToken], getTrazabilidad);

module.exports = router;
