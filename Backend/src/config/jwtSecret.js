const secret = process.env.JWT_SECRET;

if (!secret) {
    throw new Error('JWT_SECRET must be configured before the server starts.');
}

module.exports = secret;
