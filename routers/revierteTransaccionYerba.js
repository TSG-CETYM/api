const { Router } = require('express');
const { validaToken } = require('../middlewares/validacionToken');
const router = Router();

const { revierteTransaccionYerba } = require('../controllers/revierteTransaccionYerba');

router.post('/', [validaToken], revierteTransaccionYerba);

module.exports = router;
