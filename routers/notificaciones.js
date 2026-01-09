const { Router } = require('express');
const {validaToken} = require('../middlewares/validacionToken');
const router = Router();
const {notificacionesPush} = require('../controllers/notificaciones');

router.post('/push', [validaToken] , notificacionesPush ); 

module.exports = router;