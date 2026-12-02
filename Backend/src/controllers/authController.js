const pool = require('../config/database');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomInt } = require('crypto');

const JWT_SECRET = require('../config/jwtSecret');
const ADMIN_SESSION_COOKIE = 'admin_session';
const ADMIN_SESSION_OPTIONS = {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000
};

// 1. ĐĂNG KÝ TÀI KHOẢN
exports.register = async (req, res) => {
    try {
        const { username, fullname, email, phone, password } = req.body || {};
        const cleanName = typeof fullname === 'string' ? fullname.trim() : '';
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
        let cleanUsername = typeof username === 'string' ? username.trim() : '';
        const fieldErrors = {};

        if (cleanName.length < 2 || cleanName.length > 100) {
            fieldErrors.fullname = 'Họ tên cần có từ 2 đến 100 ký tự.';
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
            fieldErrors.email = 'Vui lòng nhập địa chỉ email hợp lệ, ví dụ ten@vidu.com.';
        }
        if (!/^0\d{9,10}$/.test(cleanPhone)) {
            fieldErrors.phone = 'Số điện thoại cần bắt đầu bằng 0 và có 10 hoặc 11 chữ số.';
        }
        const passwordStrong = typeof password === 'string'
            && password.length >= 8
            && /[a-z]/.test(password)
            && /[A-Z]/.test(password)
            && /\d/.test(password)
            && /[^A-Za-z0-9\s]/.test(password)
            && Buffer.byteLength(password, 'utf8') <= 72;
        if (!passwordStrong) {
            fieldErrors.password = 'Mật khẩu cần ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt; tối đa 72 byte.';
        }
        if (cleanUsername && !/^[a-zA-Z0-9_.-]{3,50}$/.test(cleanUsername)) {
            fieldErrors.username = 'Tên đăng nhập chỉ gồm chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.';
        }
        if (Object.keys(fieldErrors).length) {
            return res.status(400).json({ message: 'Vui lòng kiểm tra các trường được đánh dấu.', fieldErrors });
        }
        if (!cleanUsername) {
            const emailName = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 30) || 'guest';
            cleanUsername = `${emailName}_${randomInt(100000, 1000000)}`;
        }

        const [existing] = await pool.execute(
            'SELECT username, email, phone FROM users WHERE username = ? OR LOWER(email) = ? OR phone = ?',
            [cleanUsername, cleanEmail, cleanPhone]
        );

        if (existing.length > 0) {
            const duplicateErrors = {};
            if (existing.some((user) => user.email && user.email.toLowerCase() === cleanEmail)) {
                duplicateErrors.email = 'Email này đã được sử dụng. Vui lòng đăng nhập hoặc dùng email khác.';
            }
            if (existing.some((user) => user.phone === cleanPhone)) {
                duplicateErrors.phone = 'Số điện thoại này đã được sử dụng.';
            }
            return res.status(409).json({
                message: Object.keys(duplicateErrors).length ? 'Thông tin đã được sử dụng.' : 'Không thể tạo tên đăng nhập cho tài khoản này. Vui lòng thử lại.',
                fieldErrors: duplicateErrors
            });
        }

        const password_hash = await bcrypt.hash(password, 12);

        await pool.execute(
            `INSERT INTO users (username, password_hash, full_name, email, phone, role, status) 
             VALUES (?, ?, ?, ?, ?, 'user', 'active')`,
            [cleanUsername, password_hash, cleanName, cleanEmail, cleanPhone]
        );

        return res.status(201).json({ message: "Đăng ký tài khoản thành công!" });

    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                message: 'Email, tên đăng nhập hoặc số điện thoại đã được sử dụng.',
                fieldErrors: { email: 'Thông tin tài khoản đã tồn tại. Vui lòng kiểm tra email và thử lại.' }
            });
        }
        console.error("Lỗi đăng ký:", error);
        return res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

// 2. ĐĂNG NHẬP
exports.login = async (req, res) => {
    try {
        const { usernameOrEmail, password } = req.body || {};
        if (typeof usernameOrEmail !== 'string' || !usernameOrEmail.trim() || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Vui lòng nhập email/tên đăng nhập và mật khẩu.' });
        }
        const identity = usernameOrEmail.trim();

        const [users] = await pool.execute(
            'SELECT * FROM users WHERE username = ? OR LOWER(email) = ? LIMIT 1',
            [identity, identity.toLowerCase()]
        );

        if (users.length === 0) {
            return res.status(401).json({ message: "Email hoặc mật khẩu không chính xác." });
        }

        const user = users[0];

        if (user.status !== 'active') {
            return res.status(403).json({ message: "Tài khoản của bạn đã bị khóa!" });
        }

        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ message: "Email hoặc mật khẩu không chính xác." });
        }

        const token = jwt.sign(
            { user_id: user.user_id, role: user.role },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        // Admin sessions are created only through /admin-login.
        res.clearCookie(ADMIN_SESSION_COOKIE, {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            path: '/'
        });

        res.json({
            message: "Đăng nhập thành công!",
            token,
            user: {
                user_id: user.user_id,
                username: user.username,
                full_name: user.full_name,
                email: user.email,
                phone: user.phone,
                role: user.role
            }
        });

    } catch (error) {
        console.error("Lỗi đăng nhập:", error);
        res.status(500).json({ message: "Lỗi Server, vui lòng thử lại sau." });
    }
};

// Đăng nhập riêng cho khu vực quản trị; chỉ tài khoản role admin được cấp token.
exports.adminLogin = async (req, res) => {
    try {
        const { usernameOrEmail, password } = req.body || {};
        if (typeof usernameOrEmail !== 'string' || !usernameOrEmail.trim() || typeof password !== 'string' || !password) {
            return res.status(400).json({ message: 'Vui lòng nhập tên đăng nhập và mật khẩu.' });
        }

        const identity = usernameOrEmail.trim();
        const [users] = await pool.execute(
            'SELECT user_id, username, password_hash, full_name, email, phone, role, status FROM users WHERE username = ? OR email = ? LIMIT 1',
            [identity, identity]
        );
        const user = users[0];
        if (!user || user.role !== 'admin' || user.status !== 'active' || !(await bcrypt.compare(password, user.password_hash))) {
            return res.status(401).json({ message: 'Thông tin đăng nhập không hợp lệ hoặc tài khoản không có quyền quản trị.' });
        }

        const token = jwt.sign(
            { user_id: user.user_id, role: user.role },
            JWT_SECRET,
            { expiresIn: '8h' }
        );
        res.cookie(ADMIN_SESSION_COOKIE, token, ADMIN_SESSION_OPTIONS);
        return res.json({
            message: 'Đăng nhập quản trị thành công.',
            token,
            user: {
                user_id: user.user_id,
                username: user.username,
                full_name: user.full_name,
                email: user.email,
                phone: user.phone,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Lỗi đăng nhập quản trị:', error);
        return res.status(500).json({ message: 'Không thể đăng nhập lúc này. Vui lòng thử lại sau.' });
    }
};

exports.adminLogout = (req, res) => {
    res.clearCookie(ADMIN_SESSION_COOKIE, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/'
    });
    return res.json({ success: true, message: 'Đã đăng xuất khỏi khu vực quản trị.' });
};
