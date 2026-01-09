const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { buscaLogController } = require('../controllers/buscaLogs');

router.post('/', [validaToken], buscaLogController);

module.exports = router;
