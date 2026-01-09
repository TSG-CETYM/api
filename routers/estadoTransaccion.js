const { Router } = require('express');
const {validaToken} = require('../middlewares/validacionToken');
const {estadoTransaccion} = require('../controllers/estadoTransaccion');
const router = Router();


router.post('/',[validaToken],estadoTransaccion );


module.exports = router;