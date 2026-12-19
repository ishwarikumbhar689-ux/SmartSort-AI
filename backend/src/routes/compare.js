const express = require('express');
const { compare, followup } = require('../controllers/compareController');

const router = express.Router();

router.post('/', compare);
router.post('/followup', followup);

module.exports = router;