const pool = require('../config/database');

function ensureAdmin(req, res) {
    const role = String(req.user?.role || '').trim().toLowerCase();
    if (role !== 'admin') {
        res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này!' });
        return false;
    }
    return true;
}

// GET /api/room-types - Lấy danh sách loại phòng + tổng số phòng thực tế
exports.getAllRoomTypes = async (req, res) => {
    try {
        const [rows] = await pool.execute(
            `SELECT
                rt.type_id,
                rt.type_name,
                rt.description,
                rt.capacity,
                rt.base_price,
                rt.area_m2,
                rt.status,
                rt.is_deleted,
                COUNT(r.room_id) AS room_count,
                SUM(CASE WHEN r.is_deleted = FALSE AND r.status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_count
             FROM room_types rt
             LEFT JOIN rooms r ON r.type_id = rt.type_id AND r.is_deleted = FALSE
             WHERE rt.is_deleted = FALSE
             GROUP BY rt.type_id, rt.type_name, rt.description, rt.capacity, rt.base_price, rt.area_m2, rt.status, rt.is_deleted
             ORDER BY rt.type_id ASC`
        );
        res.json({ success: true, data: rows });
    } catch (error) {
        console.error('Lỗi lấy danh sách loại phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi lấy danh sách loại phòng.' });
    }
};

// POST /api/room-types - Admin thêm loại phòng tổng quan mới (mặc định tạo 30 phòng nếu truyền room_count)
exports.createRoomType = async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    const conn = await pool.getConnection();
    try {
        const { type_name, description, capacity, base_price, area_m2, status, room_count } = req.body;
        if (!type_name || !String(type_name).trim()) {
            conn.release();
            return res.status(400).json({ success: false, message: 'Vui lòng nhập tên loại phòng.' });
        }

        const cleanName = String(type_name).trim();
        const priceVal = Number(base_price ?? 0);
        const capVal = Math.max(1, Number(capacity ?? 2));
        const areaVal = area_m2 !== '' && area_m2 != null ? Number(area_m2) : null;
        const cleanStatus = status === 'inactive' ? 'inactive' : 'active';
        const targetRooms = Math.max(0, Number(room_count ?? 30));

        await conn.beginTransaction();

        const [existing] = await conn.execute(
            'SELECT type_id, is_deleted FROM room_types WHERE type_name = ? LIMIT 1',
            [cleanName]
        );

        let typeId;
        if (existing.length > 0) {
            typeId = existing[0].type_id;
            await conn.execute(
                `UPDATE room_types
                 SET description = ?, capacity = ?, base_price = ?, area_m2 = ?, status = ?, is_deleted = FALSE
                 WHERE type_id = ?`,
                [description || null, capVal, priceVal, areaVal, cleanStatus, typeId]
            );
        } else {
            const [ins] = await conn.execute(
                `INSERT INTO room_types (type_name, description, capacity, base_price, area_m2, status, is_deleted)
                 VALUES (?, ?, ?, ?, ?, ?, FALSE)`,
                [cleanName, description || null, capVal, priceVal, areaVal, cleanStatus]
            );
            typeId = ins.insertId;
        }

        // Seed số phòng tổng quan cho loại này nếu cần
        const prefix = cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'RM';
        for (let i = 1; i <= targetRooms; i++) {
            const num = `${prefix}-${typeId}${String(i).padStart(2, '0')}`;
            await conn.execute(
                `INSERT INTO rooms (type_id, room_number, floor_number, status, description, is_deleted)
                 VALUES (?, ?, ?, 'available', ?, FALSE)
                 ON DUPLICATE KEY UPDATE type_id = VALUES(type_id), is_deleted = FALSE`,
                [typeId, num, typeId, `${cleanName} - Phòng ${num}`]
            );
        }

        await conn.commit();
        res.status(201).json({ success: true, message: 'Thêm loại phòng thành công!', type_id: typeId });
    } catch (error) {
        await conn.rollback();
        console.error('Lỗi thêm loại phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi thêm loại phòng.' });
    } finally {
        conn.release();
    }
};

// PUT /api/room-types/:id - Admin sửa thông tin tổng quan loại phòng
exports.updateRoomType = async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    try {
        const typeId = Number(req.params.id);
        const { type_name, description, capacity, base_price, area_m2, status } = req.body;

        const [rows] = await pool.execute(
            'SELECT * FROM room_types WHERE type_id = ? AND is_deleted = FALSE',
            [typeId]
        );
        if (rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy loại phòng!' });
        }

        const cur = rows[0];
        await pool.execute(
            `UPDATE room_types
             SET type_name = ?, description = ?, capacity = ?, base_price = ?, area_m2 = ?, status = ?
             WHERE type_id = ?`,
            [
                type_name ? String(type_name).trim() : cur.type_name,
                description !== undefined ? (description || null) : cur.description,
                capacity ? Math.max(1, Number(capacity)) : cur.capacity,
                base_price !== undefined && base_price !== '' ? Number(base_price) : cur.base_price,
                area_m2 !== undefined && area_m2 !== '' ? Number(area_m2) : cur.area_m2,
                status === 'inactive' || status === 'active' ? status : cur.status,
                typeId
            ]
        );

        res.json({ success: true, message: 'Cập nhật loại phòng thành công!' });
    } catch (error) {
        console.error('Lỗi cập nhật loại phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi cập nhật loại phòng.' });
    }
};

// DELETE /api/room-types/:id - Admin xóa mềm loại phòng
exports.deleteRoomType = async (req, res) => {
    if (!ensureAdmin(req, res)) return;

    try {
        const typeId = Number(req.params.id);
        const [result] = await pool.execute(
            'UPDATE room_types SET is_deleted = TRUE WHERE type_id = ? AND is_deleted = FALSE',
            [typeId]
        );
        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy loại phòng để xóa!' });
        }
        res.json({ success: true, message: 'Đã xóa loại phòng.' });
    } catch (error) {
        console.error('Lỗi xóa loại phòng:', error);
        res.status(500).json({ success: false, message: 'Lỗi Server khi xóa loại phòng.' });
    }
};