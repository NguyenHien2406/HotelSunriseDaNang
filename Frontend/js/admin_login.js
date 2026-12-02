document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('adminLoginForm');
  const usernameInput = document.getElementById('usernameOrEmail');
  const passwordInput = document.getElementById('password');
  const message = document.getElementById('loginMessage');
  const submit = document.getElementById('submitButton');
  const toggle = document.querySelector('.toggle-password');

  const currentUser = (() => {
    try { return JSON.parse(localStorage.getItem('user') || 'null'); }
    catch { return null; }
  })();
  if (localStorage.getItem('token') && currentUser?.role === 'admin') {
    window.location.replace('dashboard.html');
    return;
  }
  // Do not allow a previous customer session to be reused on an admin device.
  localStorage.removeItem('token');
  localStorage.removeItem('user');

  toggle.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    const icon = toggle.querySelector('i');
    icon.classList.toggle('fa-eye', visible);
    icon.classList.toggle('fa-eye-slash', !visible);
    toggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.className = 'message';
    message.textContent = '';
    const usernameOrEmail = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!usernameOrEmail || !password) {
      message.textContent = 'Vui lòng nhập tên đăng nhập và mật khẩu.';
      return;
    }

    submit.disabled = true;
    submit.querySelector('span:first-child').textContent = 'Đang xác thực…';
    try {
      const response = await fetch('/api/auth/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail, password })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Không thể đăng nhập. Vui lòng thử lại.');

      localStorage.setItem('token', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      localStorage.removeItem('sunriseProfile');
      message.className = 'message success';
      message.textContent = 'Đăng nhập thành công. Đang chuyển đến hệ thống…';
      window.location.replace('dashboard.html');
    } catch (error) {
      message.textContent = error.message === 'Failed to fetch'
        ? 'Không thể kết nối máy chủ. Hãy kiểm tra máy chủ đang hoạt động.'
        : error.message;
    } finally {
      submit.disabled = false;
      submit.querySelector('span:first-child').textContent = 'Đăng nhập quản trị';
    }
  });
});
