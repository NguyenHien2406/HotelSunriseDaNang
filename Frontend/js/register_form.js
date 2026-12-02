document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('registerForm');
    const message = document.getElementById('message');
    const submitButton = form.querySelector('.register-btn');
    const fields = ['fullname', 'email', 'phone', 'password', 'confirmPassword'];

    const setFieldError = (name, text = '') => {
        const input = document.getElementById(name);
        const error = document.getElementById(`${name}Error`);
        const group = input.closest('.form-group');
        if (error) error.textContent = text;
        group.classList.toggle('has-error', Boolean(text));
        input.setAttribute('aria-invalid', String(Boolean(text)));
    };

    const showPasswordButtons = document.querySelectorAll('.toggle-password');
    showPasswordButtons.forEach((button) => button.addEventListener('click', () => {
        const input = document.getElementById(button.dataset.target);
        const icon = button.querySelector('i');
        const visible = input.type === 'password';
        input.type = visible ? 'text' : 'password';
        icon.classList.toggle('fa-eye', visible);
        icon.classList.toggle('fa-eye-slash', !visible);
        button.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    }));

    fields.forEach((name) => {
        document.getElementById(name).addEventListener('input', () => setFieldError(name));
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        message.textContent = '';
        message.className = '';
        fields.forEach((name) => setFieldError(name));

        const fullname = document.getElementById('fullname').value.trim();
        const email = document.getElementById('email').value.trim().toLowerCase();
        const phone = document.getElementById('phone').value.trim();
        const password = document.getElementById('password').value;
        const confirmPassword = document.getElementById('confirmPassword').value;
        const errors = {};

        if (fullname.length < 2 || fullname.length > 100) errors.fullname = 'Nhập họ tên từ 2 đến 100 ký tự.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Nhập email hợp lệ, ví dụ ten@vidu.com.';
        if (!/^0\d{9,10}$/.test(phone)) errors.phone = 'Số điện thoại cần bắt đầu bằng 0 và có 10 hoặc 11 chữ số.';

        const strongPassword = password.length >= 8
            && /[a-z]/.test(password)
            && /[A-Z]/.test(password)
            && /\d/.test(password)
            && /[^A-Za-z0-9\s]/.test(password)
            && new TextEncoder().encode(password).length <= 72;
        if (!strongPassword) errors.password = 'Mật khẩu cần ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt; tối đa 72 byte.';
        if (password !== confirmPassword) errors.confirmPassword = 'Mật khẩu xác nhận chưa khớp.';

        if (Object.keys(errors).length) {
            Object.entries(errors).forEach(([name, text]) => setFieldError(name, text));
            document.getElementById(Object.keys(errors)[0]).focus();
            return;
        }

        submitButton.disabled = true;
        message.textContent = 'Đang tạo tài khoản…';
        message.className = 'info';
        try {
            const response = await fetch('/api/auth/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fullname, email, phone, password })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                const serverErrors = data.fieldErrors || {};
                Object.entries(serverErrors).forEach(([name, text]) => {
                    if (fields.includes(name)) setFieldError(name, text);
                });
                throw new Error(data.message || 'Đăng ký thất bại. Vui lòng kiểm tra thông tin.');
            }

            message.textContent = data.message || 'Đăng ký thành công. Đang chuyển đến trang đăng nhập…';
            message.className = 'success';
            ['token', 'user', 'sunriseProfile', 'userBookings', 'sunriseWallet', 'userPayments', 'userWalletTxs']
                .forEach((key) => localStorage.removeItem(key));
            setTimeout(() => { window.location.href = 'login.html'; }, 1200);
        } catch (error) {
            message.textContent = error.message === 'Failed to fetch'
                ? 'Không thể kết nối máy chủ. Hãy thử lại sau.'
                : error.message;
            message.className = 'error';
        } finally {
            submitButton.disabled = false;
        }
    });
});
