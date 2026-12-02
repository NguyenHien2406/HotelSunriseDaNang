const pool = require('../config/database'); // Hoặc '../config/db' tùy tên file cấu hình của bạn

const RESERVING_STATUSES = ['pending', 'confirmed', 'paid', 'checked_in'];

async function addStatusHistory(connection, bookingId, status, note, changedBy) {
    await connection.execute(
        'INSERT INTO booking_status_history (booking_id, status, note, changed_by, changed_at) VALUES (?, ?, ?, ?, NOW())',
        [bookingId, status, note || null, changedBy || null]
    );
}

async function releaseConnection(connection, rollback = false) {
    if (!connection) return;
    if (rollback) {
        try { await connection.rollback(); } catch (_) {}
    }
    connection.release();
}

// 1. LẤY DANH SÁCH ĐẶT PHÒNG CỦA USER ĐANG ĐĂNG NHẬP
exports.getUserBookings = async (req, res) => {
    try {
        const userId = req.user.user_id; // Lấy từ token đã qua middleware

        const [bookings] = await pool.execute(
            `SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC`,
            [userId]
        );

        res.json({ success: true, data: bookings });
    } catch (error) {
        console.error("Lỗi lấy danh sách đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

// 2. TẠO ĐƠN ĐẶT PHÒNG MỚI
exports.createBooking = async (req, res) => {
    let connection;
    let transactionOpen = false;
    try {
        const userId = req.user.user_id;
        const { roomName, checkIn, checkOut, adults, children, rooms, totalPrice, image, note } = req.body || {};
        const room = typeof roomName === 'string' ? roomName.trim() : '';
        const roomCount = Number(rooms || 1);
        const amount = Number(totalPrice);
        if (!room || !checkIn || !checkOut || checkOut <= checkIn || !Number.isInteger(roomCount) || roomCount < 1 || !Number.isFinite(amount) || amount <= 0) {
            return res.status(400).json({ message: 'Thông tin phòng, ngày lưu trú hoặc tổng tiền không hợp lệ.' });
        }
        if (note != null && typeof note !== 'string') {
            return res.status(400).json({ message: 'Ghi chú không hợp lệ.' });
        }
        if (typeof note === 'string' && note.length > 1000) {
            return res.status(400).json({ message: 'Ghi chú không được vượt quá 1000 ký tự.' });
        }

        // Tạo mã đặt phòng ngẫu nhiên
        const bookingCode = "SR-" + Math.floor(100000 + Math.random() * 900000);
        const guestCount = Number(adults || 2) + Number(children || 0);
        connection = await pool.getConnection();
        await connection.beginTransaction();
        transactionOpen = true;

        const [conflicts] = await connection.execute(
            `SELECT booking_id FROM bookings
             WHERE room_name = ? AND booking_status IN (?, ?, ?, ?)
               AND check_in < ? AND check_out > ?
             FOR UPDATE`,
            [room, ...RESERVING_STATUSES, checkOut, checkIn]
        );
        if (conflicts.length) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({ message: 'Phòng đã có đơn đặt trùng khoảng ngày này. Vui lòng chọn ngày khác.' });
        }

        const [result] = await connection.execute(
            `INSERT INTO bookings
             (booking_code, user_id, room_name, check_in, check_out, guest_count, rooms_count,
              total_amount, image_url, customer_note, booking_status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NOW())`,
            [
                bookingCode, userId, room, checkIn, checkOut, guestCount, roomCount, amount,
                image || 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=400&auto=format&fit=crop',
                typeof note === 'string' ? note.trim() || null : null
            ]
        );
        await addStatusHistory(connection, result.insertId, 'pending', 'Khách gửi yêu cầu đặt phòng.', userId);
        await connection.commit();
        transactionOpen = false;
        connection.release();

        return res.status(201).json({
            success: true, 
            message: "Đặt phòng thành công!", 
            bookingId: result.insertId,
            bookingCode 
        });

    } catch (error) {
        if (connection) await releaseConnection(connection, transactionOpen);
        console.error("Lỗi tạo đơn đặt phòng:", error);
        return res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

// Danh sách đơn dành riêng cho quản trị viên, có thể lọc theo trạng thái và thông tin khách.
exports.getAdminBookings = async (req, res) => {
    try {
        const { status = '', search = '' } = req.query;
        const validStatuses = new Set(['pending', 'confirmed', 'paid', 'completed', 'cancelled', 'checked_in', 'checked_out']);
        if (status && !validStatuses.has(status)) {
            return res.status(400).json({ message: 'Trạng thái lọc không hợp lệ.' });
        }

        const conditions = [];
        const params = [];
        if (status) {
            conditions.push('b.booking_status = ?');
            params.push(status);
        }
        const term = String(search).trim();
        if (term) {
            const pattern = `%${term}%`;
            conditions.push('(b.booking_code LIKE ? OR u.full_name LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)');
            params.push(pattern, pattern, pattern, pattern);
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const [bookings] = await pool.execute(
            `SELECT b.booking_id, b.booking_code, b.user_id, b.room_name, b.check_in, b.check_out,
                    b.guest_count, b.rooms_count, b.total_amount, b.booking_status, b.created_at,
                    b.customer_note, b.cancellation_reason,
                    u.full_name AS customer_name, u.phone AS customer_phone, u.email AS customer_email
             FROM bookings b
             LEFT JOIN users u ON u.user_id = b.user_id
             ${where}
             ORDER BY b.created_at DESC, b.booking_id DESC`,
            params
        );
        return res.json({ success: true, data: bookings, count: bookings.length });
    } catch (error) {
        console.error('Lỗi lấy danh sách đơn đặt phòng quản trị:', error);
        return res.status(500).json({ message: 'Không thể tải danh sách đặt phòng.' });
    }
};

exports.getUserBookingDetail = async (req, res) => {
    try {
        const bookingKey = req.params.id;
        const [bookings] = await pool.execute(
            `SELECT * FROM bookings
             WHERE (booking_id = ? OR booking_code = ?) AND user_id = ?
             LIMIT 1`,
            [bookingKey, bookingKey, req.user.user_id]
        );
        if (!bookings.length) return res.status(404).json({ message: 'Không tìm thấy đơn đặt phòng.' });
        const [history] = await pool.execute(
            'SELECT status, note, changed_at FROM booking_status_history WHERE booking_id = ? ORDER BY changed_at, history_id',
            [bookings[0].booking_id]
        );
        return res.json({ success: true, data: { ...bookings[0], history } });
    } catch (error) {
        console.error('Lỗi lấy chi tiết đơn đặt phòng của khách:', error);
        return res.status(500).json({ message: 'Không thể tải chi tiết đơn đặt phòng.' });
    }
};

exports.getAdminBookingDetail = async (req, res) => {
    try {
        const bookingKey = req.params.id;
        const [bookings] = await pool.execute(
            `SELECT b.*, u.full_name AS customer_name, u.email AS customer_email, u.phone AS customer_phone
             FROM bookings b LEFT JOIN users u ON u.user_id = b.user_id
             WHERE b.booking_id = ? OR b.booking_code = ? LIMIT 1`,
            [bookingKey, bookingKey]
        );
        if (!bookings.length) return res.status(404).json({ message: 'Không tìm thấy đơn đặt phòng.' });
        const [history] = await pool.execute(
            `SELECT h.status, h.note, h.changed_at, h.changed_by, u.full_name AS changed_by_name
             FROM booking_status_history h LEFT JOIN users u ON u.user_id = h.changed_by
             WHERE h.booking_id = ? ORDER BY h.changed_at, h.history_id`,
            [bookings[0].booking_id]
        );
        return res.json({ success: true, data: { ...bookings[0], history } });
    } catch (error) {
        console.error('Lỗi lấy chi tiết đơn đặt phòng quản trị:', error);
        return res.status(500).json({ message: 'Không thể tải chi tiết đơn đặt phòng.' });
    }
};

exports.confirmAdminBooking = async (req, res) => {
    let connection;
    let transactionOpen = false;
    try {
        connection = await pool.getConnection();
        await connection.beginTransaction();
        transactionOpen = true;
        const [bookings] = await connection.execute(
            'SELECT * FROM bookings WHERE booking_id = ? FOR UPDATE',
            [req.params.id]
        );
        if (!bookings.length) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(404).json({ message: 'Không tìm thấy đơn đặt phòng.' });
        }
        const booking = bookings[0];
        if (booking.booking_status !== 'pending') {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({ message: 'Đơn đã được xử lý; không thể xác nhận lần nữa.' });
        }
        const [conflicts] = await connection.execute(
            `SELECT booking_id, booking_code FROM bookings
             WHERE room_name = ? AND booking_id <> ? AND booking_status IN (?, ?, ?, ?)
               AND check_in < ? AND check_out > ? FOR UPDATE`,
            [booking.room_name, booking.booking_id, ...RESERVING_STATUSES, booking.check_out, booking.check_in]
        );
        if (conflicts.length) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({
                message: `Phòng đã được giữ bởi đơn ${conflicts[0].booking_code || conflicts[0].booking_id} trong khoảng ngày này.`
            });
        }
        const [result] = await connection.execute(
            "UPDATE bookings SET booking_status = 'confirmed' WHERE booking_id = ? AND booking_status = 'pending'",
            [booking.booking_id]
        );
        if (!result.affectedRows) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({ message: 'Đơn đã được xử lý bởi thao tác khác.' });
        }
        await addStatusHistory(connection, booking.booking_id, 'confirmed', 'Quản trị viên xác nhận đơn.', req.user.user_id);
        await connection.commit();
        transactionOpen = false;
        connection.release();
        return res.json({ success: true, message: 'Đã xác nhận đơn đặt phòng.' });
    } catch (error) {
        if (connection) await releaseConnection(connection, transactionOpen);
        console.error('Lỗi xác nhận đơn đặt phòng:', error);
        return res.status(500).json({ message: 'Không thể xác nhận đơn đặt phòng.' });
    }
};

exports.cancelAdminBooking = async (req, res) => {
    let connection;
    let transactionOpen = false;
    try {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
        if (reason.length < 5 || reason.length > 500) {
            return res.status(400).json({ message: 'Lý do hủy cần có từ 5 đến 500 ký tự.' });
        }
        connection = await pool.getConnection();
        await connection.beginTransaction();
        transactionOpen = true;
        const [bookings] = await connection.execute(
            'SELECT booking_id, booking_status FROM bookings WHERE booking_id = ? FOR UPDATE',
            [req.params.id]
        );
        if (!bookings.length) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(404).json({ message: 'Không tìm thấy đơn đặt phòng.' });
        }
        if (bookings[0].booking_status !== 'pending') {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({ message: 'Chỉ có thể hủy đơn đang chờ xử lý; đơn này đã được xử lý.' });
        }
        const [result] = await connection.execute(
            "UPDATE bookings SET booking_status = 'cancelled', cancellation_reason = ? WHERE booking_id = ? AND booking_status = 'pending'",
            [reason, bookings[0].booking_id]
        );
        if (!result.affectedRows) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({ message: 'Đơn đã được xử lý bởi thao tác khác.' });
        }
        await addStatusHistory(connection, bookings[0].booking_id, 'cancelled', reason, req.user.user_id);
        await connection.commit();
        transactionOpen = false;
        connection.release();
        return res.json({ success: true, message: 'Đã hủy đơn đặt phòng.' });
    } catch (error) {
        if (connection) await releaseConnection(connection, transactionOpen);
        console.error('Lỗi hủy đơn đặt phòng quản trị:', error);
        return res.status(500).json({ message: 'Không thể hủy đơn đặt phòng.' });
    }
};

// 3. HỦY ĐƠN ĐẶT PHÒNG
exports.cancelBooking = async (req, res) => {
    let connection;
    let transactionOpen = false;
    try {
        const userId = req.user.user_id;
        const bookingId = req.params.id;
        connection = await pool.getConnection();
        await connection.beginTransaction();
        transactionOpen = true;

        const [bookings] = await connection.execute(
            'SELECT booking_id, booking_status FROM bookings WHERE (booking_id = ? OR booking_code = ?) AND user_id = ? FOR UPDATE',
            [bookingId, bookingId, userId]
        );

        if (bookings.length === 0) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(404).json({ message: "Không tìm thấy đơn đặt phòng hoặc bạn không có quyền hủy!" });
        }
        const booking = bookings[0];
        if (!['pending', 'confirmed'].includes(booking.booking_status)) {
            await releaseConnection(connection, true);
            transactionOpen = false;
            return res.status(409).json({ message: 'Đơn đã được xử lý hoặc thanh toán, không thể hủy.' });
        }

        await connection.execute(
            "UPDATE bookings SET booking_status = 'cancelled', cancellation_reason = 'Khách hàng chủ động hủy đơn.' WHERE booking_id = ? AND user_id = ? AND booking_status IN ('pending', 'confirmed')",
            [booking.booking_id, userId]
        );
        await addStatusHistory(connection, booking.booking_id, 'cancelled', 'Khách hàng chủ động hủy đơn.', userId);
        await connection.commit();
        transactionOpen = false;
        connection.release();

        return res.json({ success: true, message: "Đã hủy đơn đặt phòng thành công." });

    } catch (error) {
        if (connection) await releaseConnection(connection, transactionOpen);
        console.error("Lỗi hủy đặt phòng:", error);
        return res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};
