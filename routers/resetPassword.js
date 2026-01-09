const { Router } = require('express');
const router = Router();

const {
  resetPassword,
  verificaCodigoPassword,
  newPassword
} = require('../controllers/resetPassword');

router.post('/resetPassword', resetPassword);
router.post('/verificaCodigoPassword', verificaCodigoPassword);
router.post('/newPassword', newPassword);

module.exports = router;
