const { Router } = require('express');
const { validaToken, validaTokenPassword, validaRestablecePassword } = require('../middlewares/validacionToken');
const { coleccionPasswordPut, coleccionPasswordPost, recuperaPasswordPost, recuperaPasswordGet } = require('../controllers/coleccionPassword');
const router = Router();


router.post('/',[validaToken], coleccionPasswordPost );

router.put('/',[validaToken], coleccionPasswordPut );

// Ruta que recibe el usuario para recuperar contraseña
router.post('/recupera', [validaToken], recuperaPasswordPost );

// Ruta que renderiza la vista de restablecer contraseña
router.get('/:codigo', [validaTokenPassword], recuperaPasswordGet );

// Ruta que recibe el nuevo password
router.post('/restablece', [ validaTokenPassword, validaRestablecePassword ], coleccionPasswordPut );


module.exports = router;