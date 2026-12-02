const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../src/config/database');
const authController = require('../src/controllers/authController');
const JWT_SECRET = require('../src/config/jwtSecret');

const originalExecute = pool.execute;
afterEach(() => { pool.execute = originalExecute; });

function responseMock() {
    return {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        clearCookie(name, options) { this.clearedCookie = { name, options }; return this; }
    };
}

const validRegistration = {
    fullname: 'Nguyen Thi An',
    email: 'an@example.com',
    phone: '0901234567',
    password: 'StrongPass1!'
};

test('registration creates an active user and stores only a bcrypt hash', async () => {
    let insertValues;
    let call = 0;
    pool.execute = async (_query, values) => {
        call += 1;
        if (call === 1) return [[], []];
        insertValues = values;
        return [{ affectedRows: 1 }, []];
    };
    const res = responseMock();

    await authController.register({ body: validRegistration }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(call, 2);
    assert.notEqual(insertValues[1], validRegistration.password);
    assert.equal(await bcrypt.compare(validRegistration.password, insertValues[1]), true);
    assert.equal(insertValues[3], validRegistration.email);
});

test('registration rejects invalid email before accessing the database', async () => {
    pool.execute = async () => { throw new Error('Database should not be queried'); };
    const res = responseMock();

    await authController.register({ body: { ...validRegistration, email: 'not-an-email' } }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.fieldErrors.email, /email/i);
});

test('registration rejects a weak password and reports the password field error', async () => {
    pool.execute = async () => { throw new Error('Database should not be queried'); };
    const res = responseMock();

    await authController.register({ body: { ...validRegistration, password: 'password1' } }, res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.fieldErrors.password, /chữ hoa/i);
});

test('registration rejects an email already in use', async () => {
    pool.execute = async () => [[{
        username: 'an_123456', email: 'AN@example.com', phone: '0911111111'
    }], []];
    const res = responseMock();

    await authController.register({ body: validRegistration }, res);

    assert.equal(res.statusCode, 409);
    assert.match(res.body.fieldErrors.email, /đã được sử dụng/i);
});

test('login accepts a valid email and returns a signed seven-day bearer token', async () => {
    const passwordHash = await bcrypt.hash(validRegistration.password, 4);
    pool.execute = async () => [[{
        user_id: 42,
        username: 'an_123456',
        password_hash: passwordHash,
        full_name: validRegistration.fullname,
        email: validRegistration.email,
        phone: validRegistration.phone,
        role: 'user',
        status: 'active'
    }], []];
    const res = responseMock();

    await authController.login({ body: { usernameOrEmail: validRegistration.email, password: validRegistration.password } }, res);

    assert.equal(res.statusCode, 200);
    const token = jwt.verify(res.body.token, JWT_SECRET);
    assert.equal(token.user_id, 42);
    assert.equal(token.role, 'user');
    assert.equal(token.exp - token.iat, 7 * 24 * 60 * 60);
    assert.equal(res.body.user.password_hash, undefined);
});

test('login rejects an incorrect password', async () => {
    const passwordHash = await bcrypt.hash(validRegistration.password, 4);
    pool.execute = async () => [[{
        user_id: 42, password_hash: passwordHash, role: 'user', status: 'active'
    }], []];
    const res = responseMock();

    await authController.login({ body: { usernameOrEmail: validRegistration.email, password: 'wrong-password' } }, res);

    assert.equal(res.statusCode, 401);
    assert.match(res.body.message, /không chính xác/i);
});
