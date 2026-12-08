// =========================================
// HOTEL SUNRISE - ROOMIFY STYLE DASHBOARD JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

let cachedBookings = [];
let cachedRooms = [];
let cachedUsersMap = new Map();
let cachedAdmin = null;
let trendChart = null;
let searchKeyword = "";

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
    return localStorage.getItem("token") || localStorage.getItem("authToken") || "";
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

function isNonAdminRole(role) {
    const r = String(role || "user").trim().toLowerCase();
    return r !== "admin" && r !== "staff" && r !== "manager";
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

function formatShortDate(raw) {
    if (!raw) return "--";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw).split("T")[0];
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function renderDateBadge() {
    const el = document.getElementById("currentDateBadge");
    if (!el) return;
    el.textContent = new Date().toLocaleDateString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    });
}

function renderHeader(user) {
    const name = user.full_name || user.username || "Quản trị viên";
    setText("adminName", name);
    setText("adminRole", user.username ? `Admin • @${user.username}` : "Admin");
    const avatar = document.getElementById("adminAvatar");
    if (avatar && (user.avatar || user.avatar_url)) {
        avatar.src = user.avatar || user.avatar_url;
    }
}

function classifyStatus(item) {
    const st = String(item.booking_status || item.status || "").trim().toLowerCase();
    if (["completed", "checked_out", "delivered", "success", "succeeded"].includes(st)) return "completed";
    if (["paid", "checked_in", "active", "in_use", "confirmed"].includes(st)) return "active";
    if (["pending", "confirming", "waiting", "unpaid", ""].includes(st)) return "pending";
    if (["cancelled", "canceled", "rejected", "failed", "refunded", "expired"].includes(st)) return "cancelled";
    return "pending";
}

function isUserAccountBooking(item, usersMap, adminUser) {
    const uid = item.user_id ?? item.customer_id ?? null;
    const mapped = uid != null && uid !== "" ? usersMap.get(String(uid)) : null;
    const role = String(item.user_role || item.role || mapped?.role || "user").trim().toLowerCase();
    if (role === "admin") return false;
    if (adminUser?.user_id != null && uid != null && String(uid) === String(adminUser.user_id)) {
        return false;
    }
    return true;
}

function renderPendingNotifications(bookings, usersMap, adminUser) {
    const listEl = document.getElementById("notifPendingList");
    const badgeEl = document.getElementById("notifBadge");
    const subEl = document.getElementById("notifSubCount");
    if (!listEl) return;

    const pendingList = (Array.isArray(bookings) ? bookings : [])
        .filter((item) => isUserAccountBooking(item, usersMap, adminUser))
        .filter((item) => classifyStatus(item) === "pending")
        .sort((a, b) => {
            const tA = new Date(a.created_at || 0).getTime() || Number(a.booking_id ?? a.id ?? 0);
            const tB = new Date(b.created_at || 0).getTime() || Number(b.booking_id ?? b.id ?? 0);
            return tB - tA;
        });

    if (badgeEl) {
        if (pendingList.length > 0) {
            badgeEl.textContent = pendingList.length > 99 ? "99+" : String(pendingList.length);
            badgeEl.style.display = "inline-block";
        } else {
            badgeEl.style.display = "none";
        }
    }

    if (subEl) {
        subEl.textContent = `${pendingList.length} đơn đang chờ`;
    }

    if (pendingList.length === 0) {
        listEl.innerHTML = `<div class="notif-empty">Hiện không có đơn đặt phòng nào chờ xác nhận.</div>`;
        return;
    }

    listEl.innerHTML = pendingList.slice(0, 8).map((item) => {
        const id = item.booking_id ?? item.id ?? item.booking_code;
        const code = item.booking_code || `#${id}`;
        const uid = item.user_id ?? item.customer_id ?? null;
        const mapped = uid != null && uid !== "" ? usersMap.get(String(uid)) : null;
        const customer = item.customer_full_name || item.contact_name || mapped?.name || item.customer_username || "Khách hàng";
        const roomName = item.room_name || "Phòng Sunrise";
        const amount = formatVND(item.total_amount ?? item.totalPrice ?? 0);
        const dates = `${formatShortDate(item.check_in)} - ${formatShortDate(item.check_out)}`;

        return `
            <div class="notif-item">
                <div class="notif-item-top">
                    <strong>${escapeHtml(customer)} &middot; ${escapeHtml(code)}</strong>
                    <strong class="notif-item-amount">${escapeHtml(amount)}</strong>
                </div>
                <div class="notif-item-meta">${escapeHtml(roomName)} (${escapeHtml(dates)})</div>
                <div class="notif-item-actions">
                    <button type="button" class="notif-btn-confirm" data-notif-act="confirm" data-id="${escapeHtml(id)}">Xác nhận</button>
                    <button type="button" class="notif-btn-cancel" data-notif-act="cancel" data-id="${escapeHtml(id)}">Hủy</button>
                </div>
            </div>
        `;
    }).join("");
}

async function handleNotifBookingAction(bookingId, action) {
    const token = getToken();
    if (!token || !bookingId) return;

    const reqCfg = action === "confirm"
        ? { url: `${API_BASE_URL}/bookings/${bookingId}/confirm`, method: "POST" }
        : { url: `${API_BASE_URL}/bookings/${bookingId}/cancel`, method: "PUT" };

    try {
        const res = await fetch(reqCfg.url, {
            method: reqCfg.method,
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
            alert(data.message || "Không thể xử lý đơn đặt phòng.");
            return;
        }
        await syncAllData();
    } catch {
        alert("Lỗi kết nối đến máy chủ.");
    }
}

function renderRecentBookings(bookings, usersMap, adminUser) {
    const container = document.getElementById("recentBookingsList");
    if (!container) return;

    const kw = searchKeyword.trim().toLowerCase();
    const list = (Array.isArray(bookings) ? bookings : [])
        .filter((item) => isUserAccountBooking(item, usersMap, adminUser))
        .filter((item) => {
            if (!kw) return true;
            const uid = item.user_id ?? item.customer_id ?? null;
            const mapped = uid != null && uid !== "" ? usersMap.get(String(uid)) : null;
            const hay = [
                item.booking_code,
                item.room_name,
                item.customer_full_name,
                item.contact_name,
                item.customer_username,
                mapped?.name,
                mapped?.username
            ].filter(Boolean).join(" ").toLowerCase();
            return hay.includes(kw);
        })
        .sort((a, b) => Number(b.booking_id ?? b.id ?? 0) - Number(a.booking_id ?? a.id ?? 0));

    if (list.length === 0) {
        container.innerHTML = `<p class="muted-text">Chưa có đơn đặt phòng nào của người dùng (user).</p>`;
        return;
    }

    const badgeMap = {
        pending: { text: "Chờ xác nhận", cls: "st-pending" },
        active: { text: "Đang sử dụng", cls: "st-active" },
        completed: { text: "Hoàn tất", cls: "st-done" },
        cancelled: { text: "Đã hủy", cls: "st-pending" }
    };

    container.innerHTML = list.slice(0, 6).map((item) => {
        const bkt = classifyStatus(item);
        const st = badgeMap[bkt] || badgeMap.pending;
        const uid = item.user_id ?? item.customer_id ?? null;
        const mapped = uid != null && uid !== "" ? usersMap.get(String(uid)) : null;
        const name = item.customer_full_name || item.contact_name || item.full_name || mapped?.name || item.customer_username || "Khách hàng";
        const username = item.customer_username || mapped?.username || "";
        const phone = item.customer_phone || item.contact_phone || item.phone || mapped?.phone || "";
        const infoSub = [username ? `@${username}` : "", phone, item.booking_code, item.room_name || "Phòng Sunrise"]
            .filter(Boolean)
            .join(" • ");
        const amt = parseAmount(item.total_amount ?? item.totalPrice ?? 0);

        return `
            <div class="recent-row">
                <div>
                    <h5>${escapeHtml(name)}</h5>
                    <p>${escapeHtml(infoSub)}</p>
                </div>
                <span class="status-badge ${st.cls}">${st.text}</span>
                <strong>${formatVND(amt)}</strong>
            </div>
        `;
    }).join("");
}

function renderTrendChart(bookings) {
    const canvas = document.getElementById("overviewTrendChart");
    if (!canvas || typeof Chart === "undefined") return;

    const mode = document.getElementById("chartPeriodSelect")?.value || "month";
    const valid = (Array.isArray(bookings) ? bookings : []).filter((b) => classifyStatus(b) !== "cancelled");

    let labels = [];
    let values = [];

    if (mode === "month") {
        labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const counts = new Array(12).fill(0);
        valid.forEach((b) => {
            const raw = b.paid_at || b.created_at || b.check_in;
            if (!raw) return;
            const d = new Date(raw);
            if (!Number.isNaN(d.getTime())) counts[d.getMonth()] += 1;
        });
        values = counts;
    } else {
        const map = new Map();
        valid.forEach((b) => {
            const raw = b.paid_at || b.created_at || b.check_in;
            if (!raw) return;
            const d = new Date(raw);
            if (Number.isNaN(d.getTime())) return;
            const k = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
            map.set(k, (map.get(k) || 0) + 1);
        });
        const entries = Array.from(map.entries()).slice(-10);
        labels = entries.map((e) => e[0]);
        values = entries.map((e) => e[1]);
    }

    if (trendChart) trendChart.destroy();

    trendChart = new Chart(canvas.getContext("2d"), {
        type: "line",
        data: {
            labels,
            datasets: [{
                label: "Số lượt đặt phòng",
                data: values,
                borderColor: "#10b981",
                backgroundColor: "rgba(16, 185, 129, 0.14)",
                borderWidth: 2,
                tension: 0.42,
                fill: true,
                pointRadius: 3,
                pointHoverRadius: 5,
                pointBackgroundColor: "#10b981"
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

function renderHeatmap(bookings) {
    const grid = document.getElementById("bookingHeatmapGrid");
    if (!grid) return;

    const matrix = Array.from({ length: 7 }, () => new Array(7).fill(0));
    (Array.isArray(bookings) ? bookings : []).forEach((b) => {
        if (classifyStatus(b) === "cancelled") return;
        const raw = b.created_at || b.paid_at || b.check_in;
        const d = raw ? new Date(raw) : new Date();
        if (Number.isNaN(d.getTime())) return;
        const dayIdx = (d.getDay() + 6) % 7;
        const slotIdx = Math.min(6, Math.max(0, d.getHours() % 7));
        matrix[slotIdx][dayIdx] += 1;
    });

    const cells = [];
    for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
            const v = matrix[r][c];
            let cls = "";
            if (v > 50) cls = "hm-l3";
            else if (v >= 10) cls = "hm-l2";
            else if (v >= 1) cls = "hm-l1";
            cells.push(`<div class="hm-cell ${cls}" title="${v} đơn">${v > 0 ? v : ""}</div>`);
        }
    }
    grid.innerHTML = cells.join("");
}

function computeTotalCustomers(bookings, usersMap, adminUser) {
    const customerKeys = new Set();

    usersMap.forEach((u, key) => {
        if (u?.is_admin === true || u?.isAdmin === true) return;
        if (!isNonAdminRole(u?.role)) return;
        if (adminUser?.user_id != null && String(key) === String(adminUser.user_id)) return;
        customerKeys.add(`u:${key}`);
    });

    (Array.isArray(bookings) ? bookings : []).forEach((b) => {
        if (!isUserAccountBooking(b, usersMap, adminUser)) return;
        const uid = b.user_id ?? b.customer_id ?? null;
        if (uid != null && String(uid).trim() !== "") {
            customerKeys.add(`u:${String(uid).trim()}`);
            return;
        }
        const fallbackKey = String(b.customer_phone || b.contact_phone || b.phone || b.customer_username || b.customer_email || "")
            .trim()
            .toLowerCase();
        if (fallbackKey) {
            customerKeys.add(`k:${fallbackKey}`);
        }
    });

    return customerKeys.size;
}

function updateDashboardView() {
    const list = Array.isArray(cachedBookings) ? cachedBookings : [];
    const validOrders = list.filter((b) => classifyStatus(b) !== "cancelled");
    const pendingOrders = list.filter((b) => classifyStatus(b) === "pending");
    const activeOrders = list.filter((b) => ["active", "completed"].includes(classifyStatus(b)));

    const totalRevenue = validOrders.reduce((s, b) => s + parseAmount(b.total_amount ?? b.totalPrice ?? 0), 0);
    const bookedRooms = activeOrders.reduce((s, b) => s + (Number(b.rooms_count ?? b.rooms) || 1), 0);

    const roomList = Array.isArray(cachedRooms) ? cachedRooms : [];
    const totalRooms = roomList.length > 0 ? roomList.length : bookedRooms;
    const occupiedRooms = Math.min(totalRooms, bookedRooms);
    const availableRooms = Math.max(0, totalRooms - occupiedRooms);

    const userOrdersCount = list.filter((b) => isUserAccountBooking(b, cachedUsersMap, cachedAdmin)).length;
    const totalCustomers = computeTotalCustomers(list, cachedUsersMap, cachedAdmin);

    setText("statTotalRevenue", formatVND(totalRevenue));
    setText("statTotalBookings", String(list.length));
    setText("statBookingsSub", `${userOrdersCount} đơn của user`);
    setText("statTotalCustomers", String(totalCustomers));

    setText("statTotalRooms", String(totalRooms));
    setText("statOccupiedRooms", String(occupiedRooms));
    setText("statAvailableRooms", String(availableRooms));
    setText("statPendingBookings", String(pendingOrders.length));

    setText("countPendingLegend", String(pendingOrders.length));
    setText("countActiveLegend", String(occupiedRooms));
    setText("countAvailableLegend", String(availableRooms));

    const maxBar = Math.max(1, pendingOrders.length, occupiedRooms, availableRooms);
    const barPending = document.getElementById("barPending");
    const barActive = document.getElementById("barActive");
    const barAvailable = document.getElementById("barAvailable");
    const barCompleted = document.getElementById("barCompleted");
    if (barPending) barPending.style.width = `${Math.round((pendingOrders.length / maxBar) * 100)}%`;
    if (barActive) barActive.style.width = `${Math.round((occupiedRooms / maxBar) * 100)}%`;
    if (barAvailable) barAvailable.style.width = `${Math.round((availableRooms / maxBar) * 100)}%`;
    if (barCompleted) barCompleted.style.width = `${Math.round((availableRooms / maxBar) * 100)}%`;

    const denom = Math.max(1, occupiedRooms + availableRooms);
    const pctIn = Math.round((occupiedRooms / denom) * 100);
    const pctOut = 100 - pctIn;
    setText("pctCheckInText", `${pctIn}%`);
    setText("pctCheckOutText", `${pctOut}%`);
    document.getElementById("ringCheckIn")?.style.setProperty("--pct", `${pctIn}%`);
    document.getElementById("ringCheckOut")?.style.setProperty("--pct", `${pctOut}%`);

    renderPendingNotifications(list, cachedUsersMap, cachedAdmin);
    renderTrendChart(list);
    renderHeatmap(list);
    renderRecentBookings(list, cachedUsersMap, cachedAdmin);
}

function extractArrayByKeys(data, keys) {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== "object") return null;
    for (const k of keys) {
        if (Array.isArray(data[k])) return data[k];
        if (data[k] && typeof data[k] === "object") {
            for (const sub of keys) {
                if (Array.isArray(data[k][sub])) return data[k][sub];
            }
        }
    }
    return null;
}

async function fetchArr(urls, headers, keys) {
    for (const url of urls) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            const arr = extractArrayByKeys(data, keys);
            if (Array.isArray(arr)) return arr;
        } catch {
            // thử url tiếp theo
        }
    }
    return null;
}

function hydrateUsersMapFromLocal() {
    const localSources = [
        safeParseJSON("users", []),
        safeParseJSON("allUsers", []),
        safeParseJSON("customers", [])
    ];
    localSources.forEach((src) => {
        const arr = extractArrayByKeys(src, ["users", "customers", "data"]) || (Array.isArray(src) ? src : []);
        arr.forEach((u) => {
            const uid = u?.user_id ?? u?.id;
            if (uid != null && String(uid).trim() !== "") {
                cachedUsersMap.set(String(uid).trim(), {
                    name: u.full_name || u.fullName || u.username || u.email || `User #${uid}`,
                    username: u.username || "",
                    phone: u.phone || "",
                    role: String(u.role || u.role_name || "user").toLowerCase(),
                    is_admin: Boolean(u.is_admin || u.isAdmin)
                });
            }
        });
    });
}

async function syncAllData() {
    cachedBookings = safeParseJSON("userBookings", []);
    hydrateUsersMapFromLocal();
    updateDashboardView();

    const token = getToken();
    const headers = token
        ? { "Content-Type": "application/json", "Authorization": `Bearer ${token}` }
        : { "Content-Type": "application/json" };

    const [apiBookings, apiRooms, apiUsers] = await Promise.all([
        fetchArr([`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`], headers, ["data", "bookings"]),
        fetchArr([`${API_BASE_URL}/rooms`, `${API_BASE_URL}/products`], headers, ["data", "rooms", "products"]),
        fetchArr([`${API_BASE_URL}/auth/users`, `${API_BASE_URL}/users`, `${API_BASE_URL}/customers`], headers, ["users", "customers", "data"])
    ]);

    if (Array.isArray(apiBookings)) {
        cachedBookings = apiBookings;
        localStorage.setItem("userBookings", JSON.stringify(apiBookings));
    }
    if (Array.isArray(apiRooms)) {
        cachedRooms = apiRooms;
    }
    if (Array.isArray(apiUsers) && apiUsers.length > 0) {
        cachedUsersMap.clear();
        apiUsers.forEach((u) => {
            const uid = u?.user_id ?? u?.id;
            if (uid != null && String(uid).trim() !== "") {
                cachedUsersMap.set(String(uid).trim(), {
                    name: u.full_name || u.fullName || u.username || u.email || `User #${uid}`,
                    username: u.username || "",
                    phone: u.phone || "",
                    role: String(u.role || u.role_name || "user").toLowerCase(),
                    is_admin: Boolean(u.is_admin || u.isAdmin)
                });
            }
        });
    }

    updateDashboardView();
}

function setNotificationOpen(open) {
    const drop = document.getElementById("notifDropdown");
    if (!drop) return;
    drop.classList.toggle("is-open", Boolean(open));
}

function bindNotificationEvents() {
    const wrap = document.getElementById("notifWrap");
    const bell = document.getElementById("btnNotifBell");
    const drop = document.getElementById("notifDropdown");
    const refresh = document.getElementById("btnRefreshNotif");
    const list = document.getElementById("notifPendingList");

    bell?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!drop) return;
        const willOpen = !drop.classList.contains("is-open");
        setNotificationOpen(willOpen);
        if (willOpen) {
            renderPendingNotifications(cachedBookings, cachedUsersMap, cachedAdmin);
        }
    });

    document.addEventListener("click", (e) => {
        if (!wrap || !drop || !drop.classList.contains("is-open")) return;
        if (!wrap.contains(e.target)) {
            setNotificationOpen(false);
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            setNotificationOpen(false);
        }
    });

    refresh?.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        syncAllData();
    });

    list?.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-notif-act][data-id]");
        if (!btn) return;
        e.stopPropagation();
        handleNotifBookingAction(btn.dataset.id, btn.dataset.notifAct);
    });
}

function logoutAdmin(e) {
    if (e) e.preventDefault();
    if (confirm("Bạn có chắc chắn muốn đăng xuất?")) {
        ["token", "authToken", "user", "sunriseProfile", "userBookings", "sunriseWallet", "userPayments", "userWalletTxs"]
            .forEach((k) => localStorage.removeItem(k));
        window.location.href = LOGIN_PAGE_URL;
    }
}

document.addEventListener("DOMContentLoaded", function () {
    bindNotificationEvents();
    document.getElementById("btnLogout")?.addEventListener("click", logoutAdmin);
    document.getElementById("chartPeriodSelect")?.addEventListener("change", () => renderTrendChart(cachedBookings));
    document.getElementById("quickSearchInput")?.addEventListener("input", function () {
        searchKeyword = this.value || "";
        renderRecentBookings(cachedBookings, cachedUsersMap, cachedAdmin);
    });

    renderDateBadge();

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

    cachedAdmin = user;
    renderHeader(user);
    syncAllData();
    setInterval(syncAllData, 30000);
});