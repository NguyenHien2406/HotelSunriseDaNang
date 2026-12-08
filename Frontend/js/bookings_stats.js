const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

let bookingsCache = [];
let activeStatusFilter = "all";
let searchQuery = "";
let barChartInst = null;
let donutChartInst = null;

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

function formatShortDate(raw) {
    if (!raw) return "--";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function calcNights(checkIn, checkOut) {
    if (!checkIn || !checkOut) return 1;
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1;
    const diff = Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
}

function getBookingId(item) {
    return item.booking_id ?? item.id ?? item.booking_code ?? "";
}

function getBookingKey(item) {
    return String(item.booking_code || item.booking_id || item.id || "");
}

function mapBookingStatus5(item) {
    const raw = String(item.booking_status || item.status || "").trim().toLowerCase();

    if (["cancelled", "canceled", "rejected", "failed", "refunded", "expired", "da_huy"].includes(raw)) {
        return "cancelled";
    }
    if (["completed", "checked_out", "done", "finished", "da_hoan_thanh"].includes(raw)) {
        return "completed";
    }
    if (["checked_in", "staying", "in_stay", "active", "in_use", "dang_luu_tru"].includes(raw)) {
        return "staying";
    }
    if (["confirmed", "paid", "approved", "da_xac_nhan"].includes(raw)) {
        return "confirmed";
    }
    return "pending";
}

const STATUS_META = {
    pending: { label: "Chờ xác nhận", badgeCls: "b-pending", color: "#f59e0b" },
    confirmed: { label: "Đã xác nhận", badgeCls: "b-confirmed", color: "#2563eb" },
    staying: { label: "Đang lưu trú", badgeCls: "b-staying", color: "#f97316" },
    completed: { label: "Đã hoàn thành", badgeCls: "b-completed", color: "#10b981" },
    cancelled: { label: "Đã hủy", badgeCls: "b-cancelled", color: "#ef4444" }
};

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

function renderStatusCards(counts, total) {
    const denom = Math.max(1, total);
    const keys = [
        { k: "pending", cntId: "cntPending", pctId: "pctPending" },
        { k: "confirmed", cntId: "cntConfirmed", pctId: "pctConfirmed" },
        { k: "staying", cntId: "cntStaying", pctId: "pctStaying" },
        { k: "completed", cntId: "cntCompleted", pctId: "pctCompleted" },
        { k: "cancelled", cntId: "cntCancelled", pctId: "pctCancelled" }
    ];

    keys.forEach(({ k, cntId, pctId }) => {
        const c = counts[k] || 0;
        setText(cntId, String(c));
        const pct = total > 0 ? ((c / denom) * 100).toFixed(1) : "0.0";
        setText(pctId, `${pct}% tổng đơn`);
    });

    setText("totalBookingsChip", `Tổng: ${total}`);
}

function renderCharts(list, counts) {
    const barCanvas = document.getElementById("bookingBarChart");
    const donutCanvas = document.getElementById("bookingStatusDonut");
    if (typeof Chart === "undefined") return;

    if (barCanvas) {
        if (barChartInst) barChartInst.destroy();
        const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
        const activeSeries = new Array(7).fill(0);
        const doneSeries = new Array(7).fill(0);

        list.forEach((b) => {
            const rawDate = b.check_in || b.created_at || b.paid_at;
            if (!rawDate) return;
            const d = new Date(rawDate);
            if (Number.isNaN(d.getTime())) return;
            const idx = (d.getDay() + 6) % 7;
            const st = mapBookingStatus5(b);
            if (st === "completed" || st === "cancelled") {
                doneSeries[idx] += 1;
            } else {
                activeSeries[idx] += 1;
            }
        });

        barChartInst = new Chart(barCanvas.getContext("2d"), {
            type: "bar",
            data: {
                labels: days,
                datasets: [
                    {
                        label: "Chờ xác nhận / Đã xác nhận / Đang lưu trú",
                        data: activeSeries,
                        backgroundColor: "#f97316",
                        borderRadius: 4,
                        barPercentage: 0.72,
                        categoryPercentage: 0.62
                    },
                    {
                        label: "Đã hoàn thành / Đã hủy",
                        data: doneSeries,
                        backgroundColor: "#cbd5e1",
                        borderRadius: 4,
                        barPercentage: 0.72,
                        categoryPercentage: 0.62
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: "#f1f5f9" } },
                    x: { grid: { display: false } }
                }
            }
        });
    }

    if (donutCanvas) {
        if (donutChartInst) donutChartInst.destroy();
        const order = ["pending", "confirmed", "staying", "completed", "cancelled"];
        donutChartInst = new Chart(donutCanvas.getContext("2d"), {
            type: "doughnut",
            data: {
                labels: order.map((k) => STATUS_META[k].label),
                datasets: [{
                    data: order.map((k) => counts[k] || 0),
                    backgroundColor: order.map((k) => STATUS_META[k].color),
                    borderWidth: 2,
                    borderColor: "#ffffff"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "66%",
                plugins: {
                    legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } }
                }
            }
        });
    }
}

function renderActionButtons(item, st) {
    const id = getBookingId(item);

    if (st === "pending" && id) {
        return `
            <div style="display:inline-flex;align-items:center;white-space:nowrap;">
                <button type="button" class="btn-bk-confirm" data-action="confirm" data-id="${id}" style="padding:5px 10px;border:0;border-radius:6px;background:#16a34a;color:#fff;font-size:12px;font-weight:600;cursor:pointer;margin-right:6px;">Xác nhận</button>
                <button type="button" class="btn-bk-cancel" data-action="cancel" data-id="${id}" style="padding:5px 10px;border:0;border-radius:6px;background:#ef4444;color:#fff;font-size:12px;font-weight:600;cursor:pointer;">Hủy</button>
            </div>
        `;
    }

    if (item.room_number) {
        return `<span style="font-size:12px;color:#167443;font-weight:600;">P.${item.room_number}</span>`;
    }
    return `<span style="color:#94a3b8;font-size:12px;">—</span>`;
}

function renderBookingsTable(list) {
    const tbody = document.getElementById("bookingsStatsTableBody");
    if (!tbody) return;

    const kw = searchQuery.trim().toLowerCase();
    const filtered = list.filter((item) => {
        const st = mapBookingStatus5(item);
        if (activeStatusFilter !== "all" && st !== activeStatusFilter) return false;
        if (!kw) return true;
        const hay = [
            item.booking_code,
            item.room_name,
            item.room_type,
            item.room_number,
            item.room_code,
            item.room_floor,
            item.customer_full_name,
            item.contact_name,
            item.customer_username
        ].filter(Boolean).join(" ").toLowerCase();
        return hay.includes(kw);
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="empty-td">Không có đơn đặt phòng nào khớp bộ lọc.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.slice(0, 20).map((item) => {
        const st = mapBookingStatus5(item);
        const meta = STATUS_META[st] || STATUS_META.pending;
        const roomLabel = item.room_type ? `${item.room_name || "Phòng"} (${item.room_type})` : (item.room_name || "Phòng Sunrise");
        const customerName = item.customer_full_name || item.contact_name || item.customer_name || item.customer_username || "Khách hàng";
        const nights = item.nights ?? calcNights(item.check_in, item.check_out);
        const totalAmt = parseAmount(item.total_amount ?? item.totalPrice ?? 0);

        return `
            <tr>
                <td><strong>${roomLabel}</strong></td>
                <td>${customerName}</td>
                <td>${formatShortDate(item.check_in || item.created_at)}</td>
                <td>${formatShortDate(item.check_out)}</td>
                <td>${nights}</td>
                <td><strong>${formatVND(totalAmt)}</strong></td>
                <td><span class="s-badge ${meta.badgeCls}">${meta.label}</span></td>
                <td>${renderActionButtons(item, st)}</td>
            </tr>
        `;
    }).join("");
}

function updateStatsView() {
    const list = Array.isArray(bookingsCache) ? bookingsCache : [];
    const counts = { pending: 0, confirmed: 0, staying: 0, completed: 0, cancelled: 0 };

    list.forEach((item) => {
        const st = mapBookingStatus5(item);
        counts[st] = (counts[st] || 0) + 1;
    });

    renderStatusCards(counts, list.length);
    renderCharts(list, counts);
    renderBookingsTable(list);
}

function setActiveFilterStatus(statusKey) {
    activeStatusFilter = statusKey || "all";

    document.querySelectorAll("#statusFilterGroup .fpill").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.status === activeStatusFilter);
    });

    document.querySelectorAll(".status-stat").forEach((card) => {
        card.classList.toggle("selected", activeStatusFilter !== "all" && card.dataset.filter === activeStatusFilter);
    });

    renderBookingsTable(bookingsCache);
}

function buildAssignedRoomInfo(item) {
    const idStr = String(getBookingId(item)).padStart(3, "0");
    const roomNumber = String(item.room_number || item.roomNumber || "302");
    const floorMatch = roomNumber.match(/\d+/);
    const derivedFloor = floorMatch ? `Tầng ${floorMatch[0][0]}` : "Tầng 3";

    return {
        room_code: item.room_code || (item.room_id ? `MP-${item.room_id}` : `MP-${idStr}`),
        room_name: item.room_name || item.room_type || "Phòng Sunrise Đà Nẵng",
        room_number: roomNumber,
        room_floor: item.room_floor || item.floor || derivedFloor
    };
}

function applyRefundLocally(booking, serverNewBalance) {
    const amount = parseAmount(booking.total_amount ?? booking.totalPrice ?? 0);
    if (amount <= 0) return;

    const rawWallet = safeParseJSON("sunriseWallet", 0);
    const currentBalance = typeof rawWallet === "object" && rawWallet !== null
        ? parseAmount(rawWallet.balance ?? 0)
        : parseAmount(rawWallet);

    const nextBalance = (serverNewBalance !== undefined && serverNewBalance !== null)
        ? Math.max(0, parseAmount(serverNewBalance))
        : currentBalance + amount;

    localStorage.setItem("sunriseWallet", JSON.stringify(
        typeof rawWallet === "object" && rawWallet !== null
            ? { ...rawWallet, balance: nextBalance }
            : nextBalance
    ));

    const txs = safeParseJSON("userWalletTxs", []);
    const list = Array.isArray(txs) ? txs : [];
    list.unshift({
        code: `RF-${Date.now().toString().slice(-6)}`,
        description: `Hoàn tiền hủy đơn ${booking.booking_code || `#${getBookingId(booking)}`}`,
        amount: `+${amount.toLocaleString("vi-VN")}đ`,
        date: new Date().toLocaleString("vi-VN"),
        status: "Hoàn tiền"
    });
    localStorage.setItem("userWalletTxs", JSON.stringify(list));
}

async function callBackendBookingAction(id, action) {
    const token = getToken();
    if (!token) return { ok: true, data: null };
    const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };

    const attempts = action === "confirm"
        ? [
            { url: `${API_BASE_URL}/bookings/${id}/confirm`, method: "POST", body: JSON.stringify({ action: "confirm" }) },
            { url: `${API_BASE_URL}/bookings/${id}/status`, method: "PATCH", body: JSON.stringify({ status: "confirmed" }) }
        ]
        : [
            { url: `${API_BASE_URL}/bookings/${id}/cancel`, method: "PUT", body: JSON.stringify({ action: "cancel" }) },
            { url: `${API_BASE_URL}/bookings/${id}/cancel`, method: "POST", body: JSON.stringify({ action: "cancel" }) },
            { url: `${API_BASE_URL}/bookings/${id}/status`, method: "PATCH", body: JSON.stringify({ status: "cancelled" }) }
        ];

    for (const reqCfg of attempts) {
        try {
            const res = await fetch(reqCfg.url, {
                method: reqCfg.method,
                headers,
                body: reqCfg.body
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok && json.success !== false) {
                return { ok: true, data: json.data || json.booking || json };
            }
            if (res.status === 400 || res.status === 403 || res.status === 404 || res.status === 409) {
                return { ok: false, message: json.message || "Thao tác không hợp lệ." };
            }
        } catch {
        }
    }
    return { ok: false, message: "Không thể kết nối đến máy chủ." };
}

async function handleBookingAction(bookingId, action) {
    const idx = bookingsCache.findIndex((b) => String(getBookingId(b)) === String(bookingId));
    if (idx === -1) return;

    const target = bookingsCache[idx];
    if (mapBookingStatus5(target) !== "pending") return;

    if (action === "confirm") {
        if (!confirm(`Xác nhận đơn đặt phòng của ${target.customer_full_name || target.contact_name || "khách hàng"}?`)) return;

        const apiRes = await callBackendBookingAction(bookingId, "confirm");
        if (!apiRes.ok) {
            alert(apiRes.message || "Không thể xác nhận đơn đặt phòng.");
            return;
        }

        const apiData = apiRes.data || {};
        const assigned = buildAssignedRoomInfo({ ...target, ...apiData });

        bookingsCache[idx] = {
            ...target,
            ...apiData,
            status: "confirmed",
            booking_status: "confirmed",
            ...assigned
        };
        localStorage.setItem("userBookings", JSON.stringify(bookingsCache));
        updateStatsView();
        alert(`Đã xác nhận đơn!\nMã phòng: ${assigned.room_code}\nTên phòng: ${assigned.room_name}\nSố phòng: ${assigned.room_number}\nTầng: ${assigned.room_floor}`);
    } else if (action === "cancel") {
        const refundAmt = parseAmount(target.total_amount ?? target.totalPrice ?? 0);
        if (!confirm(`Hủy đơn đặt phòng này và hoàn lại ${formatVND(refundAmt)} vào ví người dùng?`)) return;

        const apiRes = await callBackendBookingAction(bookingId, "cancel");
        if (!apiRes.ok) {
            alert(apiRes.message || "Không thể hủy đơn đặt phòng.");
            return;
        }

        const apiData = apiRes.data || {};
        bookingsCache[idx] = {
            ...target,
            ...apiData,
            status: "cancelled",
            booking_status: "cancelled",
            refunded: true
        };
        applyRefundLocally(bookingsCache[idx], apiData.newBalance);
        localStorage.setItem("userBookings", JSON.stringify(bookingsCache));
        updateStatsView();
        alert(`Đã hủy đơn và hoàn lại ${formatVND(refundAmt)} vào ví người dùng.`);
    }
}

function mergeServerAndLocalBookings(apiList, localList) {
    const map = new Map();
    const safeLocal = Array.isArray(localList) ? localList : [];
    const safeApi = Array.isArray(apiList) ? apiList : [];

    safeLocal.forEach((item) => {
        const key = getBookingKey(item);
        if (!key) return;
        const st = mapBookingStatus5(item);
        map.set(key, { ...item, status: st, booking_status: st });
    });

    safeApi.forEach((item) => {
        const key = getBookingKey(item);
        if (!key) return;
        const prev = map.get(key);
        const apiSt = mapBookingStatus5(item);
        const prevSt = prev ? mapBookingStatus5(prev) : "pending";

        if (prev && prevSt === "pending" && apiSt !== "pending") {
            map.set(key, { ...item, ...prev, status: "pending", booking_status: "pending" });
        } else {
            const merged = { ...(prev || {}), ...item, status: apiSt, booking_status: apiSt };
            if (apiSt === "confirmed" && !merged.room_code && (prev?.room_code || merged.room_number)) {
                Object.assign(merged, buildAssignedRoomInfo(merged));
            }
            map.set(key, merged);
        }
    });

    return Array.from(map.values()).sort((a, b) => {
        const tA = new Date(a.created_at || a.check_in || 0).getTime() || 0;
        const tB = new Date(b.created_at || b.check_in || 0).getTime() || 0;
        return tB - tA;
    });
}

async function syncBookingsData() {
    const localList = safeParseJSON("userBookings", []);
    bookingsCache = Array.isArray(localList) ? localList : [];
    updateStatsView();

    const token = getToken();
    if (!token) return;

    const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };
    for (const url of [`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`]) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            const arr = Array.isArray(data) ? data : (data.data || data.bookings || null);
            if (Array.isArray(arr)) {
                bookingsCache = mergeServerAndLocalBookings(arr, bookingsCache);
                localStorage.setItem("userBookings", JSON.stringify(bookingsCache));
                updateStatsView();
                return;
            }
        } catch {
        }
    }
}

function bindEvents() {
    document.querySelectorAll("#statusFilterGroup .fpill").forEach((btn) => {
        btn.addEventListener("click", function () {
            setActiveFilterStatus(this.dataset.status || "all");
        });
    });

    document.querySelectorAll(".status-stat").forEach((card) => {
        card.addEventListener("click", function () {
            const key = this.dataset.filter || "all";
            setActiveFilterStatus(activeStatusFilter === key ? "all" : key);
        });
    });

    document.getElementById("bookingsStatsTableBody")?.addEventListener("click", function (e) {
        const btn = e.target.closest("button[data-action][data-id]");
        if (!btn) return;
        handleBookingAction(btn.dataset.id, btn.dataset.action);
    });

    document.getElementById("bookingSearchInput")?.addEventListener("input", function () {
        searchQuery = this.value || "";
        renderBookingsTable(bookingsCache);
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

    renderAdminInfo(user);
    syncBookingsData();
});