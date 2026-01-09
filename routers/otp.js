const { Router } = require('express');
const {validaToken} = require('../middlewares/validacionToken');
const router = Router();
const {otpPost,otpValida} = require('../controllers/otp');


router.post('/genera', [validaToken] , otpPost ); 
router.post('/valida', [validaToken] , otpValida ); 

module.exports = router;