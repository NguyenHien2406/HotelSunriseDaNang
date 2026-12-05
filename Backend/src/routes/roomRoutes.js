const express = require('express');
const router = express.Router();
const roomController = require('../controllers/roomController');
const verifyToken = require('../middleware/authMiddleware');

router.get('/', verifyToken, roomController.getAllRooms);
router.post('/', verifyToken, roomController.createRoom);
router.put('/:id', verifyToken, roomController.updateRoom);
router.delete('/:id', verifyToken, roomController.deleteRoom);

module.exports = router;