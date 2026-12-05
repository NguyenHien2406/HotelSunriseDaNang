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

async function assignRoomsForPaidBooking(connection, booking) {
    if (!booking) return { roomId: null, roomNumber: null };

    if (booking.room_number) {
        return { roomId: booking.room_id || null, roomNumber: booking.room_number };
    }

    const roomsCount = Math.max(1, Number(booking.rooms_count || 1));
    const typeKeyword = extractRoomTypeKeyword(booking.room_name);

    let candidateRooms = [];
    if (typeKeyword) {
        const [matched] = await connection.execute(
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
        const [anyAvailable] = await connection.execute(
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
        const err = new Error(`Hiện không đủ ${roomsCount} phòng trống để gán cho đơn đặt phòng!`);
        err.statusCode = 409;
        throw err;
    }

    const selected = candidateRooms.slice(0, roomsCount);
    const roomIds = selected.map((x) => x.room_id);
    const roomNumbers = selected.map((x) => x.room_number).filter(Boolean);
    const roomNumberStr = roomNumbers.join(', ');
    const primaryRoomId = selected.length === 1 ? selected[0].room_id : null;

    const placeholders = roomIds.map(() => '?').join(', ');
    await connection.execute(
        `UPDATE rooms SET status = 'occupied' WHERE room_id IN (${placeholders})`,
        roomIds
    );

    await connection.execute(
        `UPDATE bookings SET room_id = ?, room_number = ? WHERE booking_id = ?`,
        [primaryRoomId, roomNumberStr || null, booking.booking_id]
    );

    return { roomId: primaryRoomId, roomNumber: roomNumberStr };
}

// 1. LẤY SỐ DƯ VÍ VÀ LỊCH SỬ GIAO DỊCH
exports.getWalletInfo = async (req, res) => {
    try {
        const userId = req.user.user_id;

        let [wallets] = await pool.execute(
            'SELECT * FROM wallet_accounts WHERE user_id = ?',
            [userId]
        );

        let wallet;
        if (wallets.length === 0) {
            const [result] = await pool.execute(
                'INSERT INTO wallet_accounts (user_id, balance, currency) VALUES (?, 0.00, "VND")',
                [userId]
            );
            wallet = { wallet_id: result.insertId, user_id: userId, balance: 0 };
        } else {
            wallet = wallets[0];
        }

        const [transactions] = await pool.execute(
            'SELECT * FROM wallet_transactions WHERE wallet_id = ? ORDER BY created_at DESC',
            [wallet.wallet_id]
        );

        const formattedTransactions = transactions.map(tx => ({
            id: tx.reference_code || `#TX-${tx.wallet_transaction_id}`,
            description: tx.description,
            amount: (tx.direction === 'credit' ? '+' : '-') + Number(tx.amount).toLocaleString('vi-VN') + 'đ',
            date: new Date(tx.created_at).toLocaleString('vi-VN'),
            status: 'Thành công'
        }));

        res.json({
            success: true,
            balance: wallet.balance,
            history: formattedTransactions
        });

    } catch (error) {
        console.error("Lỗi lấy thông tin ví:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

// 2. NẠP TIỀN VÀO VÍ
exports.topupWallet = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const userId = req.user.user_id;
        const { amount, method } = req.body;

        if (!amount || amount <= 0) {
            await connection.rollback();
            connection.release();
            return res.status(400).json({ success: false, message: "Số tiền nạp không hợp lệ!" });
        }

        let [wallets] = await connection.execute('SELECT * FROM wallet_accounts WHERE user_id = ?', [userId]);
        let walletId;
        let currentBalance = 0;

        if (wallets.length === 0) {
            const [result] = await connection.execute(
                'INSERT INTO wallet_accounts (user_id, balance, currency) VALUES (?, 0.00, "VND")',
                [userId]
            );
            walletId = result.insertId;
        } else {
            walletId = wallets[0].wallet_id;
            currentBalance = Number(wallets[0].balance);
        }

        const newBalance = currentBalance + Number(amount);
        await connection.execute('UPDATE wallet_accounts SET balance = ? WHERE wallet_id = ?', [newBalance, walletId]);

        const referenceCode = "#GD" + Math.floor(100000 + Math.random() * 900000);
        const description = `Nạp tiền qua ${method || 'Chuyển khoản Ngân hàng'}`;

        await connection.execute(
            `INSERT INTO wallet_transactions 
            (wallet_id, transaction_type, direction, amount, reference_code, description, created_by, created_at) 
            VALUES (?, 'deposit', 'credit', ?, ?, ?, ?, NOW())`,
            [walletId, amount, referenceCode, description, userId]
        );

        await connection.commit();
        connection.release();

        res.json({
            success: true,
            message: "Nạp tiền vào ví thành công!",
            balance: newBalance
        });

    } catch (error) {
        await connection.rollback();
        connection.release();
        console.error("Lỗi nạp tiền ví:", error);
        res.status(500).json({ success: false, message: "Lỗi Server: " + error.message });
    }
};

// 3. THANH TOÁN ĐƠN ĐẶT PHÒNG BẰNG VÍ + TỰ ĐỘNG GÁN MÃ PHÒNG & ĐỔI TRẠNG THÁI 'occupied'
exports.payBookingWithWallet = async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const userId = req.user.user_id;
        const { bookingId } = req.body;

        // 1. Kiểm tra đơn đặt phòng
        const [bookings] = await connection.execute(
            'SELECT * FROM bookings WHERE booking_id = ? AND user_id = ? FOR UPDATE',
            [bookingId, userId]
        );

        if (bookings.length === 0) {
            await connection.rollback();
            connection.release();
            return res.status(404).json({ message: "Không tìm thấy đơn đặt phòng!" });
        }

        const booking = bookings[0];
        if (booking.booking_status === 'paid' || booking.booking_status === 'completed') {
            await connection.rollback();
            connection.release();
            return res.status(400).json({ message: "Đơn đặt phòng này đã được thanh toán rồi!" });
        }

        // 2. Kiểm tra số dư ví
        const [wallets] = await connection.execute(
            'SELECT * FROM wallet_accounts WHERE user_id = ? FOR UPDATE',
            [userId]
        );
        if (wallets.length === 0 || Number(wallets[0].balance) < Number(booking.total_amount)) {
            await connection.rollback();
            connection.release();
            return res.status(400).json({ message: "Số dư ví không đủ để thanh toán!" });
        }

        const wallet = wallets[0];
        const newBalance = Number(wallet.balance) - Number(booking.total_amount);

        // 3. Trừ tiền ví
        await connection.execute('UPDATE wallet_accounts SET balance = ? WHERE wallet_id = ?', [newBalance, wallet.wallet_id]);

        // 4. Cập nhật trạng thái đơn phòng thành 'paid' và gán phòng trống sang 'occupied'
        await connection.execute("UPDATE bookings SET booking_status = 'paid' WHERE booking_id = ?", [bookingId]);
        const assignedRoom = await assignRoomsForPaidBooking(connection, booking);

        // 5. Thêm giao dịch trừ tiền vào lịch sử ví (wallet_transactions chuẩn)
        const referenceCode = "#HD-" + Math.floor(100000 + Math.random() * 900000);
        const roomSuffix = assignedRoom.roomNumber ? ` - Phòng ${assignedRoom.roomNumber}` : '';
        const description = `Thanh toán phòng ${booking.room_name || 'Sunrise'}${roomSuffix} (#${booking.booking_code || booking.booking_id})`;

        await connection.execute(
            `INSERT INTO wallet_transactions 
            (wallet_id, transaction_type, direction, amount, reference_code, description, created_by, created_at) 
            VALUES (?, 'booking_payment', 'debit', ?, ?, ?, ?, NOW())`,
            [wallet.wallet_id, booking.total_amount, referenceCode, description, userId]
        );

        // 6. Ghi vào bảng lịch sử thanh toán chung (payments)
        await connection.execute(
            `INSERT INTO payments (user_id, booking_id, payment_code, description, amount, payment_status, created_at) 
             VALUES (?, ?, ?, ?, ?, 'Thành công', NOW())`,
            [userId, bookingId, referenceCode, description, booking.total_amount]
        );

        await connection.commit();
        connection.release();

        res.json({
            success: true,
            message: "Thanh toán đơn phòng thành công từ ví!",
            roomId: assignedRoom.roomId,
            roomNumber: assignedRoom.roomNumber
        });

    } catch (error) {
        await connection.rollback();
        connection.release();
        if (error.statusCode === 409) {
            return res.status(409).json({ success: false, message: error.message });
        }
        console.error("Lỗi thanh toán ví:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};