const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";
const CHECKOUT_HISTORY_KEY = "sunriseCheckoutHistory";
const CHECKED_OUT_ROOMS_KEY = "sunriseCheckedOutRooms";

const DEFAULT_ROOM_TYPES = [
    { type_id: 1, type_name: "Standard", base_price: 500000, area_m2: 25, count: 30, prefix: "STD", floor: 1 },
    { type_id: 2, type_name: "Superior", base_price: 700000, area_m2: 30, count: 30, prefix: "SUP", floor: 2 },
    { type_id: 3, type_name: "Deluxe", base_price: 1000000, area_m2: 35, count: 30, prefix: "DLX", floor: 3 },
    { type_id: 4, type_name: "Suite", base_price: 1500000, area_m2: 50, count: 30, prefix: "SUI", floor: 4 }
];

const TYPE_NAME_TO_ID = {
    standard: 1,
    superior: 2,
    deluxe: 3,
    suite: 4
};

let cachedRooms = [];
let cachedBookings = [];
let typeBreakdownChart = null;
let filterStatus = "all";
let filterType = "all";
let searchKeyword = "";

const manualGuestByRoomKey = safeParseJSON("sunriseManualRoomGuests", {});
let checkoutHistory = safeParseJSON(CHECKOUT_HISTORY_KEY, []);
let checkedOutRooms = safeParseJSON(CHECKED_OUT_ROOMS_KEY, {});

function saveManualGuests() {
    try {
        localStorage.setItem("sunriseManualRoomGuests", JSON.stringify(manualGuestByRoomKey));
    } catch {}
}

function saveCheckoutHistory() {
    try {
        localStorage.setItem(CHECKOUT_HISTORY_KEY, JSON.stringify(checkoutHistory));
    } catch {}
}

function saveCheckedOutRooms() {
    try {
        localStorage.setItem(CHECKED_OUT_ROOMS_KEY, JSON.stringify(checkedOutRooms));
    } catch {}
}

function getRoomKeys(room) {
    const idKey = room?.room_id && !room._isFallback ? `id:${room.room_id}` : "";
    const numKey = room?.room_number ? `num:${normalizeText(room.room_number)}` : "";
    return { idKey, numKey };
}

function getCheckedOutTimestamp(room) {
    const { idKey, numKey } = getRoomKeys(room);
    return Math.max(
        Number(idKey ? checkedOutRooms[idKey] : 0) || 0,
        Number(numKey ? checkedOutRooms[numKey] : 0) || 0
    );
}

function markRoomCheckedOut(roomId, roomNumber) {
    const now = Date.now();
    if (roomId) checkedOutRooms[`id:${roomId}`] = now;
    if (roomNumber) checkedOutRooms[`num:${normalizeText(roomNumber)}`] = now;
    saveCheckedOutRooms();
}

function unmarkRoomCheckedOut(roomId, roomNumber) {
    if (roomId) delete checkedOutRooms[`id:${roomId}`];
    if (roomNumber) delete checkedOutRooms[`num:${normalizeText(roomNumber)}`];
    saveCheckedOutRooms();
}

function getRoomManualKey(room) {
    const { idKey, numKey } = getRoomKeys(room);
    return idKey || numKey || "";
}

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
    const name = u.full_name || u.fullName || u.username || "";
    if (id == null && !name && !u.email) return null;
    return { ...u, user_id: id, full_name: name || "Quản trị viên" };
}

function isAdmin(user) {
    return String(user?.role || "").trim().toLowerCase() === "admin";
}

function formatVND(val) {
    const n = Number(val);
    return (Number.isFinite(n) ? Math.round(n) : 0).toLocaleString("vi-VN") + "đ";
}

function formatDateTimeVN(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("vi-VN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function normalizeText(v) {
    return String(v || "").trim().toLowerCase();
}

function renderHeaderMeta(user) {
    const now = new Date();
    const formattedDate = now.toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    });
    setText("currentDateText", formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1));
    if (user) {
        setText("adminName", user.full_name || "Quản trị viên");
        setText("adminRole", String(user.role || "admin").toUpperCase());
    }
}

function buildFallbackRooms() {
    const list = [];
    let roomId = 1;
    DEFAULT_ROOM_TYPES.forEach((rt) => {
        for (let i = 1; i <= rt.count; i++) {
            const fl = rt.floor + Math.floor((i - 1) / 10);
            const num = `${rt.prefix}-${fl}${String(((i - 1) % 10) + 1).padStart(2, "0")}`;
            list.push({
                room_id: roomId++,
                type_id: rt.type_id,
                type_name: rt.type_name,
                room_number: num,
                floor_number: fl,
                base_price: rt.base_price,
                area_m2: rt.area_m2,
                status: "available",
                guest_name: "",
                is_deleted: false,
                _isFallback: true
            });
        }
    });
    return list;
}

function isActiveBooking(b) {
    const st = String(b?.booking_status || b?.status || "").trim().toLowerCase();
    return ["checked_in", "paid", "confirmed", "active", "in_use"].includes(st);
}

function isBookingCheckedOut(b) {
    const rId = b?.room_id != null && String(b.room_id).trim() !== "" ? Number(b.room_id) : null;
    const idTs = rId ? (Number(checkedOutRooms[`id:${rId}`]) || 0) : 0;

    const nums = String(b?.room_number || "")
        .split(",")
        .map((s) => normalizeText(s))
        .filter(Boolean);

    const numTs = nums.reduce((maxVal, code) => {
        const t = Number(checkedOutRooms[`num:${code}`]) || 0;
        return t > maxVal ? t : maxVal;
    }, 0);

    return Math.max(idTs, numTs) > 0;
}

function computeRoomStates(rooms, bookings) {
    const activeRooms = (Array.isArray(rooms) && rooms.length > 0 ? rooms : buildFallbackRooms())
        .filter((r) => !r.is_deleted);

    const activeBookings = (Array.isArray(bookings) ? bookings : [])
        .filter((b) => isActiveBooking(b) && !isBookingCheckedOut(b))
        .sort((a, b) => Number(a.booking_id || 0) - Number(b.booking_id || 0));

    const guestByRoomId = new Map();
    const guestByRoomNumber = new Map();

    activeBookings.forEach((b) => {
        const guestName = b.guest_name || b.customer_full_name || b.contact_name || b.customer_name || "Khách đặt phòng";
        if (b.room_id != null && String(b.room_id).trim() !== "") {
            guestByRoomId.set(Number(b.room_id), guestName);
        }
        if (b.room_number) {
            String(b.room_number)
                .split(",")
                .map((s) => normalizeText(s))
                .filter(Boolean)
                .forEach((code) => {
                    guestByRoomNumber.set(code, guestName);
                });
        }
    });

    return activeRooms.map((r) => {
        const typeName = r.type_name || r.room_type || "Standard";
        const rawStatus = normalizeText(r.status || "available");
        const manualKey = getRoomManualKey(r);
        const manualGuest = manualKey ? (manualGuestByRoomKey[manualKey] || "") : "";
        const checkedOutTs = getCheckedOutTimestamp(r);

        const bookingGuest =
            guestByRoomId.get(Number(r.room_id)) ||
            guestByRoomNumber.get(normalizeText(r.room_number)) ||
            "";

        const hasActiveBooking = Boolean(bookingGuest);
        const isManualOccupied = Boolean(manualGuest);

        let computedStatus = "available";
        let statusLabel = "Đang trống";

        if (rawStatus === "maintenance" || rawStatus === "đang bảo trì") {
            computedStatus = "maintenance";
            statusLabel = "Đang bảo trì";
        } else if (checkedOutTs > 0 && !isManualOccupied) {
            computedStatus = "available";
            statusLabel = "Đang trống";
        } else if (
            rawStatus === "occupied" ||
            rawStatus === "booked" ||
            rawStatus === "đang có khách" ||
            hasActiveBooking ||
            isManualOccupied
        ) {
            computedStatus = "occupied";
            statusLabel = "Đang có khách";
        }

        let guestName = "";
        if (computedStatus === "occupied") {
            guestName =
                manualGuest ||
                bookingGuest ||
                r.guest_name ||
                "Khách đặt trực tiếp";
        }

        return {
            ...r,
            type_name: typeName,
            computedStatus,
            statusLabel,
            guest_name: guestName
        };
    });
}

function renderKpiCards(items) {
    const total = items.length;
    const available = items.filter((x) => x.computedStatus === "available").length;
    const occupied = items.filter((x) => x.computedStatus === "occupied").length;
    const maintenance = items.filter((x) => x.computedStatus === "maintenance").length;
    const occupancyRate = total > 0 ? ((occupied / total) * 100).toFixed(1) : "0.0";
    const pctNum = total > 0 ? Math.min(100, Math.max(0, (occupied / total) * 100)) : 0;

    setText("statTotalRooms", String(total));
    setText("statAvailableRooms", String(available));
    setText("statOccupiedRooms", String(occupied));
    setText("statMaintenanceRooms", String(maintenance));
    setText("statOccupancyRate", `${occupancyRate}%`);

    setText("noteAvailableRooms", total > 0 ? `${((available / total) * 100).toFixed(1)}% quỹ phòng` : "Sẵn sàng đón khách");
    setText("noteOccupiedRooms", total > 0 ? `${occupancyRate}% đang lưu trú` : "Đang lưu trú / giữ phòng");
    setText("noteMaintenanceRooms", total > 0 ? `${((maintenance / total) * 100).toFixed(1)}% đang bảo dưỡng` : "Đang sửa chữa / bảo dưỡng");

    const bar = document.getElementById("occupancyProgressBar");
    if (bar) bar.style.width = `${pctNum}%`;
}

function buildTypeSummary(items) {
    const map = new Map();
    items.forEach((item) => {
        const name = item.type_name || "Standard";
        if (!map.has(name)) {
            map.set(name, { type_name: name, total: 0, available: 0, occupied: 0, maintenance: 0 });
        }
        const row = map.get(name);
        row.total += 1;
        if (item.computedStatus === "available") row.available += 1;
        else if (item.computedStatus === "occupied") row.occupied += 1;
        else if (item.computedStatus === "maintenance") row.maintenance += 1;
    });
    return Array.from(map.values());
}

function renderTypeChartAndTable(items) {
    const summary = buildTypeSummary(items);
    const tbody = document.getElementById("roomTypeStatsBody");

    if (tbody) {
        if (summary.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="empty-row">Chưa có dữ liệu phòng.</td></tr>`;
        } else {
            tbody.innerHTML = summary.map((row) => {
                const rate = row.total > 0 ? ((row.occupied / row.total) * 100).toFixed(1) : "0.0";
                return `
                    <tr>
                        <td><strong>${escapeHtml(row.type_name)}</strong></td>
                        <td>${row.total}</td>
                        <td class="txt-green">${row.available}</td>
                        <td class="txt-purple">${row.occupied}</td>
                        <td class="txt-amber">${row.maintenance}</td>
                        <td><strong>${rate}%</strong></td>
                    </tr>
                `;
            }).join("");
        }
    }

    const canvas = document.getElementById("roomTypeStatusChart");
    if (canvas && typeof Chart !== "undefined") {
        const labels = summary.map((s) => s.type_name);
        if (typeBreakdownChart) typeBreakdownChart.destroy();
        typeBreakdownChart = new Chart(canvas.getContext("2d"), {
            type: "bar",
            data: {
                labels,
                datasets: [
                    {
                        label: "Đang trống",
                        data: summary.map((s) => s.available),
                        backgroundColor: "#10b981",
                        borderRadius: 6
                    },
                    {
                        label: "Đang có khách",
                        data: summary.map((s) => s.occupied),
                        backgroundColor: "#6366f1",
                        borderRadius: 6
                    },
                    {
                        label: "Đang bảo trì",
                        data: summary.map((s) => s.maintenance),
                        backgroundColor: "#f59e0b",
                        borderRadius: 6
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: "bottom" } },
                scales: {
                    x: { stacked: true },
                    y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } }
                }
            }
        });
    }
}

function populateTypeFilterOptions(items) {
    const select = document.getElementById("roomTypeFilter");
    if (!select) return;

    const types = Array.from(new Set(items.map((x) => x.type_name).filter(Boolean)));
    const currentVal = types.includes(filterType) ? filterType : "all";
    filterType = currentVal;

    select.innerHTML = `<option value="all">Tất cả loại phòng</option>` + types
        .map((t) => `<option value="${escapeHtml(t)}" ${t === currentVal ? "selected" : ""}>${escapeHtml(t)}</option>`)
        .join("");
}

function syncActiveFilterUI() {
    document.querySelectorAll("#roomStatusPills .sp-btn").forEach((btn) => {
        btn.classList.toggle("active", (btn.dataset.status || "all") === filterStatus);
    });
    document.querySelectorAll(".rs-kpi-box[data-status]").forEach((box) => {
        box.classList.toggle("active", (box.dataset.status || "all") === filterStatus);
    });
}

function applyStatusFilter(nextStatus) {
    filterStatus = nextStatus || "all";
    syncActiveFilterUI();
    renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
}

function getFilteredRooms(items) {
    const kw = normalizeText(searchKeyword);
    return items.filter((r) => {
        const matchStatus = filterStatus === "all" || r.computedStatus === filterStatus;
        const matchType = filterType === "all" || r.type_name === filterType;
        const matchKw = !kw || [
            r.room_number,
            r.type_name,
            r.floor_number ? `Tầng ${r.floor_number}` : "",
            r.statusLabel,
            r.guest_name
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(kw);

        return matchStatus && matchType && matchKw;
    });
}

function ensureOccupiedOptionAndGuestField(modal, statusSelect) {
    if (statusSelect) {
        const exists = Array.from(statusSelect.options).some((opt) => opt.value === "occupied");
        if (!exists) {
            const opt = document.createElement("option");
            opt.value = "occupied";
            opt.textContent = "Đang có khách (occupied)";
            statusSelect.appendChild(opt);
        }
    }

    let guestGroup = document.getElementById("roomGuestNameGroup");
    if (!guestGroup && modal && statusSelect) {
        guestGroup = document.createElement("div");
        guestGroup.id = "roomGuestNameGroup";
        guestGroup.style.marginTop = "10px";
        guestGroup.innerHTML = `
            <label for="roomGuestNameInput" style="display:block; font-size:13px; font-weight:600; margin-bottom:4px;">Tên khách lưu trú (nếu đổi sang Đang có khách)</label>
            <input type="text" id="roomGuestNameInput" placeholder="VD: Nguyễn Văn A (để trống nếu là khách mới)" style="width:100%; padding:8px 10px; border:1px solid #cbd5e1; border-radius:6px; box-sizing:border-box;">
        `;
        statusSelect.parentElement?.insertAdjacentElement("afterend", guestGroup);
    }

    const toggleGuestField = () => {
        if (!guestGroup || !statusSelect) return;
        guestGroup.style.display = statusSelect.value === "occupied" ? "block" : "none";
    };

    if (statusSelect && !statusSelect.dataset.guestListenerAttached) {
        statusSelect.addEventListener("change", toggleGuestField);
        statusSelect.dataset.guestListenerAttached = "1";
    }

    return toggleGuestField;
}

function openRoomModal(room) {
    if (!room) return;
    const modal = document.getElementById("roomCrudModal");
    if (!modal) return;

    const statusSelect = document.getElementById("roomStatusSelect");
    const toggleGuestField = ensureOccupiedOptionAndGuestField(modal, statusSelect);

    document.getElementById("roomModalTitle").textContent = `Sửa phòng ${room.room_number || ""}`;
    document.getElementById("roomIdInput").value = room._isFallback ? "" : (room.room_id || "");

    const inferredTypeId = room.type_id || TYPE_NAME_TO_ID[normalizeText(room.type_name)] || 1;
    document.getElementById("roomTypeSelect").value = String(inferredTypeId);
    document.getElementById("roomNumberInput").value = room.room_number || "";
    document.getElementById("roomFloorInput").value = room.floor_number ?? "";

    const curSt = normalizeText(room.computedStatus || room.status || "available");
    if (statusSelect) {
        if (curSt === "maintenance") statusSelect.value = "maintenance";
        else if (curSt === "occupied") statusSelect.value = "occupied";
        else statusSelect.value = "available";
    }

    const guestInput = document.getElementById("roomGuestNameInput");
    if (guestInput) {
        const manualKey = getRoomManualKey(room);
        guestInput.value = curSt === "occupied" && manualKey && manualGuestByRoomKey[manualKey]
            ? manualGuestByRoomKey[manualKey]
            : "";
    }

    if (toggleGuestField) toggleGuestField();

    document.getElementById("roomPriceOverrideInput").value = room.price_override ?? "";
    document.getElementById("roomDescInput").value = room.description || "";

    modal.style.display = "flex";
}

function closeRoomModal() {
    const modal = document.getElementById("roomCrudModal");
    if (modal) modal.style.display = "none";
}

function recordCheckoutHistory(room, guestNameOverride = "") {
    if (!room) return;
    const currentUser = getCurrentUser();
    const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        checked_out_at: new Date().toISOString(),
        room_number: String(room.room_number || `P-${room.room_id || ""}`).trim().toUpperCase(),
        type_name: room.type_name || room.room_type || "Standard",
        guest_name: (guestNameOverride || room.guest_name || "Khách đặt trực tiếp").trim(),
        staff_name: currentUser?.full_name || "Quản trị viên"
    };

    checkoutHistory = [entry, ...(Array.isArray(checkoutHistory) ? checkoutHistory : [])].slice(0, 100);
    saveCheckoutHistory();
}

function renderCheckoutHistory() {
    const tbody = document.getElementById("checkoutHistoryBody");
    if (!tbody) return;

    if (!Array.isArray(checkoutHistory) || checkoutHistory.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="empty-row">Chưa có lịch sử trả phòng nào.</td></tr>`;
        return;
    }

    tbody.innerHTML = checkoutHistory.map((item) => `
        <tr>
            <td>${escapeHtml(formatDateTimeVN(item.checked_out_at))}</td>
            <td><strong>${escapeHtml(item.room_number)}</strong></td>
            <td>${escapeHtml(item.type_name)}</td>
            <td>${escapeHtml(item.guest_name)}</td>
            <td>${escapeHtml(item.staff_name)}</td>
        </tr>
    `).join("");
}

function clearRoomOccupancyLocalState(roomId, roomNumber) {
    const idKey = roomId ? `id:${roomId}` : "";
    const numKey = roomNumber ? `num:${normalizeText(roomNumber)}` : "";

    if (idKey) delete manualGuestByRoomKey[idKey];
    if (numKey) delete manualGuestByRoomKey[numKey];
    saveManualGuests();
    markRoomCheckedOut(roomId, roomNumber);

    cachedBookings = (Array.isArray(cachedBookings) ? cachedBookings : []).map((b) => {
        const sameId = roomId && Number(b.room_id) === Number(roomId);
        const sameNum = roomNumber && String(b.room_number || "")
            .split(",")
            .map((s) => normalizeText(s))
            .includes(normalizeText(roomNumber));
        if (sameId || sameNum) {
            return { ...b, room_id: null, room_number: null, booking_status: "checked_out", status: "checked_out" };
        }
        return b;
    });
}

async function handleCheckoutRoom(room) {
    if (!room) return;
    const roomLabel = room.room_number || `P-${room.room_id}`;
    const ok = confirm(`Xác nhận trả phòng ${roomLabel} và chuyển về trạng thái Đang trống?`);
    if (!ok) return;

    const token = getToken();
    const roomId = !room._isFallback && room.room_id ? String(room.room_id) : "";
    const roomNumberClean = String(room.room_number || "").trim().toUpperCase();

    if (roomId && token) {
        const inferredTypeId = room.type_id || TYPE_NAME_TO_ID[normalizeText(room.type_name)] || 1;
        try {
            const res = await fetch(`${API_BASE_URL}/rooms/${roomId}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },
                body: JSON.stringify({
                    type_id: inferredTypeId,
                    room_number: roomNumberClean,
                    floor_number: room.floor_number ?? "",
                    status: "available",
                    price_override: room.price_override ?? "",
                    description: room.description || ""
                })
            });
            const data = await res.json();
            if (!res.ok || data.success === false) {
                alert(data.message || "Không thể cập nhật trả phòng trên máy chủ.");
                return;
            }
        } catch (err) {
            console.error(err);
            alert("Lỗi kết nối tới máy chủ khi trả phòng.");
            return;
        }
    }

    recordCheckoutHistory(room, room.guest_name);
    clearRoomOccupancyLocalState(roomId, roomNumberClean);

    cachedRooms = (Array.isArray(cachedRooms) ? cachedRooms : []).map((r) => {
        const matchRoom = (roomId && Number(r.room_id) === Number(roomId)) ||
            (!roomId && normalizeText(r.room_number) === normalizeText(roomNumberClean));
        if (!matchRoom) return r;
        return {
            ...r,
            status: "available",
            guest_name: ""
        };
    });

    updateRoomStatusView();
    alert(`Đã trả phòng ${roomLabel}.`);
}

async function submitRoomCrudForm(e) {
    e.preventDefault();
    const token = getToken();
    if (!token) {
        alert("Vui lòng đăng nhập lại bằng tài khoản Admin.");
        return;
    }

    const roomId = document.getElementById("roomIdInput").value.trim();
    if (!roomId) return;

    const typeSelect = document.getElementById("roomTypeSelect");
    const selectedTypeId = Number(typeSelect.value);
    const selectedTypeName = typeSelect.options[typeSelect.selectedIndex]?.text || "Standard";
    const roomNumberClean = document.getElementById("roomNumberInput").value.trim().toUpperCase();
    const floorRaw = document.getElementById("roomFloorInput").value;
    const priceRaw = document.getElementById("roomPriceOverrideInput").value;
    const statusVal = document.getElementById("roomStatusSelect").value;
    const descVal = document.getElementById("roomDescInput").value.trim();
    const guestInputVal = (document.getElementById("roomGuestNameInput")?.value || "").trim();

    const payload = {
        type_id: selectedTypeId,
        room_number: roomNumberClean,
        floor_number: floorRaw,
        status: statusVal,
        price_override: priceRaw,
        description: descVal
    };

    try {
        const res = await fetch(`${API_BASE_URL}/rooms/${roomId}`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || data.success === false) {
            alert(data.message || "Không thể lưu thông tin phòng.");
            return;
        }

        const idKey = `id:${roomId}`;
        const numKey = roomNumberClean ? `num:${normalizeText(roomNumberClean)}` : "";

        if (statusVal !== "occupied") {
            const prevRoom = (Array.isArray(cachedRooms) ? cachedRooms : []).find(
                (r) => Number(r.room_id) === Number(roomId)
            );
            const prevComputed = computeRoomStates(prevRoom ? [prevRoom] : [], cachedBookings)[0];
            if (prevComputed?.computedStatus === "occupied") {
                recordCheckoutHistory(prevComputed, prevComputed.guest_name);
            }
            clearRoomOccupancyLocalState(roomId, roomNumberClean);
        } else {
            unmarkRoomCheckedOut(roomId, roomNumberClean);
            const labelGuest = guestInputVal || "Khách đặt trực tiếp";
            manualGuestByRoomKey[idKey] = labelGuest;
            if (numKey) manualGuestByRoomKey[numKey] = labelGuest;
            saveManualGuests();
        }

        const serverRoom = data.data && typeof data.data === "object" ? data.data : null;
        cachedRooms = (Array.isArray(cachedRooms) ? cachedRooms : []).map((r) => {
            if (Number(r.room_id) !== Number(roomId)) return r;
            return {
                ...r,
                ...(serverRoom || {}),
                type_id: serverRoom?.type_id ?? selectedTypeId,
                type_name: serverRoom?.type_name || selectedTypeName,
                room_number: serverRoom?.room_number || roomNumberClean,
                floor_number: serverRoom?.floor_number !== undefined
                    ? serverRoom.floor_number
                    : (floorRaw !== "" ? Number(floorRaw) : null),
                price_override: serverRoom?.price_override !== undefined
                    ? serverRoom.price_override
                    : (priceRaw !== "" ? Number(priceRaw) : null),
                status: serverRoom?.status || statusVal,
                description: serverRoom?.description !== undefined ? serverRoom.description : (descVal || null),
                _isFallback: false
            };
        });

        closeRoomModal();
        updateRoomStatusView();
        alert(data.message || "Lưu phòng thành công!");
    } catch (err) {
        console.error(err);
        alert("Lỗi kết nối tới máy chủ khi lưu phòng.");
    }
}

function renderRoomsGrid(items) {
    const grid = document.getElementById("roomsInventoryGrid");
    if (!grid) return;

    const filtered = getFilteredRooms(items);
    if (filtered.length === 0) {
        grid.innerHTML = `<p class="empty-msg">Không tìm thấy phòng phù hợp với bộ lọc hiện tại.</p>`;
        return;
    }

    const statusClassMap = {
        available: "is-available",
        occupied: "is-occupied",
        maintenance: "is-maintenance"
    };

    grid.innerHTML = filtered.map((r, idx) => {
        const price = r.price_override ?? r.base_price ?? 0;
        const floorText = r.floor_number ? `Tầng ${r.floor_number}` : "Tầng -";
        const guestLine = r.guest_name
            ? `<div class="rm-guest"><i class="fa-regular fa-user"></i> ${escapeHtml(r.guest_name)}</div>`
            : "";
        const checkoutBtn = r.computedStatus === "occupied"
            ? `<button type="button" class="btn-checkout-room" data-idx="${idx}" style="padding:4px 10px; font-size:12px; border:1px solid #10b981; color:#047857; background:#ecfdf5; border-radius:6px; cursor:pointer; font-weight:600;">Trả phòng</button>`
            : "";

        return `
            <div class="room-tile ${statusClassMap[r.computedStatus] || ""}" data-idx="${idx}">
                <div class="rm-top">
                    <span class="rm-num">${escapeHtml(r.room_number || `P-${r.room_id}`)}</span>
                    <span class="rm-badge">${escapeHtml(r.statusLabel)}</span>
                </div>
                <div class="rm-type">${escapeHtml(r.type_name)}</div>
                <div class="rm-meta">
                    <span>${escapeHtml(floorText)}</span>
                    <strong>${formatVND(price)}</strong>
                </div>
                ${guestLine}
                <div class="rm-actions" style="display:flex; gap:6px; margin-top:10px; justify-content:flex-end;">
                    ${checkoutBtn}
                    <button type="button" class="btn-edit-room" data-idx="${idx}" style="padding:4px 10px; font-size:12px; border:1px solid #cbd5e1; background:#fff; border-radius:6px; cursor:pointer;">Sửa</button>
                </div>
            </div>
        `;
    }).join("");

    grid.querySelectorAll(".btn-checkout-room").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const room = filtered[Number(btn.dataset.idx)];
            if (room) handleCheckoutRoom(room);
        });
    });

    grid.querySelectorAll(".btn-edit-room").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const room = filtered[Number(btn.dataset.idx)];
            if (room) openRoomModal(room);
        });
    });
}

function updateRoomStatusView() {
    const computed = computeRoomStates(cachedRooms, cachedBookings);
    renderKpiCards(computed);
    renderTypeChartAndTable(computed);
    populateTypeFilterOptions(computed);
    syncActiveFilterUI();
    renderRoomsGrid(computed);
    renderCheckoutHistory();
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
            // thử url tiếp theo
        }
    }
    return null;
}

async function syncRoomStatusData() {
    cachedRooms = buildFallbackRooms();
    cachedBookings = safeParseJSON("userBookings", []);
    updateRoomStatusView();

    const token = getToken();
    const headers = token
        ? { "Content-Type": "application/json", "Authorization": `Bearer ${token}` }
        : { "Content-Type": "application/json" };

    const [apiRooms, apiBookings] = await Promise.all([
        fetchArr([`${API_BASE_URL}/rooms`, `${API_BASE_URL}/room-types`], headers, ["data", "rooms", "room_types"]),
        fetchArr([`${API_BASE_URL}/bookings/all`, `${API_BASE_URL}/bookings`], headers, ["data", "bookings"])
    ]);

    if (Array.isArray(apiRooms) && apiRooms.length > 0) {
        if (apiRooms[0].room_number == null && (apiRooms[0].total_rooms != null || apiRooms[0].quantity != null)) {
            const expanded = [];
            let idCounter = 1;
            apiRooms.forEach((rt, idx) => {
                const qty = Number(rt.total_rooms ?? rt.quantity ?? 30);
                const tName = rt.type_name || rt.name || `Loại ${idx + 1}`;
                const prefix = tName.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "RM";
                for (let i = 1; i <= qty; i++) {
                    expanded.push({
                        room_id: idCounter++,
                        type_id: rt.type_id ?? idx + 1,
                        type_name: tName,
                        room_number: `${prefix}-${idx + 1}${String(i).padStart(2, "0")}`,
                        floor_number: idx + 1,
                        base_price: rt.base_price ?? rt.price ?? 0,
                        status: rt.status === "maintenance" ? "maintenance" : "available",
                        is_deleted: Boolean(rt.is_deleted)
                    });
                }
            });
            cachedRooms = expanded;
        } else {
            cachedRooms = apiRooms;
        }
    }

    if (Array.isArray(apiBookings)) {
        cachedBookings = apiBookings;
    }

    updateRoomStatusView();
}

document.addEventListener("DOMContentLoaded", function () {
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

    renderHeaderMeta(user);

    document.getElementById("btnLogout")?.addEventListener("click", function () {
        localStorage.removeItem("token");
        localStorage.removeItem("authToken");
        localStorage.removeItem("user");
        localStorage.removeItem("sunriseProfile");
        window.location.href = LOGIN_PAGE_URL;
    });

    document.getElementById("roomSearchInput")?.addEventListener("input", function () {
        searchKeyword = this.value || "";
        renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
    });

    document.getElementById("roomTypeFilter")?.addEventListener("change", function () {
        filterType = this.value || "all";
        renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
    });

    document.querySelectorAll("#roomStatusPills .sp-btn").forEach((btn) => {
        btn.addEventListener("click", function () {
            applyStatusFilter(this.dataset.status || "all");
        });
    });

    document.querySelectorAll(".rs-kpi-box[data-status]").forEach((box) => {
        box.addEventListener("click", function () {
            applyStatusFilter(this.dataset.status || "all");
        });
    });

    document.getElementById("btnCloseRoomModal")?.addEventListener("click", closeRoomModal);
    document.getElementById("btnCancelRoomModal")?.addEventListener("click", closeRoomModal);
    document.getElementById("roomCrudForm")?.addEventListener("submit", submitRoomCrudForm);

    document.getElementById("btnClearCheckoutHistory")?.addEventListener("click", function () {
        if (!checkoutHistory.length) return;
        if (!confirm("Xóa toàn bộ lịch sử trả phòng đang lưu?")) return;
        checkoutHistory = [];
        saveCheckoutHistory();
        renderCheckoutHistory();
    });

    syncRoomStatusData();
});