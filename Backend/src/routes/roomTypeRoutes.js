const express = require('express');
const router = express.Router();
const roomTypeController = require('../controllers/roomTypeController');
const verifyToken = require('../middleware/authMiddleware');

router.get('/', roomTypeController.getAllRoomTypes);
router.post('/', verifyToken, roomTypeController.createRoomType);
router.put('/:id', verifyToken, roomTypeController.updateRoomType);
router.delete('/:id', verifyToken, roomTypeController.deleteRoomType);

module.exports = router;