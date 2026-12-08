const pool = require('../config/database');

function ensureAdmin(req, res) {
    const role = String(req.user?.role || '').trim().toLowerCase();
    if (role !== 'admin') {
        res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này!' });
        return false;
    }
    return true;
}

function normalizeRoomStatus(rawStatus, fallbackStatus) {
    if (rawStatus === undefined || rawStatus === null || String(rawStatus).trim() === '') {
        return fallbackStatus;
    }
    const normalized = String(rawStatus).trim().toLowerCase();
    if (['available', 'empty', 'vacant', 'đang trống', 'trong'].includes(normalized)) {
        return 'available';
    }
    if (['maintenance', 'đang bảo trì', 'bao tri'].includes(normalized)) {
        return 'maintenance';
    }
    if (['occupied', 'booked', 'đang có khách', 'co khach'].includes(normalized)) {
        return 'occupied';
    }
    return fallbackStatus;
}

// GET /api/rooms - Lấy danh sách phòng kèm thông tin loại phòng
exports.getAllRooms = async (req, res) => {
    try {
        const [rows] = await pool.execute(
            `SELECT
                r.room_id,
                r.type_id,
                COALESCE(rt.type_name, 'Standard') AS type_name,
                rt.base_price,
                rt.capacity,
                rt.area_m2,
                r.room_number,
                r.floor_number,
                r.price_override,
                r.status,
                r.description,
                r.is_deleted,
                r.created_at,
                r.updated_at
             FROM rooms r
             LEFT JOIN room_types rt ON r.type_id = rt.type_id
             WHERE r.is_deleted = FALSE
             ORDER BY r.room_id ASC`
        );

        res.json({ success: true, data: rows });
    } catch (error) {
        console.error('Lỗi lấy danh sách phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi lấy danh sách phòng.' });
    }
};

// POST /api/rooms - Admin thêm phòng mới
exports.createRoom = async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    try {
        const { type_id, room_number, floor_number, price_override, status, description } = req.body;

        if (!type_id || !room_number || !String(room_number).trim()) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ loại phòng và số phòng.' });
        }

        const cleanRoomNumber = String(room_number).trim().toUpperCase();
        const cleanStatus = normalizeRoomStatus(status, 'available');
        const floorVal = floor_number !== '' && floor_number != null ? Number(floor_number) : null;
        const priceOverrideVal = price_override !== '' && price_override != null ? Number(price_override) : null;

        const [existing] = await pool.execute(
            'SELECT room_id, is_deleted FROM rooms WHERE room_number = ? LIMIT 1',
            [cleanRoomNumber]
        );

        if (existing.length > 0) {
            if (existing[0].is_deleted) {
                await pool.execute(
                    `UPDATE rooms
                     SET type_id = ?, floor_number = ?, price_override = ?, status = ?, description = ?, is_deleted = FALSE
                     WHERE room_id = ?`,
                    [Number(type_id), floorVal, priceOverrideVal, cleanStatus, description || null, existing[0].room_id]
                );
                return res.status(201).json({
                    success: true,
                    message: 'Khôi phục và cập nhật phòng thành công!',
                    room_id: existing[0].room_id
                });
            }
            return res.status(409).json({ success: false, message: `Số phòng ${cleanRoomNumber} đã tồn tại!` });
        }

        const [result] = await pool.execute(
            `INSERT INTO rooms (type_id, room_number, floor_number, price_override, status, description, is_deleted)
             VALUES (?, ?, ?, ?, ?, ?, FALSE)`,
            [Number(type_id), cleanRoomNumber, floorVal, priceOverrideVal, cleanStatus, description || null]
        );

        res.status(201).json({
            success: true,
            message: 'Thêm phòng mới thành công!',
            room_id: result.insertId
        });
    } catch (error) {
        console.error('Lỗi thêm phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi thêm phòng.' });
    }
};

// PUT /api/rooms/:id - Admin cập nhật phòng
exports.updateRoom = async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    try {
        const roomId = Number(req.params.id);
        const { type_id, room_number, floor_number, price_override, status, description } = req.body;

        const [currentRows] = await pool.execute(
            'SELECT * FROM rooms WHERE room_id = ? AND is_deleted = FALSE',
            [roomId]
        );
        if (currentRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy phòng!' });
        }

        const cur = currentRows[0];
        const parsedTypeId = type_id != null && type_id !== '' ? Number(type_id) : cur.type_id;
        const nextTypeId = Number.isInteger(parsedTypeId) && parsedTypeId > 0 ? parsedTypeId : cur.type_id;
        const nextRoomNumber = room_number && String(room_number).trim()
            ? String(room_number).trim().toUpperCase()
            : cur.room_number;
        const nextFloor = floor_number !== '' && floor_number !== undefined
            ? (floor_number === null || Number.isNaN(Number(floor_number)) ? null : Number(floor_number))
            : cur.floor_number;
        const nextPriceOverride = price_override !== '' && price_override !== undefined
            ? (price_override === null || Number.isNaN(Number(price_override)) ? null : Number(price_override))
            : cur.price_override;
        const nextStatus = normalizeRoomStatus(status, cur.status);
        const nextDesc = description !== undefined ? (description || null) : cur.description;

        const [dup] = await pool.execute(
            'SELECT room_id FROM rooms WHERE room_number = ? AND room_id <> ? AND is_deleted = FALSE LIMIT 1',
            [nextRoomNumber, roomId]
        );
        if (dup.length > 0) {
            return res.status(409).json({ success: false, message: `Số phòng ${nextRoomNumber} đã được sử dụng!` });
        }

        await pool.execute(
            `UPDATE rooms
             SET type_id = ?, room_number = ?, floor_number = ?, price_override = ?, status = ?, description = ?
             WHERE room_id = ?`,
            [nextTypeId, nextRoomNumber, nextFloor, nextPriceOverride, nextStatus, nextDesc, roomId]
        );

        const [updatedRows] = await pool.execute(
            `SELECT
                r.room_id,
                r.type_id,
                COALESCE(rt.type_name, 'Standard') AS type_name,
                rt.base_price,
                rt.capacity,
                rt.area_m2,
                r.room_number,
                r.floor_number,
                r.price_override,
                r.status,
                r.description,
                r.updated_at
             FROM rooms r
             LEFT JOIN room_types rt ON r.type_id = rt.type_id
             WHERE r.room_id = ? AND r.is_deleted = FALSE`,
            [roomId]
        );

        res.json({
            success: true,
            message: 'Cập nhật phòng thành công!',
            status: nextStatus,
            data: updatedRows[0] || null
        });
    } catch (error) {
        console.error('Lỗi cập nhật phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi cập nhật phòng.' });
    }
};

// DELETE /api/rooms/:id - Admin xóa mềm phòng
exports.deleteRoom = async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    try {
        const roomId = Number(req.params.id);

        const [result] = await pool.execute(
            'UPDATE rooms SET is_deleted = TRUE WHERE room_id = ? AND is_deleted = FALSE',
            [roomId]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy phòng để xóa!' });
        }

        res.json({ success: true, message: 'Đã xóa phòng khỏi danh sách hoạt động.' });
    } catch (error) {
        console.error('Lỗi xóa phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi xóa phòng.' });
    }
};