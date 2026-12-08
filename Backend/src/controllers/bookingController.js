const pool = require('../config/database');

function extractRoomTypeKeyword(roomName) {
    const raw = String(roomName || '').trim().toLowerCase();
    if (!raw) return '';
    if (raw.includes('tiêu chuẩn') || raw.includes('standard')) return 'standard';
    if (raw.includes('cao cấp') || raw.includes('superior') || raw.includes('premium')) return 'superior';
    if (raw.includes('deluxe')) return 'deluxe';
    if (raw.includes('suite')) return 'suite';
    return raw.split('-')[0].trim();
}

function formatRoomCode(roomId, roomNumber) {
    if (roomId) return `MP-${roomId}`;
    return roomNumber ? `MP-${roomNumber}` : 'MP-001';
}

function formatFloorLabel(floorNumber, roomNumber) {
    if (floorNumber !== undefined && floorNumber !== null && String(floorNumber).trim() !== '') {
        return String(floorNumber).startsWith('Tầng') ? String(floorNumber) : `Tầng ${floorNumber}`;
    }
    const match = String(roomNumber || '').match(/\d+/);
    return match ? `Tầng ${match[0][0]}` : 'Tầng 1';
}

async function findAvailableRooms(conn, roomName, roomsCount) {
    const typeKeyword = extractRoomTypeKeyword(roomName);
    let candidateRooms = [];

    if (typeKeyword) {
        const [matched] = await conn.execute(
            `SELECT r.room_id, r.room_number, r.floor_number, rt.type_name
             FROM rooms r
             LEFT JOIN room_types rt ON r.type_id = rt.type_id
             WHERE (r.is_deleted = FALSE OR r.is_deleted IS NULL)
               AND (rt.type_id IS NULL OR rt.is_deleted = FALSE OR rt.is_deleted IS NULL)
               AND r.status = 'available'
               AND (
                   LOWER(COALESCE(rt.type_name, '')) LIKE ?
                   OR LOWER(COALESCE(r.room_number, '')) LIKE ?
                   OR LOWER(COALESCE(?, '')) LIKE CONCAT('%', LOWER(COALESCE(rt.type_name, '')), '%')
               )
             ORDER BY r.floor_number ASC, r.room_number ASC, r.room_id ASC
             FOR UPDATE`,
            [`%${typeKeyword}%`, `%${typeKeyword}%`, roomName || '']
        );
        candidateRooms = matched;
    }

    if (candidateRooms.length < roomsCount) {
        const [anyAvailable] = await conn.execute(
            `SELECT r.room_id, r.room_number, r.floor_number, rt.type_name
             FROM rooms r
             LEFT JOIN room_types rt ON r.type_id = rt.type_id
             WHERE (r.is_deleted = FALSE OR r.is_deleted IS NULL)
               AND (rt.type_id IS NULL OR rt.is_deleted = FALSE OR rt.is_deleted IS NULL)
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

    return candidateRooms;
}

async function deductBookingFromWallet(conn, userId, amount, description) {
    const payAmount = Number(amount || 0);
    if (!userId || payAmount <= 0) {
        return { ok: false, message: "Số tiền thanh toán không hợp lệ." };
    }

    const [wallets] = await conn.execute(
        `SELECT * FROM wallet_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`,
        [userId]
    );

    const currentBalance = wallets && wallets.length > 0 ? Number(wallets[0].balance || 0) : 0;
    if (!wallets || wallets.length === 0 || currentBalance < payAmount) {
        return {
            ok: false,
            message: "Số dư ví không đủ để thanh toán đặt phòng. Vui lòng nạp thêm tiền vào ví."
        };
    }

    const newBalance = currentBalance - payAmount;
    await conn.execute(
        `UPDATE wallet_accounts SET balance = ? WHERE wallet_id = ?`,
        [newBalance, wallets[0].wallet_id]
    );

    const refCode = `PAY-${Date.now().toString().slice(-6)}`;
    try {
        await conn.execute(
            `INSERT INTO wallet_transactions
             (wallet_id, transaction_type, direction, amount, reference_code, description, created_by, created_at)
             VALUES (?, 'booking_payment', 'debit', ?, ?, ?, ?, NOW())`,
            [wallets[0].wallet_id, payAmount, refCode, description, userId]
        );
    } catch {
    }

    return { ok: true, remainingBalance: newBalance, refCode };
}

async function refundBookingToWallet(conn, booking) {
    const targetUserId = booking.user_id;
    const amount = Number(booking.total_amount || 0);
    if (!targetUserId || amount <= 0) {
        return { refunded: false, amount: 0, newBalance: null };
    }

    const [wallets] = await conn.execute(
        `SELECT * FROM wallet_accounts WHERE user_id = ? LIMIT 1 FOR UPDATE`,
        [targetUserId]
    );

    let walletId;
    let currentBalance = 0;

    if (wallets && wallets.length > 0) {
        walletId = wallets[0].wallet_id;
        currentBalance = Number(wallets[0].balance || 0);
    } else {
        const [inserted] = await conn.execute(
            `INSERT INTO wallet_accounts (user_id, balance, currency) VALUES (?, 0.00, 'VND')`,
            [targetUserId]
        );
        walletId = inserted.insertId;
    }

    const newBalance = currentBalance + amount;
    await conn.execute(
        `UPDATE wallet_accounts SET balance = ? WHERE wallet_id = ?`,
        [newBalance, walletId]
    );

    const refCode = `RF-${Date.now().toString().slice(-6)}`;
    const desc = `Hoàn tiền hủy đơn đặt phòng ${booking.room_name || 'Sunrise'} (#${booking.booking_code || booking.booking_id})`;

    try {
        await conn.execute(
            `INSERT INTO wallet_transactions
             (wallet_id, transaction_type, direction, amount, reference_code, description, created_by, created_at)
             VALUES (?, 'refund', 'credit', ?, ?, ?, ?, NOW())`,
            [walletId, amount, refCode, desc, targetUserId]
        );
    } catch {
    }

    return { refunded: true, amount, newBalance, refCode };
}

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
                        COALESCE(r.room_number, b.room_number) AS room_number,
                        r.floor_number,
                        u.full_name AS customer_full_name,
                        u.username AS customer_username,
                        u.phone AS customer_phone,
                        u.email AS customer_email,
                        u.role AS user_role
                     FROM bookings b
                     LEFT JOIN users u ON b.user_id = u.user_id
                     LEFT JOIN rooms r ON b.room_id = r.room_id
                     ORDER BY b.created_at DESC, b.booking_id DESC`
                );
                bookings = rows;
            } catch {
                const [rows] = await pool.execute(
                    `SELECT * FROM bookings ORDER BY created_at DESC, booking_id DESC`
                );
                bookings = rows;
            }

            const formatted = bookings.map((b) => {
                const confirmed = ['confirmed', 'staying', 'completed', 'checked_in', 'checked_out'].includes(
                    String(b.booking_status || b.status || '').toLowerCase()
                );
                return {
                    ...b,
                    room_code: confirmed ? formatRoomCode(b.room_id, b.room_number) : null,
                    room_floor: confirmed ? formatFloorLabel(b.floor_number, b.room_number) : null
                };
            });

            return res.json({ success: true, data: formatted });
        }

        const [bookings] = await pool.execute(
            `SELECT
                b.*,
                COALESCE(r.room_number, b.room_number) AS room_number,
                r.floor_number
             FROM bookings b
             LEFT JOIN rooms r ON b.room_id = r.room_id
             WHERE b.user_id = ?
             ORDER BY b.created_at DESC, b.booking_id DESC`,
            [userId]
        );

        const formatted = bookings.map((b) => {
            const confirmed = ['confirmed', 'staying', 'completed', 'checked_in', 'checked_out'].includes(
                String(b.booking_status || b.status || '').toLowerCase()
            );
            return {
                ...b,
                room_code: confirmed ? formatRoomCode(b.room_id, b.room_number) : null,
                room_floor: confirmed ? formatFloorLabel(b.floor_number, b.room_number) : null
            };
        });

        res.json({ success: true, data: formatted });
    } catch (error) {
        console.error("Lỗi lấy danh sách đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

exports.createBooking = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const userId = req.user.user_id ?? req.user.id;
        const { roomName, checkIn, checkOut, adults, children, rooms, totalPrice, total_amount, image } = req.body;

        const roomsCount = Math.max(1, Number(rooms || 1));
        const guestCount = Number(adults || 2) + Number(children || 0);
        const amountToPay = Number(totalPrice ?? total_amount ?? 0);
        const bookingCode = "SR-" + Math.floor(100000 + Math.random() * 900000);

        const candidateRooms = await findAvailableRooms(conn, roomName, roomsCount);
        if (candidateRooms.length < roomsCount) {
            await conn.rollback();
            return res.status(409).json({
                success: false,
                message: `Hiện không đủ ${roomsCount} phòng trống cho lựa chọn này!`
            });
        }

        const txDesc = `Đặt phòng ${roomName || 'Sunrise'} (${checkIn || ''} - ${checkOut || ''}) (#${bookingCode})`;
        const walletRes = await deductBookingFromWallet(conn, userId, amountToPay, txDesc);
        if (!walletRes.ok) {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: walletRes.message
            });
        }

        const query = `
            INSERT INTO bookings
            (booking_code, user_id, room_name, room_id, room_number, check_in, check_out, guest_count, rooms_count, total_amount, image_url, booking_status, created_at)
            VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, 'pending', NOW())
        `;

        const [result] = await conn.execute(query, [
            bookingCode,
            userId,
            roomName,
            checkIn,
            checkOut,
            guestCount,
            roomsCount,
            amountToPay,
            image || 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=400&auto=format&fit=crop'
        ]);

        await conn.commit();

        res.status(201).json({
            success: true,
            message: "Đặt phòng thành công! Tiền đã được trừ và đơn đang chờ Admin xác nhận.",
            bookingId: result.insertId,
            bookingCode,
            bookingStatus: 'pending',
            remainingBalance: walletRes.remainingBalance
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

exports.confirmBooking = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();

        const role = String(req.user.role || '').trim().toLowerCase();
        if (role !== 'admin') {
            await conn.rollback();
            return res.status(403).json({ success: false, message: "Chỉ Admin mới có quyền xác nhận đơn." });
        }

        const bookingId = req.params.id;
        const [rows] = await conn.execute(
            `SELECT * FROM bookings WHERE booking_id = ? OR booking_code = ? LIMIT 1 FOR UPDATE`,
            [bookingId, bookingId]
        );

        if (!rows || rows.length === 0) {
            await conn.rollback();
            return res.status(404).json({ success: false, message: "Không tìm thấy đơn đặt phòng." });
        }

        const booking = rows[0];
        const currentStatus = String(booking.booking_status || booking.status || '').trim().toLowerCase();

        if (currentStatus !== 'pending') {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Chỉ có thể xác nhận các đơn đang chờ xác nhận."
            });
        }

        const roomsCount = Math.max(1, Number(booking.rooms_count || 1));
        const candidateRooms = await findAvailableRooms(conn, booking.room_name, roomsCount);

        if (candidateRooms.length < roomsCount) {
            await conn.rollback();
            return res.status(409).json({
                success: false,
                message: `Không đủ ${roomsCount} phòng trống để gán cho đơn này.`
            });
        }

        const assignedRooms = candidateRooms.slice(0, roomsCount);
        const assignedIds = assignedRooms.map((r) => r.room_id);
        const assignedNumbers = assignedRooms.map((r) => r.room_number).filter(Boolean);
        const roomNumberStr = assignedNumbers.join(', ');
        const primaryRoom = assignedRooms[0];
        const primaryRoomId = assignedRooms.length === 1 ? primaryRoom.room_id : null;

        const placeholders = assignedIds.map(() => '?').join(', ');
        await conn.execute(
            `UPDATE rooms SET status = 'occupied' WHERE room_id IN (${placeholders})`,
            assignedIds
        );

        await conn.execute(
            `UPDATE bookings
             SET booking_status = 'confirmed', room_id = ?, room_number = ?
             WHERE booking_id = ?`,
            [primaryRoomId, roomNumberStr || null, booking.booking_id]
        );

        await conn.commit();

        const roomCode = formatRoomCode(primaryRoom.room_id, roomNumberStr);
        const roomFloor = formatFloorLabel(primaryRoom.floor_number, roomNumberStr);

        res.json({
            success: true,
            message: "Đã xác nhận đơn đặt phòng.",
            data: {
                booking_id: booking.booking_id,
                booking_code: booking.booking_code,
                booking_status: 'confirmed',
                room_id: primaryRoomId,
                room_code: roomCode,
                room_name: booking.room_name,
                room_number: roomNumberStr,
                room_floor: roomFloor
            }
        });
    } catch (error) {
        try {
            await conn.rollback();
        } catch {}
        console.error("Lỗi xác nhận đơn đặt phòng:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    } finally {
        conn.release();
    }
};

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
                'SELECT * FROM bookings WHERE booking_id = ? OR booking_code = ? LIMIT 1 FOR UPDATE',
                [bookingId, bookingId]
            );
            bookings = rows;
        } else {
            const [rows] = await conn.execute(
                'SELECT * FROM bookings WHERE (booking_id = ? OR booking_code = ?) AND user_id = ? LIMIT 1 FOR UPDATE',
                [bookingId, bookingId, userId]
            );
            bookings = rows;
        }

        if (!bookings || bookings.length === 0) {
            await conn.rollback();
            return res.status(404).json({ success: false, message: "Không tìm thấy đơn đặt phòng hoặc bạn không có quyền hủy!" });
        }

        const booking = bookings[0];
        const currentStatus = String(booking.booking_status || booking.status || '').trim().toLowerCase();

        if (currentStatus === 'cancelled') {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Đơn này đã được hủy trước đó."
            });
        }

        if (role === 'admin' && currentStatus !== 'pending') {
            await conn.rollback();
            return res.status(400).json({
                success: false,
                message: "Chỉ có thể hủy các đơn đang chờ xác nhận."
            });
        }

        await conn.execute(
            `UPDATE bookings SET booking_status = 'cancelled' WHERE booking_id = ?`,
            [booking.booking_id]
        );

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

        const refundInfo = await refundBookingToWallet(conn, booking);

        await conn.commit();

        res.json({
            success: true,
            message: "Đã hủy đơn đặt phòng và hoàn tiền cho người dùng.",
            bookingId: booking.booking_id,
            bookingCode: booking.booking_code,
            bookingStatus: 'cancelled',
            refundedAmount: refundInfo.amount,
            userId: booking.user_id,
            newBalance: refundInfo.newBalance
        });
    } catch (error) {
        try {
            await conn.rollback();
        } catch {}
        console.error("Lỗi hủy đặt phòng:", error);
        res.status(500).json({ success: false, message: "Lỗi Server, vui lòng thử lại sau." });
    } finally {
        conn.release();
    }
};