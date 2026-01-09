const { Router } = require('express');
const {validaToken} = require('../middlewares/validacionToken');
const { repositorPost } = require('../controllers/repositorio');
const router = Router();


// Ruta para validar el DNI y la prueba de vida
router.post('/', [validaToken] , repositorPost); 


module.exports = router;