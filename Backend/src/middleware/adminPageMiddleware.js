const jwt = require('jsonwebtoken');
const JWT_SECRET = require('../config/jwtSecret');
const COOKIE_NAME = 'admin_session';

function readCookie(cookieHeader, name) {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(';')) {
        const separator = part.indexOf('=');
        if (separator < 0) continue;
        if (part.slice(0, separator).trim() !== name) continue;
        try { return decodeURIComponent(part.slice(separator + 1).trim()); }
        catch (_) { return null; }
    }
    return null;
}

module.exports = (req, res, next) => {
    const token = readCookie(req.headers.cookie, COOKIE_NAME);
    if (!token) return res.redirect(302, '/login.html?mode=admin');

    try {
        const user = jwt.verify(token, JWT_SECRET);
        if (user.role !== 'admin') return res.redirect(302, '/login.html?mode=admin');
        req.adminUser = user;
        return next();
    } catch (_) {
        return res.redirect(302, '/login.html?mode=admin');
    }
};

module.exports.COOKIE_NAME = COOKIE_NAME;
