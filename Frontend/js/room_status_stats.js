// =========================================
// HOTEL SUNRISE - ROOM STATUS STATS JS
// =========================================

const API_BASE_URL = "http://localhost:5000/api";
const LOGIN_PAGE_URL = "../../login.html";
const USER_HOME_URL = "../../index.html";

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

// Lưu tên khách trực tiếp (walk-in / đổi thủ công) theo room_id hoặc room_number
const manualGuestByRoomKey = safeParseJSON("sunriseManualRoomGuests", {});

function saveManualGuests() {
    try {
        localStorage.setItem("sunriseManualRoomGuests", JSON.stringify(manualGuestByRoomKey));
    } catch {}
}

function getRoomManualKey(room) {
    if (room?.room_id && !room._isFallback) return `id:${room.room_id}`;
    if (room?.room_number) return `num:${normalizeText(room.room_number)}`;
    return "";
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

function computeRoomStates(rooms, bookings) {
    const activeRooms = (Array.isArray(rooms) && rooms.length > 0 ? rooms : buildFallbackRooms())
        .filter((r) => !r.is_deleted);

    // Sắp xếp booking từ cũ đến mới để đơn mới nhất luôn ghi đè lên phòng nếu có
    const activeBookings = (Array.isArray(bookings) ? bookings : [])
        .filter(isActiveBooking)
        .sort((a, b) => Number(a.booking_id || 0) - Number(b.booking_id || 0));

    const guestByRoomId = new Map();
    const guestByRoomNumber = new Map();

    activeBookings.forEach((b) => {
        const guestName = b.guest_name || b.customer_full_name || b.contact_name || b.customer_name || "";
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

        let computedStatus = "available";
        let statusLabel = "Đang trống";

        if (rawStatus === "maintenance" || rawStatus === "đang bảo trì") {
            computedStatus = "maintenance";
            statusLabel = "Đang bảo trì";
        } else if (rawStatus === "occupied" || rawStatus === "booked" || rawStatus === "đang có khách") {
            computedStatus = "occupied";
            statusLabel = "Đang có khách";
        }

        let guestName = "";
        if (computedStatus === "occupied") {
            guestName =
                manualGuest ||
                guestByRoomId.get(Number(r.room_id)) ||
                guestByRoomNumber.get(normalizeText(r.room_number)) ||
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
        const st = box.dataset.status || "all";
        box.classList.toggle("active", filterStatus !== "all" && st === filterStatus);
    });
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

function openRoomModal(room = null) {
    const modal = document.getElementById("roomCrudModal");
    if (!modal) return;

    const statusSelect = document.getElementById("roomStatusSelect");
    const toggleGuestField = ensureOccupiedOptionAndGuestField(modal, statusSelect);

    document.getElementById("roomModalTitle").textContent = room
        ? `Sửa phòng ${room.room_number || ""}`
        : "Thêm phòng mới";
    document.getElementById("roomIdInput").value = room?._isFallback ? "" : (room?.room_id || "");

    const inferredTypeId = room?.type_id || TYPE_NAME_TO_ID[normalizeText(room?.type_name)] || 1;
    document.getElementById("roomTypeSelect").value = String(inferredTypeId);
    document.getElementById("roomNumberInput").value = room?.room_number || "";
    document.getElementById("roomFloorInput").value = room?.floor_number ?? "";

    const curSt = normalizeText(room?.computedStatus || room?.status || "available");
    if (statusSelect) {
        if (curSt === "maintenance") statusSelect.value = "maintenance";
        else if (curSt === "occupied") statusSelect.value = "occupied";
        else statusSelect.value = "available";
    }

    const guestInput = document.getElementById("roomGuestNameInput");
    if (guestInput) {
        const manualKey = room ? getRoomManualKey(room) : "";
        guestInput.value = curSt === "occupied" && manualKey && manualGuestByRoomKey[manualKey]
            ? manualGuestByRoomKey[manualKey]
            : "";
    }

    if (toggleGuestField) toggleGuestField();

    document.getElementById("roomPriceOverrideInput").value = room?.price_override ?? "";
    document.getElementById("roomDescInput").value = room?.description || "";

    modal.style.display = "flex";
}

function closeRoomModal() {
    const modal = document.getElementById("roomCrudModal");
    if (modal) modal.style.display = "none";
}

async function submitRoomCrudForm(e) {
    e.preventDefault();
    const token = getToken();
    if (!token) {
        alert("Vui lòng đăng nhập lại bằng tài khoản Admin.");
        return;
    }

    const roomId = document.getElementById("roomIdInput").value.trim();
    const roomNumberClean = document.getElementById("roomNumberInput").value.trim().toUpperCase();
    const statusVal = document.getElementById("roomStatusSelect").value;
    const guestInputVal = (document.getElementById("roomGuestNameInput")?.value || "").trim();

    const payload = {
        type_id: Number(document.getElementById("roomTypeSelect").value),
        room_number: roomNumberClean,
        floor_number: document.getElementById("roomFloorInput").value,
        status: statusVal,
        price_override: document.getElementById("roomPriceOverrideInput").value,
        description: document.getElementById("roomDescInput").value.trim()
    };

    const url = roomId ? `${API_BASE_URL}/rooms/${roomId}` : `${API_BASE_URL}/rooms`;
    const method = roomId ? "PUT" : "POST";

    try {
        const res = await fetch(url, {
            method,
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

        const savedId = roomId || data.room_id;
        const idKey = savedId ? `id:${savedId}` : "";
        const numKey = roomNumberClean ? `num:${normalizeText(roomNumberClean)}` : "";

        // Khi đổi sang available hoặc maintenance -> xóa khách thủ công và bỏ liên kết phòng cũ của booking đã trả
        if (statusVal !== "occupied") {
            if (idKey) delete manualGuestByRoomKey[idKey];
            if (numKey) delete manualGuestByRoomKey[numKey];

            cachedBookings = (Array.isArray(cachedBookings) ? cachedBookings : []).map((b) => {
                const sameId = savedId && Number(b.room_id) === Number(savedId);
                const sameNum = roomNumberClean && String(b.room_number || "")
                    .split(",")
                    .map((s) => normalizeText(s))
                    .includes(normalizeText(roomNumberClean));
                if (sameId || sameNum) {
                    return { ...b, room_id: null, room_number: null };
                }
                return b;
            });
        } else {
            // Khi đổi sang occupied -> lưu tên khách mới (nếu có) hoặc gán nhãn khách mới để không dính khách cũ
            const labelGuest = guestInputVal || "Khách đặt trực tiếp";
            if (idKey) manualGuestByRoomKey[idKey] = labelGuest;
            if (numKey) manualGuestByRoomKey[numKey] = labelGuest;
        }
        saveManualGuests();

        closeRoomModal();
        await syncRoomStatusData();
        alert(data.message || "Lưu phòng thành công!");
    } catch (err) {
        console.error(err);
        alert("Lỗi kết nối tới máy chủ khi lưu phòng.");
    }
}

async function deleteRoomById(room) {
    if (!room || room._isFallback || !room.room_id) {
        alert("Phòng này đang hiển thị từ dữ liệu mẫu fallback. Hãy chạy seed SQL để lưu vào MySQL trước.");
        return;
    }
    if (!confirm(`Bạn có chắc muốn xóa phòng ${room.room_number || `#${room.room_id}`}?`)) return;

    const token = getToken();
    try {
        const res = await fetch(`${API_BASE_URL}/rooms/${room.room_id}`, {
            method: "DELETE",
            headers: {
                "Authorization": `Bearer ${token}`
            }
        });
        const data = await res.json();
        if (!res.ok || data.success === false) {
            alert(data.message || "Không thể xóa phòng.");
            return;
        }
        const manualKey = getRoomManualKey(room);
        if (manualKey) {
            delete manualGuestByRoomKey[manualKey];
            saveManualGuests();
        }
        await syncRoomStatusData();
        alert(data.message || "Đã xóa phòng.");
    } catch (err) {
        console.error(err);
        alert("Lỗi kết nối tới máy chủ khi xóa phòng.");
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
                    <button type="button" class="btn-edit-room" data-idx="${idx}" style="padding:4px 10px; font-size:12px; border:1px solid #cbd5e1; background:#fff; border-radius:6px; cursor:pointer;">Sửa</button>
                    <button type="button" class="btn-del-room" data-idx="${idx}" style="padding:4px 10px; font-size:12px; border:1px solid #fecaca; background:#fef2f2; color:#dc2626; border-radius:6px; cursor:pointer;">Xóa</button>
                </div>
            </div>
        `;
    }).join("");

    grid.querySelectorAll(".btn-edit-room").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const room = filtered[Number(btn.dataset.idx)];
            if (room) openRoomModal(room);
        });
    });

    grid.querySelectorAll(".btn-del-room").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            const room = filtered[Number(btn.dataset.idx)];
            if (room) deleteRoomById(room);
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
            filterStatus = this.dataset.status || "all";
            syncActiveFilterUI();
            renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
        });
    });

    document.querySelectorAll(".rs-kpi-box[data-status]").forEach((box) => {
        box.addEventListener("click", function () {
            const clicked = this.dataset.status || "all";
            filterStatus = (filterStatus === clicked && clicked !== "all") ? "all" : clicked;
            syncActiveFilterUI();
            renderRoomsGrid(computeRoomStates(cachedRooms, cachedBookings));
        });
    });

    document.getElementById("btnOpenAddRoom")?.addEventListener("click", () => openRoomModal(null));
    document.getElementById("btnCloseRoomModal")?.addEventListener("click", closeRoomModal);
    document.getElementById("btnCancelRoomModal")?.addEventListener("click", closeRoomModal);
    document.getElementById("roomCrudForm")?.addEventListener("submit", submitRoomCrudForm);

    syncRoomStatusData();
});