const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../src/config/database');
const authController = require('../src/controllers/authController');
const requireAdmin = require('../src/middleware/adminMiddleware');
const adminPageMiddleware = require('../src/middleware/adminPageMiddleware');

const JWT_SECRET = require('../src/config/jwtSecret');
const originalExecute = pool.execute;

afterEach(() => {
    pool.execute = originalExecute;
});

function responseMock() {
    return {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        cookie(name, value, options) { this.cookieData = { name, value, options }; return this; },
        clearCookie(name, options) { this.clearedCookie = { name, options }; return this; },
        redirect(code, url) { this.redirectData = { code, url }; return this; }
    };
}

async function adminUser(overrides = {}) {
    return {
        user_id: 17,
        username: 'sunrise-admin',
        password_hash: await bcrypt.hash('correct-password', 4),
        full_name: 'Sunrise Admin',
        email: 'admin@sunrise.test',
        phone: '0900000000',
        role: 'admin',
        status: 'active',
        ...overrides
    };
}

test('admin login accepts an active admin and creates an HttpOnly session cookie', async () => {
    const user = await adminUser();
    pool.execute = async () => [[user], []];
    const res = responseMock();

    await authController.adminLogin({ body: { usernameOrEmail: user.email, password: 'correct-password' } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.user.role, 'admin');
    assert.equal(jwt.verify(res.body.token, JWT_SECRET).role, 'admin');
    assert.equal(res.cookieData.name, 'admin_session');
    assert.equal(res.cookieData.options.httpOnly, true);
    assert.equal(res.cookieData.options.sameSite, 'lax');
});

test('admin login rejects an incorrect password', async () => {
    const user = await adminUser();
    pool.execute = async () => [[user], []];
    const res = responseMock();

    await authController.adminLogin({ body: { usernameOrEmail: user.username, password: 'wrong-password' } }, res);

    assert.equal(res.statusCode, 401);
    assert.equal(res.cookieData, undefined);
});

test('admin login rejects an active customer account', async () => {
    const user = await adminUser({ role: 'user' });
    pool.execute = async () => [[user], []];
    const res = responseMock();

    await authController.adminLogin({ body: { usernameOrEmail: user.email, password: 'correct-password' } }, res);

    assert.equal(res.statusCode, 401);
    assert.equal(res.cookieData, undefined);
});

test('admin login rejects missing credentials before querying the database', async () => {
    pool.execute = async () => { throw new Error('Database should not be queried'); };
    const res = responseMock();

    await authController.adminLogin({ body: { usernameOrEmail: '', password: '' } }, res);

    assert.equal(res.statusCode, 400);
});

test('admin API role middleware rejects customers and allows administrators', () => {
    const denied = responseMock();
    let deniedNext = false;
    requireAdmin({ user: { role: 'user' } }, denied, () => { deniedNext = true; });
    assert.equal(denied.statusCode, 403);
    assert.equal(deniedNext, false);

    let allowedNext = false;
    requireAdmin({ user: { role: 'admin' } }, responseMock(), () => { allowedNext = true; });
    assert.equal(allowedNext, true);
});

test('direct admin page requests redirect without an admin session cookie', () => {
    const res = responseMock();
    adminPageMiddleware({ headers: {} }, res, () => assert.fail('Request must be blocked'));
    assert.deepEqual(res.redirectData, { code: 302, url: '/login.html?mode=admin' });
});

test('direct admin page requests reject customer cookies and allow admin cookies', () => {
    const customerCookie = jwt.sign({ user_id: 8, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
    const denied = responseMock();
    adminPageMiddleware({ headers: { cookie: `admin_session=${customerCookie}` } }, denied, () => assert.fail('Customer must be blocked'));
    assert.equal(denied.redirectData.url, '/login.html?mode=admin');

    const adminCookie = jwt.sign({ user_id: 17, role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });
    const req = { headers: { cookie: `admin_session=${adminCookie}` } };
    let allowed = false;
    adminPageMiddleware(req, responseMock(), () => { allowed = true; });
    assert.equal(allowed, true);
    assert.equal(req.adminUser.role, 'admin');
});

test('admin logout clears the server session cookie', () => {
    const res = responseMock();
    authController.adminLogout({}, res);
    assert.equal(res.clearedCookie.name, 'admin_session');
    assert.equal(res.clearedCookie.options.httpOnly, true);
    assert.equal(res.body.success, true);
});
