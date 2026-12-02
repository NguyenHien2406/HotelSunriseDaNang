const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/config/database');
const bookingController = require('../src/controllers/bookingController');

const originalExecute = pool.execute;
const originalGetConnection = pool.getConnection;
afterEach(() => {
    pool.execute = originalExecute;
    pool.getConnection = originalGetConnection;
});

function responseMock() {
    return {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
}

function transactionMock(responses) {
    const calls = [];
    const connection = {
        calls,
        committed: false,
        rolledBack: false,
        released: false,
        async beginTransaction() { calls.push({ type: 'begin' }); },
        async execute(sql, params) {
            calls.push({ sql, params });
            const next = responses.shift();
            if (next instanceof Error) throw next;
            return next || [{ affectedRows: 1, insertId: 901 }, []];
        },
        async commit() { this.committed = true; },
        async rollback() { this.rolledBack = true; },
        release() { this.released = true; }
    };
    pool.getConnection = async () => connection;
    return connection;
}

test('customer booking list is scoped to the authenticated customer', async () => {
    let query;
    let params;
    pool.execute = async (sql, values) => { query = sql; params = values; return [[{ booking_id: 3 }], []]; };
    const res = responseMock();

    await bookingController.getUserBookings({ user: { user_id: 27 } }, res);

    assert.match(query, /WHERE user_id = \?/);
    assert.deepEqual(params, [27]);
    assert.equal(res.body.data[0].booking_id, 3);
});

test('customer booking detail cannot return another customer’s order', async () => {
    let query;
    let params;
    pool.execute = async (sql, values) => {
        query = sql;
        params = values;
        return [[], []];
    };
    const res = responseMock();

    await bookingController.getUserBookingDetail({ params: { id: 'SR-123456' }, user: { user_id: 27 } }, res);

    assert.match(query, /user_id = \?/);
    assert.deepEqual(params, ['SR-123456', 'SR-123456', 27]);
    assert.equal(res.statusCode, 404);
});

test('admin booking list applies status and customer/order search filters', async () => {
    let query;
    let params;
    pool.execute = async (sql, values) => {
        query = sql;
        params = values;
        return [[{ booking_id: 11, booking_code: 'SR-123456' }], []];
    };
    const res = responseMock();

    await bookingController.getAdminBookings({ query: { status: 'pending', search: 'SR-123' } }, res);

    assert.match(query, /b\.booking_status = \?/);
    assert.match(query, /b\.booking_code LIKE \?/);
    assert.match(query, /u\.full_name LIKE \?/);
    assert.deepEqual(params, ['pending', '%SR-123%', '%SR-123%', '%SR-123%', '%SR-123%']);
    assert.equal(res.body.count, 1);
});

test('admin booking detail returns customer fields and status history', async () => {
    let call = 0;
    pool.execute = async () => {
        call += 1;
        return call === 1
            ? [[{ booking_id: 11, customer_name: 'Nguyen An', customer_note: 'Tầng cao' }], []]
            : [[{ status: 'pending', note: 'Khách gửi đơn.' }], []];
    };
    const res = responseMock();

    await bookingController.getAdminBookingDetail({ params: { id: '11' } }, res);

    assert.equal(res.body.data.customer_name, 'Nguyen An');
    assert.equal(res.body.data.customer_note, 'Tầng cao');
    assert.equal(res.body.data.history[0].status, 'pending');
});

test('booking creation rejects overlapping reserved dates and accepts a released cancelled room', async (t) => {
    await t.test('overlap is rejected', async () => {
        const connection = transactionMock([ [[{ booking_id: 6 }], []] ]);
        const res = responseMock();
        await bookingController.createBooking({
            user: { user_id: 27 },
            body: { roomName: 'Deluxe', checkIn: '2027-01-10', checkOut: '2027-01-12', rooms: 1, totalPrice: 1000 }
        }, res);
        assert.equal(res.statusCode, 409);
        assert.equal(connection.rolledBack, true);
    });
    await t.test('a cancelled booking no longer occupies the room dates', async () => {
        const connection = transactionMock([
            [[], []],
            [{ insertId: 31 }, []],
            [{ affectedRows: 1 }, []]
        ]);
        const res = responseMock();
        await bookingController.createBooking({
            user: { user_id: 27 },
            body: { roomName: 'Deluxe', checkIn: '2027-01-10', checkOut: '2027-01-12', rooms: 1, totalPrice: 1000, note: 'Tầng cao nếu có.' }
        }, res);
        assert.equal(res.statusCode, 201);
        assert.equal(connection.committed, true);
        assert.deepEqual(connection.calls[1].params.slice(1, 5), ['pending', 'confirmed', 'paid', 'checked_in']);
        assert.equal(connection.calls[2].params[9], 'Tầng cao nếu có.');
    });
});

test('admin confirms a pending order and records the status change', async () => {
    const connection = transactionMock([
        [[{ booking_id: 11, room_name: 'Deluxe', check_in: '2027-01-10', check_out: '2027-01-12', booking_status: 'pending' }], []],
        [[], []],
        [{ affectedRows: 1 }, []],
        [{ affectedRows: 1 }, []]
    ]);
    const res = responseMock();

    await bookingController.confirmAdminBooking({ params: { id: 11 }, user: { user_id: 4 } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(connection.committed, true);
    assert.equal(connection.released, true);
    assert.equal(connection.calls.at(-1).params[1], 'confirmed');
    assert.equal(connection.calls.at(-1).params[3], 4);
});

test('admin confirmation is rejected when another active booking overlaps', async () => {
    const connection = transactionMock([
        [[{ booking_id: 11, room_name: 'Deluxe', check_in: '2027-01-10', check_out: '2027-01-12', booking_status: 'pending' }], []],
        [[{ booking_id: 12, booking_code: 'SR-123456' }], []]
    ]);
    const res = responseMock();

    await bookingController.confirmAdminBooking({ params: { id: 11 }, user: { user_id: 4 } }, res);

    assert.equal(res.statusCode, 409);
    assert.equal(connection.rolledBack, true);
    assert.equal(connection.calls.some((call) => typeof call.sql === 'string' && call.sql.startsWith('UPDATE')), false);
});

test('confirmation rejects missing and already processed orders', async (t) => {
    await t.test('missing order', async () => {
        const connection = transactionMock([ [[], []] ]);
        const res = responseMock();
        await bookingController.confirmAdminBooking({ params: { id: 99 }, user: { user_id: 4 } }, res);
        assert.equal(res.statusCode, 404);
        assert.equal(connection.rolledBack, true);
    });
    await t.test('order already confirmed', async () => {
        const connection = transactionMock([ [[{ booking_id: 11, booking_status: 'confirmed' }], []] ]);
        const res = responseMock();
        await bookingController.confirmAdminBooking({ params: { id: 11 }, user: { user_id: 4 } }, res);
        assert.equal(res.statusCode, 409);
        assert.equal(connection.rolledBack, true);
    });
});

test('admin cancellation requires a reason and records it while releasing the booking', async () => {
    const missingReasonResponse = responseMock();
    await bookingController.cancelAdminBooking({ params: { id: 11 }, body: {}, user: { user_id: 4 } }, missingReasonResponse);
    assert.equal(missingReasonResponse.statusCode, 400);

    const connection = transactionMock([
        [[{ booking_id: 11, booking_status: 'pending' }], []],
        [{ affectedRows: 1 }, []],
        [{ affectedRows: 1 }, []]
    ]);
    const res = responseMock();
    await bookingController.cancelAdminBooking({ params: { id: 11 }, body: { reason: 'Khách yêu cầu hủy.' }, user: { user_id: 4 } }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(connection.committed, true);
    assert.match(connection.calls[1].sql, /cancellation_reason/);
    assert.equal(connection.calls[1].params[0], 'Khách yêu cầu hủy.');
    assert.equal(connection.calls[2].params[1], 'cancelled');
});

test('admin cannot cancel a processed order or a missing order', async (t) => {
    await t.test('already confirmed', async () => {
        const connection = transactionMock([ [[{ booking_id: 11, booking_status: 'confirmed' }], []] ]);
        const res = responseMock();
        await bookingController.cancelAdminBooking({ params: { id: 11 }, body: { reason: 'Hủy theo yêu cầu.' }, user: { user_id: 4 } }, res);
        assert.equal(res.statusCode, 409);
        assert.equal(connection.rolledBack, true);
    });
    await t.test('not found', async () => {
        const connection = transactionMock([ [[], []] ]);
        const res = responseMock();
        await bookingController.cancelAdminBooking({ params: { id: 99 }, body: { reason: 'Hủy theo yêu cầu.' }, user: { user_id: 4 } }, res);
        assert.equal(res.statusCode, 404);
        assert.equal(connection.rolledBack, true);
    });
});
