// =========================================
// HOTEL SUNRISE - BI REVENUE STATS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

let ordersCache = [];
let mode = "day";        // "day" | "month" | "year"
let chartType = "bar";   // "bar" | "line"
let fromDate = "";
let toDate = "";

let mainChartInst = null;
let weekdayChartInst = null;
const donutInsts = [null, null, null, null];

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

function isValidOrder(item) {
    const st = String(item.booking_status || item.order_status || item.status || "")
        .trim()
        .toLowerCase();
    return !["cancelled", "canceled", "rejected", "failed", "refunded", "expired"].includes(st);
}

function extractDate(item) {
    const raw = item.paid_at || item.created_at || item.updated_at || item.check_in || "";
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
}

function dayKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function yearKey(d) {
    return String(d.getFullYear());
}

function formatLabel(key, m) {
    if (m === "day") {
        const [y, mo, d] = key.split("-");
        return y && mo && d ? `${d}/${mo}/${y}` : key;
    }
    if (m === "month") {
        const [y, mo] = key.split("-");
        return y && mo ? `Tháng ${mo}/${y}` : key;
    }
    return `Năm ${key}`;
}

function getFilteredOrders() {
    return (Array.isArray(ordersCache) ? ordersCache : []).filter((item) => {
        if (!isValidOrder(item)) return false;
        const d = extractDate(item);
        if (!d) return !fromDate && !toDate;
        const dk = dayKey(d);
        if (fromDate && dk < fromDate) return false;
        if (toDate && dk > toDate) return false;
        return true;
    });
}

function groupByMode(orders, m) {
    const map = new Map();
    orders.forEach((item) => {
        const d = extractDate(item) || new Date();
        const k = m === "month" ? monthKey(d) : (m === "year" ? yearKey(d) : dayKey(d));
        const amt = parseAmount(item.total_amount ?? item.totalPrice ?? item.amount ?? 0);
        map.set(k, (map.get(k) || 0) + amt);
    });

    return Array.from(map.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([key, total]) => ({ key, label: formatLabel(key, m), total }));
}

function calcGrowth(curr, prev) {
    const diff = curr - prev;
    if (prev === 0) {
        return {
            diff,
            pctText: curr === 0 ? "0%" : "+100%",
            cls: curr > 0 ? "delta-pos" : "delta-neutral"
        };
    }
    const pct = ((diff / prev) * 100).toFixed(1);
    return {
        diff,
        pctText: `${diff > 0 ? "+" : ""}${pct}%`,
        cls: diff > 0 ? "delta-pos" : (diff < 0 ? "delta-neg" : "delta-neutral")
    };
}

function renderMainChart(series) {
    const canvas = document.getElementById("revenueMainChart");
    if (!canvas || typeof Chart === "undefined") return;
    if (mainChartInst) mainChartInst.destroy();

    const isLine = chartType === "line";
    mainChartInst = new Chart(canvas.getContext("2d"), {
        type: chartType,
        data: {
            labels: series.map((s) => s.label),
            datasets: [{
                label: "Doanh thu",
                data: series.map((s) => s.total),
                backgroundColor: isLine ? "rgba(29, 95, 214, 0.14)" : "#1d5fd6",
                borderColor: "#14439c",
                borderWidth: 2,
                borderRadius: isLine ? 0 : 3,
                tension: 0.35,
                fill: isLine,
                pointRadius: 3.5,
                pointBackgroundColor: "#1d5fd6"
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

function renderWeekdayChart(filtered) {
    const canvas = document.getElementById("weekdayRevenueChart");
    if (!canvas || typeof Chart === "undefined") return;
    if (weekdayChartInst) weekdayChartInst.destroy();

    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const totals = new Array(7).fill(0);

    filtered.forEach((item) => {
        const d = extractDate(item);
        if (!d) return;
        const idx = (d.getDay() + 6) % 7;
        totals[idx] += parseAmount(item.total_amount ?? item.totalPrice ?? item.amount ?? 0);
    });

    weekdayChartInst = new Chart(canvas.getContext("2d"), {
        type: "doughnut",
        data: {
            labels: days,
            datasets: [{
                data: totals,
                backgroundColor: ["#1d5fd6", "#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#0ea5e9", "#1e40af"],
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 10.5 } } },
                tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatVND(ctx.parsed)}` } }
            }
        }
    });
}

function renderMonthComparisonTable(filtered) {
    const monthly = groupByMode(filtered, "month");
    const tbody = document.getElementById("monthCompareTableBody");

    if (monthly.length === 0) {
        setText("kpiLatestMonth", "0đ");
        setText("kpiMonthGrowth", "0%");
        setText("kpiMonthDiff", "0đ");
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="empty-cell">Chưa có dữ liệu doanh thu theo tháng.</td></tr>`;
        return;
    }

    const ascRows = monthly.map((m, i) => {
        const prevTotal = i > 0 ? monthly[i - 1].total : 0;
        const g = i > 0 ? calcGrowth(m.total, prevTotal) : { diff: m.total, pctText: "--", cls: "delta-neutral" };
        return { ...m, prevTotal, ...g };
    });

    const latest = ascRows[ascRows.length - 1];
    setText("kpiLatestMonth", formatVND(latest.total));
    const mGrowthEl = document.getElementById("kpiMonthGrowth");
    if (mGrowthEl) {
        mGrowthEl.textContent = latest.pctText;
        mGrowthEl.className = latest.cls;
    }
    setText("kpiMonthDiff", `${latest.diff > 0 ? "+" : ""}${formatVND(latest.diff)}`);

    if (tbody) {
        tbody.innerHTML = [...ascRows].reverse().map((r) => `
            <tr>
                <td><strong>${r.label}</strong></td>
                <td>${formatVND(r.total)}</td>
                <td>${formatVND(r.prevTotal)}</td>
                <td class="${r.cls}">${r.diff > 0 ? "+" : ""}${formatVND(r.diff)}</td>
                <td class="${r.cls}">${r.pctText}</td>
            </tr>
        `).join("");
    }
}

function renderMonthDonuts(filtered) {
    const monthly = groupByMode(filtered, "month");
    const grandTotal = Math.max(1, monthly.reduce((s, m) => s + m.total, 0));
    const sliceMonths = monthly.slice(-4);

    for (let i = 0; i < 4; i++) {
        if (donutInsts[i]) {
            donutInsts[i].destroy();
            donutInsts[i] = null;
        }
        const canvas = document.getElementById(`donutMonth${i}`);
        const heading = canvas?.closest(".donut-card")?.querySelector("h4");
        if (!canvas || typeof Chart === "undefined") continue;

        const item = sliceMonths[i];
        if (!item) {
            if (heading) heading.textContent = `Tháng ${i + 1} (Trống)`;
            donutInsts[i] = new Chart(canvas.getContext("2d"), {
                type: "doughnut",
                data: {
                    labels: ["Chưa có dữ liệu"],
                    datasets: [{ data: [1], backgroundColor: ["#e2e8f0"], borderWidth: 0 }]
                },
                options: { responsive: true, maintainAspectRatio: false, cutout: "68%", plugins: { legend: { display: false } } }
            });
            continue;
        }

        if (heading) heading.textContent = item.label;
        const rest = Math.max(0, grandTotal - item.total);
        donutInsts[i] = new Chart(canvas.getContext("2d"), {
            type: "doughnut",
            data: {
                labels: [item.label, "Các kỳ khác"],
                datasets: [{
                    data: [item.total, rest],
                    backgroundColor: ["#1d5fd6", "#dbeafe"],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "68%",
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatVND(ctx.parsed)}` } }
                }
            }
        });
    }
}

function renderAll() {
    const filtered = getFilteredOrders();
    const total = filtered.reduce((s, o) => s + parseAmount(o.total_amount ?? o.totalPrice ?? o.amount ?? 0), 0);
    const avg = filtered.length > 0 ? total / filtered.length : 0;

    const series = groupByMode(filtered, mode);
    const lastPeriod = series.length > 0 ? series[series.length - 1].total : 0;
    const prevPeriod = series.length > 1 ? series[series.length - 2].total : 0;
    const periodGrowth = series.length > 1 ? calcGrowth(lastPeriod, prevPeriod) : { pctText: "0%", cls: "delta-neutral" };

    const modeTitle = mode === "day" ? "Doanh thu theo ngày" : (mode === "month" ? "Doanh thu theo tháng" : "Doanh thu theo năm");
    setText("mainChartTitle", modeTitle);
    setText("mainChartTotalBadge", formatVND(total));
    setText("kpiFilteredRevenue", formatVND(total));
    setText("kpiOrderCount", `${filtered.length} đơn`);
    setText("kpiAvgOrder", formatVND(avg));
    setText("kpiModeName", mode === "day" ? "Ngày" : (mode === "month" ? "Tháng" : "Năm"));

    const pGrowthEl = document.getElementById("kpiPeriodGrowth");
    if (pGrowthEl) {
        pGrowthEl.textContent = periodGrowth.pctText;
        pGrowthEl.className = periodGrowth.cls;
    }

    renderMainChart(series);
    renderWeekdayChart(filtered);
    renderMonthComparisonTable(filtered);
    renderMonthDonuts(filtered);
}

async function syncData() {
    ordersCache = safeParseJSON("userBookings", []);
    renderAll();

    const token = getToken();
    if (!token) return;

    const headers = { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };
    for (const url of [`${API_BASE_URL}/bookings`, `${API_BASE_URL}/bookings/all`, `${API_BASE_URL}/orders`]) {
        try {
            const res = await fetch(url, { headers });
            if (!res.ok) continue;
            const data = await res.json();
            const list = Array.isArray(data) ? data : (data.data || data.bookings || data.orders || null);
            if (Array.isArray(list)) {
                ordersCache = list;
                localStorage.setItem("userBookings", JSON.stringify(list));
                renderAll();
                return;
            }
        } catch {
            // thử url tiếp theo
        }
    }
}

function bindControls() {
    document.querySelectorAll("#granularityGroup .mode-btn").forEach((btn) => {
        btn.addEventListener("click", function () {
            document.querySelectorAll("#granularityGroup .mode-btn").forEach((b) => b.classList.remove("active"));
            this.classList.add("active");
            mode = this.dataset.mode || "day";
            renderAll();
        });
    });

    document.querySelectorAll("#chartTypeGroup .mode-btn").forEach((btn) => {
        btn.addEventListener("click", function () {
            document.querySelectorAll("#chartTypeGroup .mode-btn").forEach((b) => b.classList.remove("active"));
            this.classList.add("active");
            chartType = this.dataset.chart === "line" ? "line" : "bar";
            renderAll();
        });
    });

    document.getElementById("btnApplyFilter")?.addEventListener("click", function () {
        fromDate = document.getElementById("fromDateInput")?.value || "";
        toDate = document.getElementById("toDateInput")?.value || "";
        renderAll();
    });

    document.getElementById("btnResetFilter")?.addEventListener("click", function () {
        fromDate = "";
        toDate = "";
        const f = document.getElementById("fromDateInput");
        const t = document.getElementById("toDateInput");
        if (f) f.value = "";
        if (t) t.value = "";
        renderAll();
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
    bindControls();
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
    syncData();
});