const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { eliminaUsuarioController } = require('../controllers/eliminaUsuario');

router.post('/', [validaToken], eliminaUsuarioController);

module.exports = router;
