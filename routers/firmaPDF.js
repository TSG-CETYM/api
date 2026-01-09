const { Router } = require('express');
const router = Router();

const { firmaPDF } = require('../controllers/firmaPDF');

router.post('/', firmaPDF);

module.exports = router;
