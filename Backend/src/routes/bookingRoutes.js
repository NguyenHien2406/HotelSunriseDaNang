const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');
const verifyToken = require('../middleware/authMiddleware');
const requireAdmin = require('../middleware/adminMiddleware');

// Các route này bắt buộc phải đăng nhập mới được gọi (dùng verifyToken)
router.get('/', verifyToken, bookingController.getUserBookings);
router.post('/', verifyToken, bookingController.createBooking);
router.put('/:id/cancel', verifyToken, bookingController.cancelBooking);
router.get('/admin', verifyToken, requireAdmin, bookingController.getAdminBookings);
router.get('/admin/:id', verifyToken, requireAdmin, bookingController.getAdminBookingDetail);
router.get('/:id', verifyToken, bookingController.getUserBookingDetail);
router.patch('/admin/:id/confirm', verifyToken, requireAdmin, bookingController.confirmAdminBooking);
router.patch('/admin/:id/cancel', verifyToken, requireAdmin, bookingController.cancelAdminBooking);

module.exports = router;
