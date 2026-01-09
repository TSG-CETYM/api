const { Router } = require('express');
const {validaToken} = require('../middlewares/validacionToken');
const { generaRuta } = require('../controllers/generaRuta');
const router = Router();


router.post('/',[validaToken],generaRuta ); //ruta para generar una ruta entre punto A y punto B


module.exports = router;