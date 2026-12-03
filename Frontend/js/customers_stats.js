// =========================================
// HOTEL SUNRISE - CUSTOMERS STATISTICS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

let bookingsCache = [];
let usersCache = [];
let currentAdmin = null;
let segmentFilter = "all"; // "all" | "returning" | "new"
let customerSearch = "";
let spendChartInst = null;
let monthlyChartInst = null;

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function safeParseJSON(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) ?? fallback) : fallback;
    } catch {
        return fallback;
    }
}

function getToken() {
    return localStorage.getItem("token") || "";
}

function getCurrentUser() {
    const u = safeParseJSON("user", null) || safeParseJSON("sunriseProfile", null);
    if (!u || typeof u !== "object") return null;
    const id = u.user_id ?? u.id ?? null;
    const name = u.full_name || u.fullName || u.fullname || u.username || "";
    if (id == null && !name && !u.email) return null;
    return { ...u, user_id: id, full_name: name || "Người dùng" };
}

function isAdmin(user) {
    return String(user?.role || "").trim().toLowerCase() === "admin";
}

function parseAmount(val) {
    if (typeof val === "number") return Number.isFinite(val) ? val : 0;
    if (!val) return 0;
    const n = Number(String(val).replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : 0;
}

function formatVND(val) {
    const n = Number(val);
    return (Number.isFinite(n) ? Math.round(n) : 0).toLocaleString("vi-VN") + "đ";
}

function isCancelledBooking(item) {
    const st = String(item.booking_status || item.status || "").trim().toLowerCase();
    return ["cancelled", "canceled", "rejected", "failed", "refunded", "expired", "da_huy"].includes(st);
}

function renderDateHeader() {
    const el = document.getElementById("currentDateText");
    if (!el) return;
    const s = new Date().toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    });
    el.textContent = s.charAt(0).toUpperCase() + s.slice(1);
}

function renderAdminInfo(user) {
    const name = user.full_name || user.username || "Quản trị viên";
    setText("adminName", name);
    setText("adminRole", user.username ? `Admin • @${user.username}` : "Admin");
    const av = document.getElementById("adminAvatar");
    if (av && (user.avatar || user.avatar_url)) av.src = user.avatar || user.avatar_url;
}

function aggregateCustomers() {
    const map = new Map();
    const now = new Date();
    const currMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

    (Array.isArray(usersCache) ? usersCache : []).forEach((u) => {
        if (String(u?.role || "user").trim().toLowerCase() === "admin") return;
        const uid = u?.user_id ?? u?.id;
        if (uid == null) return;
        const key = `id:${uid}`;
        const created = u.created_at ? new Date(u.created_at) : null;
        const createdMonth = created && !Number.isNaN(created.getTime())
            ? `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, "0")}`
            : "";

        map.set(key, {
            key,
            name: u.full_name || u.fullName || u.username || u.email || `Khách #${uid}`,
            username: u.username ? `@${u.username}` : "",
            phone: u.phone || "--",
            bookingsCount: 0,
            totalSpend: 0,
            firstMonth: createdMonth
        });
    });

    (Array.isArray(bookingsCache) ? bookingsCache : []).forEach((b) => {
        const role = String(b.user_role || b.role || "").trim().toLowerCase();
        if (role === "admin") return;
        if (currentAdmin?.user_id != null && b.user_id != null && String(b.user_id) === String(currentAdmin.user_id)) {
            return;
        }

        const rawId = b.user_id ?? b.customer_id ?? null;
        const phone = b.customer_phone || b.contact_phone || b.phone || "";
        const uname = b.customer_username || "";
        const name = b.customer_full_name || b.contact_name || b.full_name || uname || "Khách hàng";
        const key = rawId != null ? `id:${rawId}` : (phone ? `ph:${phone}` : `nm:${name.toLowerCase()}`);

        const rawDate = b.created_at || b.check_in || "";
        const d = rawDate ? new Date(rawDate) : null;
        const mKey = d && !Number.isNaN(d.getTime())
            ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
            : "";

        if (!map.has(key)) {
            map.set(key, {
                key,
                name,
                username: uname ? `@${uname}` : "",
                phone: phone || "--",
                bookingsCount: 0,
                totalSpend: 0,
                firstMonth: mKey
            });
        }

        const entry = map.get(key);
        if (!entry.phone || entry.phone === "--") entry.phone = phone || "--";
        if (!entry.username && uname) entry.username = `@${uname}`;
        entry.bookingsCount += 1;
        if (!isCancelledBooking(b)) {
            entry.totalSpend += parseAmount(b.total_amount ?? b.totalPrice ?? 0);
        }
        if (mKey && (!entry.firstMonth || mKey < entry.firstMonth)) {
            entry.firstMonth = mKey;
        }
    });

    return Array.from(map.values())
        .map((c) => ({
            ...c,
            isReturning: c.bookingsCount >= 2,
            isNewThisMonth: c.firstMonth === currMonthKey
        }))
        .sort((a, b) => b.totalSpend - a.totalSpend || b.bookingsCount - a.bookingsCount);
}

function renderCustomerKpis(customers) {
    const total = customers.length;
    const newCount = customers.filter((c) => c.isNewThisMonth).length;
    const retCount = customers.filter((c) => c.isReturning).length;
    const retPct = total > 0 ? ((retCount / total) * 100).toFixed(1) : "0.0";
    const totalSpend = customers.reduce((s, c) => s + c.totalSpend, 0);
    const avgSpend = total > 0 ? totalSpend / total : 0;

    setText("statTotalCustomers", String(total));
    setText("statNewCustomers", String(newCount));
    setText("statReturningCustomers", String(retCount));
    setText("noteReturningCustomers", `${retPct}% tổng khách hàng`);
    setText("statAvgSpendPerCustomer", formatVND(avgSpend));
}

function renderCustomerCharts(customers) {
    const topCanvas = document.getElementById("topCustomerSpendChart");
    const monthCanvas = document.getElementById("customerMonthlyChart");
    if (typeof Chart === "undefined") return;

    if (topCanvas) {
        if (spendChartInst) spendChartInst.destroy();
        const top5 = customers.slice(0, 5);
        spendChartInst = new Chart(topCanvas.getContext("2d"), {
            type: "bar",
            data: {
                labels: top5.map((c) => c.name),
                datasets: [{
                    label: "Tổng chi tiêu",
                    data: top5.map((c) => c.totalSpend),
                    backgroundColor: "#2563eb",
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => ` ${formatVND(ctx.parsed.y)}` } }
                },
                scales: {
                    y: { beginAtZero: true, ticks: { callback: (v) => formatVND(v) } },
                    x: { grid: { display: false } }
                }
            }
        });
    }

    if (monthCanvas) {
        if (monthlyChartInst) monthlyChartInst.destroy();
        const monthMap = new Map();
        customers.forEach((c) => {
            if (!c.firstMonth) return;
            monthMap.set(c.firstMonth, (monthMap.get(c.firstMonth) || 0) + 1);
        });
        const sorted = Array.from(monthMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));

        monthlyChartInst = new Chart(monthCanvas.getContext("2d"), {
            type: "line",
            data: {
                labels: sorted.map(([k]) => {
                    const [y, m] = k.split("-");
                    return `Tháng ${m}/${y}`;
                }),
                datasets: [{
                    label: "Số khách hàng",
                    data: sorted.map(([, v]) => v),
                    borderColor: "#10b981",
                    backgroundColor: "rgba(16, 185, 129, 0.14)",
                    borderWidth: 2,
                    tension: 0.35,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { precision: 0 } },
                    x: { grid: { display: false } }
                }
            }
        });
    }
}

function renderCustomersTable(customers) {
    const tbody = document.getElementById("customersStatsTableBody");
    if (!tbody) return;

    const kw = customerSearch.trim().toLowerCase();
    const list = customers.filter((c) => {
        if (segmentFilter === "returning" && !c.isReturning) return false;
        if (segmentFilter === "new" && !c.isNewThisMonth) return false;
        if (!kw) return true;
        return `${c.name} ${c.username} ${c.phone}`.toLowerCase().includes(kw);
    });

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-td">Không tìm thấy khách hàng phù hợp.</td></tr>`;
        return;
    }

    tbody.innerHTML = list.map((c, idx) => {
        const badge = c.isReturning
            ? `<span class="seg-badge seg-vip">Quay lại</span>`
            : `<span class="seg-badge seg-new">Khách mới</span>`;
        return `
            <tr>
                <td><strong>${idx + 1}</strong></td>
                <td><strong>${c.name}</strong></td>
                <td>${c.username || "--"}</td>
                <td>${c.phone}</td>
                <td>${c.bookingsCount}</td>
                <td><strong>${formatVND(c.totalSpend)}</strong></td>
                <td>${badge}</td>
            </tr>
        `;
    }).join("");
}

function updateCustomersView() {
    const customers = aggregateCustomers();
    renderCustomerKpis(customers);
    renderCustomerCharts(customers);
    renderCustomersTable(customers);
}

async function fetchArr(urls, headers, keys) {
    for (const url of urls) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            if (Array.isArray(data)) return data;
            for (const k of keys) {
                if (Array.isArray(data?.[k])) return data[k];
            }
        } catch {
            // thử endpoint tiếp theo
        }
    }
    return null;
}

async function syncCustomersData() {
    bookingsCache = safeParseJSON("userBookings", []);
    updateCustomersView();

    const token = getToken();
    if (!token) return;

    const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };
    const [apiBookings, apiUsers] = await Promise.all([
        fetchArr([`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`], headers, ["data", "bookings"]),
        fetchArr([`${API_BASE_URL}/auth/users`], headers, ["users", "data"])
    ]);

    if (Array.isArray(apiBookings)) {
        bookingsCache = apiBookings;
        localStorage.setItem("userBookings", JSON.stringify(apiBookings));
    }
    if (Array.isArray(apiUsers)) {
        usersCache = apiUsers;
    }
    updateCustomersView();
}

function bindEvents() {
    document.querySelectorAll("#customerSegmentGroup .fpill").forEach((btn) => {
        btn.addEventListener("click", function () {
            document.querySelectorAll("#customerSegmentGroup .fpill").forEach((b) => b.classList.remove("active"));
            this.classList.add("active");
            segmentFilter = this.dataset.segment || "all";
            renderCustomersTable(aggregateCustomers());
        });
    });

    document.getElementById("customerSearchInput")?.addEventListener("input", function () {
        customerSearch = this.value || "";
        renderCustomersTable(aggregateCustomers());
    });

    document.getElementById("btnLogout")?.addEventListener("click", function (e) {
        e.preventDefault();
        if (confirm("Bạn có chắc chắn muốn đăng xuất?")) {
            ["token", "user", "sunriseProfile", "userBookings", "sunriseWallet", "userPayments", "userWalletTxs"]
                .forEach((k) => localStorage.removeItem(k));
            window.location.href = LOGIN_PAGE_URL;
        }
    });
}

document.addEventListener("DOMContentLoaded", function () {
    bindEvents();
    renderDateHeader();

    const user = getCurrentUser();
    if (!user) {
        window.location.href = LOGIN_PAGE_URL;
        return;
    }
    if (!isAdmin(user)) {
        alert("Tài khoản này không có quyền truy cập trang Quản trị!");
        window.location.href = USER_HOME_URL;
        return;
    }

    currentAdmin = user;
    renderAdminInfo(user);
    syncCustomersData();
});