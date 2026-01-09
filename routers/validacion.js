const { Router } = require('express');
const { validacionStart, validacionDNI, validacionRostros } = require('../controllers/validacion');
const {validaToken} = require('../middlewares/validacionToken');

const router = Router();

// Ruta para la operación OCR (DNI)
router.post('/start',[validaToken],validacionStart ); 
router.post('/dni',[validaToken],validacionDNI ); 
router.post('/rostros',[validaToken],validacionRostros );



module.exports = router;