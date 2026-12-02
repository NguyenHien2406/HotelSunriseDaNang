document.addEventListener("DOMContentLoaded", function () {

    const loginForm = document.getElementById("loginForm");
    const emailInput = document.getElementById("email");
    const passwordInput = document.getElementById("password");
    const rememberMe = document.getElementById("rememberMe");
    const message = document.getElementById("message");
    const loginTitle = document.getElementById('loginTitle');
    const loginDescription = document.getElementById('loginDescription');
    const loginOptions = document.getElementById('loginOptions');
    const loginTabs = document.querySelectorAll('[data-login-mode]');
    const socialSection = document.querySelector('.social-section');
    const registerLink = document.querySelector('.register-link');
    let loginMode = new URLSearchParams(window.location.search).get('mode') === 'admin' ? 'admin' : 'customer';

    function setLoginMode(mode) {
        loginMode = mode;
        const isAdmin = mode === 'admin';
        loginTabs.forEach((tab) => {
            const selected = tab.dataset.loginMode === mode;
            tab.classList.toggle('active', selected);
            tab.setAttribute('aria-selected', String(selected));
        });
        loginTitle.textContent = isAdmin ? 'Đăng nhập quản trị viên' : 'Đăng nhập tài khoản';
        loginDescription.textContent = isAdmin
            ? 'Dành cho nhân viên được cấp quyền quản trị'
            : 'Vui lòng nhập thông tin để tiếp tục';
        emailInput.type = isAdmin ? 'text' : 'email';
        emailInput.placeholder = isAdmin ? 'Tên đăng nhập quản trị hoặc email' : 'Email';
        loginOptions.hidden = isAdmin;
        socialSection.hidden = isAdmin;
        registerLink.hidden = isAdmin;
        message.textContent = '';
        message.className = '';
        if (isAdmin) {
            rememberMe.checked = false;
        } else {
            const savedEmail = localStorage.getItem('rememberedEmail');
            if (savedEmail) {
                emailInput.value = savedEmail;
                rememberMe.checked = true;
            }
        }
    }

    loginTabs.forEach((tab) => tab.addEventListener('click', () => {
        setLoginMode(tab.dataset.loginMode);
        const url = new URL(window.location.href);
        if (loginMode === 'admin') url.searchParams.set('mode', 'admin');
        else url.searchParams.delete('mode');
        window.history.replaceState({}, '', url);
    }));
    setLoginMode(loginMode);

    // Hiện / ẩn mật khẩu
    const toggleButtons = document.querySelectorAll(".toggle-password");

    toggleButtons.forEach(function (button) {

        button.addEventListener("click", function () {

            const targetId = button.dataset.target;
            const input = document.getElementById(targetId);
            const icon = button.querySelector("i");

            if (input.type === "password") {

                input.type = "text";

                icon.classList.remove("fa-eye-slash");
                icon.classList.add("fa-eye");

                button.setAttribute("aria-label", "Ẩn mật khẩu");

            } else {

                input.type = "password";

                icon.classList.remove("fa-eye");
                icon.classList.add("fa-eye-slash");

                button.setAttribute("aria-label", "Hiện mật khẩu");
            }

        });

    });

    // Lấy tài khoản đã ghi nhớ
    const savedEmail = loginMode === 'customer' ? localStorage.getItem("rememberedEmail") : null;
    if (savedEmail) {
        emailInput.value = savedEmail;
        rememberMe.checked = true;
    }

    // Xử lý đăng nhập thực tế kết nối Backend API
    loginForm.addEventListener("submit", async function (event) {

        event.preventDefault();

        const usernameOrEmail = emailInput.value.trim();
        const password = passwordInput.value;

        message.textContent = "";
        message.className = "";

        // Kiểm tra dữ liệu
        if (usernameOrEmail === "" || password === "") {
            message.textContent = "Vui lòng nhập đầy đủ thông tin.";
            message.className = "error";
            return;
        }

        // Kiểm tra ghi nhớ đăng nhập
        if (loginMode === 'customer' && rememberMe.checked) {
            localStorage.setItem("rememberedEmail", usernameOrEmail);
        } else if (loginMode === 'customer') {
            localStorage.removeItem("rememberedEmail");
        }

        try {
            message.textContent = "Đang kết nối đến máy chủ...";
            message.className = "info";

            const endpoint = loginMode === 'admin' ? '/api/auth/admin-login' : '/api/auth/login';
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ usernameOrEmail, password })
            });

            const data = await response.json();

            if (response.ok) {
                    if (loginMode === 'customer' && data.user.role === 'admin') {
                        message.textContent = 'Đây là tài khoản quản trị. Vui lòng chọn mục Quản trị viên.';
                        message.className = 'error';
                        return;
                    }
                    message.textContent = "Đăng nhập thành công! Đang chuyển hướng...";
                    message.className = "success";

                    // --- QUAN TRỌNG: KIỂM TRA ĐỔI TÀI KHOẢN ---
                    let oldUser = {};
                    try { oldUser = JSON.parse(localStorage.getItem('user') || '{}'); } catch (_) {}
                    const newUserId = data.user.user_id || data.user.id; // Tùy thuộc vào khóa chính trả về từ DB của bạn (user_id hoặc id)

                    if (oldUser.user_id !== newUserId && oldUser.id !== newUserId) {
                        // Nếu đăng nhập tài khoản khác với tài khoản trước đó, xóa sạch cache dữ liệu cũ
                        localStorage.removeItem('userBookings');
                        localStorage.removeItem('sunriseWallet');
                        localStorage.removeItem('userPayments');
                        localStorage.removeItem('userWalletTxs');
                    }

                    // Lưu JWT Token và thông tin user mới vào localStorage
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user));
                    localStorage.setItem('sunriseProfile', JSON.stringify(data.user));
                    if (data.user.role === 'admin') {
                        localStorage.removeItem('sunriseProfile');
                        localStorage.removeItem('userBookings');
                        localStorage.removeItem('sunriseWallet');
                        localStorage.removeItem('userPayments');
                        localStorage.removeItem('userWalletTxs');
                    }

                    // Chuyển hướng sau 1 giây dựa vào role
                    setTimeout(() => {
                        if (data.user.role === 'admin') {
                            window.location.href = './Frontend/admin/dashboard.html';
                        } else {
                            window.location.href = 'index.html';
                        }
                    }, 1000);

            } else {
                message.textContent = data.message || "Tài khoản hoặc mật khẩu không chính xác!";
                message.className = "error";
            }

        } catch (error) {
            console.error("Lỗi kết nối:", error);
            message.textContent = "Không thể kết nối đến máy chủ Backend!";
            message.className = "error";
        }

    });

    // Quên mật khẩu
    const forgotPassword = document.getElementById("forgotPassword");

    if (forgotPassword) {
        forgotPassword.addEventListener("click", function (event) {
            event.preventDefault();
            alert("Chức năng quên mật khẩu sẽ được phát triển sau.");
        });
    }

});
