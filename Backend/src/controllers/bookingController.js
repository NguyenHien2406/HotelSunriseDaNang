const pool = require('../config/database');

// 1. LẤY DANH SÁCH ĐẶT PHÒNG (ADMIN LẤY TẤT CẢ, USER LẤY CỦA CHÍNH MÌNH)
exports.getUserBookings = async (req, res) => {
    try {
        const userId = req.user.user_id ?? req.user.id;
        const role = String(req.user.role || '').trim().toLowerCase();

        if (role === 'admin') {
            let bookings;
            try {
                const [rows] = await pool.execute(
                    `SELECT 
                        b.*,
                        u.full_name AS customer_full_name,
                        u.username AS customer_username,
                        u.phone AS customer_phone,
                        u.email AS customer_email,
                        u.role AS user_role
                     FROM bookings b
                     LEFT JOIN users u ON b.user_id = u.user_id
                     ORDER BY b.created_at DESC, b.booking_id DESC`
                );
                bookings = rows;
            } catch (joinErr) {
                // Fallback nếu tên khóa chính của bảng users là id hoặc chưa có cột role/phone
                const [rows] = await pool.execute(
                    `SELECT * FROM bookings ORDER BY created_at DESC, booking_id DESC`
                );
                bookings = rows;
            }

            return res.json({ success: true, data: bookings });
        }

        const [bookings] = await pool.execute(
            `SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC, booking_id DESC`,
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
    try {
        const userId = req.user.user_id ?? req.user.id;
        const { roomName, checkIn, checkOut, adults, children, rooms, totalPrice, image } = req.body;

        const bookingCode = "SR-" + Math.floor(100000 + Math.random() * 900000);
        const guestCount = Number(adults || 2) + Number(children || 0);

        const query = `
            INSERT INTO bookings 
            (booking_code, user_id, room_name, check_in, check_out, guest_count, rooms_count, total_amount, image_url, booking_status, created_at) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', NOW())
        `;

        const [result] = await pool.execute(query, [
            bookingCode,
            userId,
            roomName,
            checkIn,
            checkOut,
            guestCount,
            rooms || 1,
            totalPrice,
            image || 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=400&auto=format&fit=crop'
        ]);

        res.status(201).json({
            success: true,
            message: "Đặt phòng thành công!",
            bookingId: result.insertId,
            bookingCode
        });
    } catch (error) {
        console.error("Lỗi tạo đơn đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

// 3. HỦY ĐƠN ĐẶT PHÒNG
exports.cancelBooking = async (req, res) => {
    try {
        const userId = req.user.user_id ?? req.user.id;
        const role = String(req.user.role || '').trim().toLowerCase();
        const bookingId = req.params.id;

        if (role === 'admin') {
            const [bookings] = await pool.execute(
                'SELECT * FROM bookings WHERE booking_id = ? OR booking_code = ?',
                [bookingId, bookingId]
            );

            if (bookings.length === 0) {
                return res.status(404).json({ message: "Không tìm thấy đơn đặt phòng!" });
            }
        } else {
            const [bookings] = await pool.execute(
                'SELECT * FROM bookings WHERE (booking_id = ? OR booking_code = ?) AND user_id = ?',
                [bookingId, bookingId, userId]
            );

            if (bookings.length === 0) {
                return res.status(404).json({ message: "Không tìm thấy đơn đặt phòng hoặc bạn không có quyền hủy!" });
            }
        }

        await pool.execute(
            `UPDATE bookings SET booking_status = 'cancelled' WHERE booking_id = ? OR booking_code = ?`,
            [bookingId, bookingId]
        );

        res.json({ success: true, message: "Đã hủy đơn đặt phòng thành công." });
    } catch (error) {
        console.error("Lỗi hủy đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};