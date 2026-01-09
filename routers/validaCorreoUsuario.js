const { Router } = require('express');
const { validaTokenLink } = require('../middlewares/validacionToken');
const router = Router();

const { validaCorreoUsuario } = require('../controllers/validaCorreoUsuario');

router.get('/', [validaTokenLink], validaCorreoUsuario);

module.exports = router;
