const pool = require('../config/database');

function extractRoomTypeKeyword(roomName) {
    const raw = String(roomName || '').trim().toLowerCase();
    if (!raw) return '';
    if (raw.includes('standard')) return 'standard';
    if (raw.includes('superior')) return 'superior';
    if (raw.includes('deluxe')) return 'deluxe';
    if (raw.includes('suite')) return 'suite';
    return raw.split('-')[0].trim();
}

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

// 2. TẠO ĐƠN ĐẶT PHÒNG MỚI & TỰ ĐỘNG GÁN MÃ PHÒNG + ĐỔI TRẠNG THÁI PHÒNG SANG 'occupied'
exports.createBooking = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const userId = req.user.user_id ?? req.user.id;
        const { roomName, checkIn, checkOut, adults, children, rooms, totalPrice, image } = req.body;

        const roomsCount = Math.max(1, Number(rooms || 1));
        const guestCount = Number(adults || 2) + Number(children || 0);
        const bookingCode = "SR-" + Math.floor(100000 + Math.random() * 900000);
        const typeKeyword = extractRoomTypeKeyword(roomName);

        // Tìm các phòng đang trống khớp loại phòng để giữ phòng ngay khi đặt/thanh toán cọc
        let candidateRooms = [];
        if (typeKeyword) {
            const [matched] = await conn.execute(
                `SELECT r.room_id, r.room_number
                 FROM rooms r
                 INNER JOIN room_types rt ON r.type_id = rt.type_id
                 WHERE r.is_deleted = FALSE
                   AND rt.is_deleted = FALSE
                   AND r.status = 'available'
                   AND (LOWER(rt.type_name) LIKE ? OR LOWER(r.room_number) LIKE ?)
                 ORDER BY r.floor_number ASC, r.room_number ASC, r.room_id ASC
                 FOR UPDATE`,
                [`%${typeKeyword}%`, `%${typeKeyword}%`]
            );
            candidateRooms = matched;
        }

        if (candidateRooms.length < roomsCount) {
            const [anyAvailable] = await conn.execute(
                `SELECT r.room_id, r.room_number
                 FROM rooms r
                 INNER JOIN room_types rt ON r.type_id = rt.type_id
                 WHERE r.is_deleted = FALSE
                   AND rt.is_deleted = FALSE
                   AND r.status = 'available'
                 ORDER BY r.floor_number ASC, r.room_number ASC, r.room_id ASC
                 FOR UPDATE`
            );
            const existingIds = new Set(candidateRooms.map((x) => x.room_id));
            for (const rm of anyAvailable) {
                if (!existingIds.has(rm.room_id)) {
                    candidateRooms.push(rm);
                }
            }
        }

        if (candidateRooms.length < roomsCount) {
            await conn.rollback();
            return res.status(409).json({
                success: false,
                message: `Hiện không đủ ${roomsCount} phòng trống cho lựa chọn này!`
            });
        }

        const assignedRooms = candidateRooms.slice(0, roomsCount);
        const assignedIds = assignedRooms.map((x) => x.room_id);
        const assignedNumbers = assignedRooms.map((x) => x.room_number).filter(Boolean);
        const roomNumberStr = assignedNumbers.join(', ');
        const primaryRoomId = assignedRooms.length === 1 ? assignedRooms[0].room_id : null;

        const placeholders = assignedIds.map(() => '?').join(', ');
        await conn.execute(
            `UPDATE rooms SET status = 'occupied' WHERE room_id IN (${placeholders})`,
            assignedIds
        );

        const query = `
            INSERT INTO bookings
            (booking_code, user_id, room_name, room_id, room_number, check_in, check_out, guest_count, rooms_count, total_amount, image_url, booking_status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', NOW())
        `;

        const [result] = await conn.execute(query, [
            bookingCode,
            userId,
            roomName,
            primaryRoomId,
            roomNumberStr || null,
            checkIn,
            checkOut,
            guestCount,
            roomsCount,
            totalPrice,
            image || 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=400&auto=format&fit=crop'
        ]);

        await conn.commit();

        res.status(201).json({
            success: true,
            message: "Đặt phòng thành công!",
            bookingId: result.insertId,
            bookingCode,
            roomId: primaryRoomId,
            roomNumber: roomNumberStr
        });
    } catch (error) {
        try {
            await conn.rollback();
        } catch {}
        console.error("Lỗi tạo đơn đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    } finally {
        conn.release();
    }
};

// 3. HỦY ĐƠN ĐẶT PHÒNG & TRẢ TRẠNG THÁI PHÒNG VỀ 'available'
exports.cancelBooking = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const userId = req.user.user_id ?? req.user.id;
        const role = String(req.user.role || '').trim().toLowerCase();
        const bookingId = req.params.id;

        let bookings;
        if (role === 'admin') {
            const [rows] = await conn.execute(
                'SELECT * FROM bookings WHERE booking_id = ? OR booking_code = ? LIMIT 1',
                [bookingId, bookingId]
            );
            bookings = rows;
        } else {
            const [rows] = await conn.execute(
                'SELECT * FROM bookings WHERE (booking_id = ? OR booking_code = ?) AND user_id = ? LIMIT 1',
                [bookingId, bookingId, userId]
            );
            bookings = rows;
        }

        if (!bookings || bookings.length === 0) {
            await conn.rollback();
            return res.status(404).json({ message: "Không tìm thấy đơn đặt phòng hoặc bạn không có quyền hủy!" });
        }

        const booking = bookings[0];

        await conn.execute(
            `UPDATE bookings SET booking_status = 'cancelled' WHERE booking_id = ?`,
            [booking.booking_id]
        );

        // Giải phóng phòng nếu đơn có gán room_id hoặc room_number
        if (booking.room_id) {
            await conn.execute(
                `UPDATE rooms SET status = 'available' WHERE room_id = ? AND status = 'occupied'`,
                [booking.room_id]
            );
        } else if (booking.room_number) {
            const roomCodes = String(booking.room_number)
                .split(',')
                .map((s) => s.trim().toUpperCase())
                .filter(Boolean);
            if (roomCodes.length > 0) {
                const placeholders = roomCodes.map(() => '?').join(', ');
                await conn.execute(
                    `UPDATE rooms SET status = 'available' WHERE UPPER(room_number) IN (${placeholders}) AND status = 'occupied'`,
                    roomCodes
                );
            }
        }

        await conn.commit();

        res.json({ success: true, message: "Đã hủy đơn đặt phòng thành công." });
    } catch (error) {
        try {
            await conn.rollback();
        } catch {}
        console.error("Lỗi hủy đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    } finally {
        conn.release();
    }
};