const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const API_BASE = "http://localhost:5000/api";
const token = localStorage.getItem("token");
let loggedInUser = JSON.parse(localStorage.getItem("user") || "{}");
const currentUserId = loggedInUser.user_id ?? loggedInUser.id ?? null;

if (!token || !currentUserId) {
  window.location.href = "../login.html";
}

function parseAmount(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^\d.-]/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getLocalWalletBalance() {
  try {
    const raw = JSON.parse(localStorage.getItem("sunriseWallet") || "0");
    if (typeof raw === "object" && raw !== null) return parseAmount(raw.balance ?? 0);
    return parseAmount(raw);
  } catch {
    return 0;
  }
}

function setLocalWalletBalance(val) {
  const num = Math.max(0, parseAmount(val));
  try {
    const raw = JSON.parse(localStorage.getItem("sunriseWallet") || "0");
    if (typeof raw === "object" && raw !== null) {
      localStorage.setItem("sunriseWallet", JSON.stringify({ ...raw, balance: num }));
    } else {
      localStorage.setItem("sunriseWallet", JSON.stringify(num));
    }
  } catch {
    localStorage.setItem("sunriseWallet", JSON.stringify(num));
  }
}

let profile = {
  fullName: loggedInUser.full_name || loggedInUser.fullName || loggedInUser.fullname || "Nguyễn Văn Hiến",
  email: loggedInUser.email || "hiennguyen@gmail.com",
  phone: loggedInUser.phone || "0987 654 321",
  birthday: loggedInUser.birthday || "2006-06-14",
  gender: loggedInUser.gender || "Nam",
  address: loggedInUser.address || "Đà Nẵng, Việt Nam",
  avatar: loggedInUser.avatar || loggedInUser.avatar_url || "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=500&auto=format&fit=crop"
};

function showToast(message) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function formatDate(dateString) {
  if (!dateString) return "Chưa cập nhật";
  const parts = String(dateString).split("T")[0].split("-");
  if (parts.length !== 3) return dateString;
  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
}

function normalizeBookingStatus(item) {
  const raw = String(item.booking_status || item.status || "pending").trim().toLowerCase();
  if (["cancelled", "canceled", "refunded", "da_huy"].includes(raw)) return "cancelled";
  if (["completed", "checked_out", "da_hoan_thanh"].includes(raw)) return "completed";
  if (["checked_in", "staying", "dang_luu_tru"].includes(raw)) return "staying";
  if (["confirmed", "paid", "approved", "da_xac_nhan"].includes(raw)) return "confirmed";
  return "pending";
}

function getAssignedRoomDetails(item, normalizedStatus) {
  if (normalizedStatus === "cancelled" || normalizedStatus === "pending") return null;

  const isConfirmed = ["confirmed", "staying", "completed"].includes(normalizedStatus);
  const hasRoomData = Boolean(item.room_code || item.room_number || item.roomNumber || item.room_floor || item.floor);

  if (!isConfirmed && !hasRoomData) return null;

  const bookingId = item.booking_id ?? item.id ?? "";
  const roomNumber = String(item.room_number || item.roomNumber || "302");
  const floorMatch = roomNumber.match(/\d+/);
  const derivedFloor = floorMatch ? `Tầng ${floorMatch[0][0]}` : "Tầng 3";

  return {
    code: item.room_code || (item.room_id ? `MP-${item.room_id}` : `MP-${String(bookingId).padStart(3, "0")}`),
    name: item.room_name || item.room_type || "Phòng khách sạn Sunrise",
    number: roomNumber,
    floor: item.room_floor || item.floor || derivedFloor
  };
}

function renderAssignedRoomBox(roomInfo, normalizedStatus) {
  if (roomInfo) {
    return `
      <div style="margin: 6px 0; padding: 8px 10px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; font-size: 12px; color: #1e3a8a; line-height: 1.55;">
        <div><strong>Mã phòng:</strong> ${escapeHtml(roomInfo.code)}</div>
        <div><strong>Tên phòng:</strong> ${escapeHtml(roomInfo.name)}</div>
        <div><strong>Số phòng:</strong> ${escapeHtml(roomInfo.number)}</div>
        <div><strong>Tầng:</strong> ${escapeHtml(roomInfo.floor)}</div>
      </div>
    `;
  }

  const hintText = normalizedStatus === "cancelled"
    ? "Đơn đã hủy và hoàn tiền về tài khoản người dùng"
    : "Đơn đang đợi Admin xác nhận";

  return `<p style="margin: 4px 0; font-size: 12px; color: #64748b;"><i class="fa-regular fa-clock"></i> <em>${escapeHtml(hintText)}</em></p>`;
}

function renderProfile() {
  if ($("#headerUserName")) $("#headerUserName").textContent = profile.fullName;
  if ($("#sidebarName")) $("#sidebarName").textContent = profile.fullName;
  if ($("#sidebarEmail")) $("#sidebarEmail").textContent = profile.email;
  if ($("#infoName")) $("#infoName").textContent = profile.fullName;
  if ($("#infoEmail")) $("#infoEmail").textContent = profile.email;
  if ($("#infoPhone")) $("#infoPhone").textContent = profile.phone || "Chưa cập nhật";
  if ($("#infoBirthday")) $("#infoBirthday").textContent = formatDate(profile.birthday);
  if ($("#infoGender")) $("#infoGender").textContent = profile.gender || "Chưa cập nhật";
  if ($("#infoAddress")) $("#infoAddress").textContent = profile.address || "Chưa cập nhật";
  if ($("#sidebarAvatar")) $("#sidebarAvatar").src = profile.avatar;
  if ($("#mainAvatar")) $("#mainAvatar").src = profile.avatar;
}

function mergeBookingsList(apiList, localList) {
  const map = new Map();
  const safeLocal = Array.isArray(localList) ? localList : [];
  const safeApi = Array.isArray(apiList) ? apiList : [];

  safeLocal.forEach((item) => {
    const key = String(item.booking_code || item.booking_id || item.id || "");
    if (!key) return;
    const st = normalizeBookingStatus(item);
    map.set(key, { ...item, booking_status: st, status: st });
  });

  safeApi.forEach((item) => {
    const key = String(item.booking_code || item.booking_id || item.id || "");
    if (!key) return;
    const prev = map.get(key);
    const apiSt = normalizeBookingStatus(item);
    const prevSt = prev ? normalizeBookingStatus(prev) : "pending";

    if (prev && prevSt === "pending" && apiSt !== "pending") {
      map.set(key, { ...item, ...prev, booking_status: "pending", status: "pending" });
    } else {
      map.set(key, { ...(prev || {}), ...item, booking_status: apiSt, status: apiSt });
    }
  });

  return Array.from(map.values()).sort((a, b) => {
    const tA = new Date(a.created_at || a.check_in || 0).getTime() || 0;
    const tB = new Date(b.created_at || b.check_in || 0).getTime() || 0;
    return tB - tA;
  });
}

async function fetchBookingsList() {
  let localBookings = [];
  try {
    const parsed = JSON.parse(localStorage.getItem("userBookings") || "[]");
    if (Array.isArray(parsed)) localBookings = parsed;
  } catch {}

  let apiBookings = [];
  try {
    const response = await fetch(`${API_BASE}/bookings`, {
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });
    if (response.ok) {
      const result = await response.json();
      apiBookings = Array.isArray(result)
        ? result
        : (Array.isArray(result.data) ? result.data : []);
    }
  } catch (error) {
    console.warn("Lỗi tải đặt phòng từ API:", error);
  }

  const merged = mergeBookingsList(apiBookings, localBookings);
  localStorage.setItem("userBookings", JSON.stringify(merged));
  return merged;
}

async function renderBookings() {
  const list = $("#bookingList");
  if (!list) return;

  try {
    const bookings = await fetchBookingsList();

    if (!bookings.length) {
      list.innerHTML = `<p style="text-align:center; color: #64748b; padding: 20px;">Bạn chưa có lịch sử đặt phòng nào.</p>`;
      return;
    }

    list.innerHTML = bookings.map(item => {
      const normalizedStatus = normalizeBookingStatus(item);
      let statusBadge = "Đang đợi xác nhận";
      let statusClass = "pending";

      if (normalizedStatus === "confirmed" || normalizedStatus === "staying" || normalizedStatus === "completed") {
        statusBadge = normalizedStatus === "confirmed"
          ? "Đã xác nhận"
          : (normalizedStatus === "staying" ? "Đang lưu trú" : "Đã hoàn thành");
        statusClass = "success";
      } else if (normalizedStatus === "cancelled") {
        statusBadge = "Đã hủy & hoàn tiền";
        statusClass = "cancel";
      }

      const bookingId = item.booking_id ?? item.id;
      const roomName = item.room_name || "Phòng khách sạn Sunrise";
      const roomInfo = getAssignedRoomDetails(item, normalizedStatus);
      const checkIn = item.check_in ? String(item.check_in).split("T")[0] : "";
      const checkOut = item.check_out ? String(item.check_out).split("T")[0] : "";
      const roomsCount = item.rooms_count || item.rooms || 1;
      const totalPrice = parseAmount(item.total_amount ?? item.totalPrice ?? 0);
      const imageUrl = item.image_url || item.image || "https://images.unsplash.com/photo-1611892440504-42a792e24d32?w=400&auto=format&fit=crop";

      return `
        <article class="booking-item" style="display: flex; gap: 15px; align-items: center; border-bottom: 1px solid #e2e8f0; padding: 15px 0;">
          <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(roomName)}" style="width: 100px; height: 75px; object-fit: cover; border-radius: 8px;">
          <div class="booking-details" style="flex: 1;">
            <h3 style="font-size: 16px; margin-bottom: 4px;">${escapeHtml(roomName)}</h3>
            ${renderAssignedRoomBox(roomInfo, normalizedStatus)}
            <p style="font-size: 13px; color: #64748b; margin-bottom: 2px;"><i class="fa-regular fa-calendar"></i> Nhận phòng: ${escapeHtml(checkIn)} — Trả phòng: ${escapeHtml(checkOut)}</p>
            <p style="font-size: 13px; color: #64748b; margin-bottom: 2px;"><i class="fa-solid fa-users"></i> Số lượng: <strong>${escapeHtml(roomsCount)} phòng</strong> · Mã đơn: <strong>#${escapeHtml(item.booking_code || bookingId)}</strong></p>
            <p style="font-size: 12px; color: #dc2626; font-weight: bold; margin-top: 4px;">Tổng tiền: ${totalPrice.toLocaleString("vi-VN")}đ</p>
          </div>
          <span class="status ${statusClass}" style="padding: 4px 10px; border-radius: 20px; font-size: 11px; font-weight: 700;">${statusBadge}</span>
        </article>
      `;
    }).join("");
  } catch (error) {
    console.error("Lỗi tải lịch sử đặt phòng:", error);
    list.innerHTML = `<p style="text-align:center; color: #dc2626; padding: 20px;">Không thể tải dữ liệu từ máy chủ.</p>`;
  }
}

function normalizeTxDesc(desc) {
  return String(desc || "")
    .replace(/\s*\(#?SR-[^)]+\)\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function classifyTx(tx) {
  const code = String(tx.transaction_code || tx.reference_code || tx.code || "").trim().toUpperCase();
  const type = String(tx.transaction_type || "").trim().toLowerCase();
  const desc = normalizeTxDesc(tx.description);
  const amtNum = parseAmount(tx.amount);

  if (code.startsWith("RF-") || type === "refund" || desc.includes("hoàn tiền")) {
    return "refund";
  }
  if (
    code.startsWith("PAY-") ||
    code.startsWith("#HD") ||
    type === "booking_payment" ||
    desc.startsWith("đặt phòng") ||
    desc.startsWith("thanh toán") ||
    amtNum < 0
  ) {
    return "payment";
  }
  return "topup";
}

function buildTxDedupKey(tx) {
  const code = String(tx.transaction_code || tx.reference_code || tx.code || tx.id || "").trim();
  const cleanDesc = normalizeTxDesc(tx.description);
  const amtNum = Math.abs(parseAmount(tx.amount));
  const kind = classifyTx(tx);

  if (kind === "topup") {
    return `topup_${cleanDesc}_${amtNum}`;
  }
  if (kind === "payment") {
    return `pay_${cleanDesc}_${amtNum}`;
  }
  return code || `${kind}_${cleanDesc}_${amtNum}`;
}

async function getMergedWalletData() {
  let localBalance = getLocalWalletBalance();
  let localHistory = [];
  try {
    const parsed = JSON.parse(localStorage.getItem("userWalletTxs") || "[]");
    if (Array.isArray(parsed)) localHistory = parsed;
  } catch {}

  let apiHistory = [];
  try {
    const response = await fetch(`${API_BASE}/wallet`, {
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });
    if (response.ok) {
      const result = await response.json();
      if (result.success !== false) {
        const rawBal = result.balance ?? result.data?.balance;
        if (rawBal !== undefined && rawBal !== null) {
          const apiBalance = parseAmount(rawBal);
          if (!localStorage.getItem("sunriseWallet") || apiBalance < localBalance || apiBalance > localBalance) {
            localBalance = apiBalance;
            setLocalWalletBalance(localBalance);
          }
        }
        if (Array.isArray(result.history)) {
          apiHistory = result.history;
        }
      }
    }
  } catch (error) {
    console.warn("Lỗi tải dữ liệu ví từ API:", error);
  }

  const combined = [...apiHistory, ...localHistory].filter((tx, idx, arr) => {
    const key = buildTxDedupKey(tx);
    return arr.findIndex((item) => buildTxDedupKey(item) === key) === idx;
  });

  return { balance: localBalance, history: combined };
}

async function renderPayments() {
  const body = $("#paymentTableBody");
  if (!body) return;

  try {
    const { history } = await getMergedWalletData();
    const payments = history.filter(item => classifyTx(item) === "payment");

    if (payments.length === 0) {
      body.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#64748b; padding: 20px;">Chưa có giao dịch thanh toán phòng nào.</td></tr>`;
      return;
    }

    body.innerHTML = payments.map(item => {
      const amtNum = parseAmount(item.amount);
      const displayAmt = typeof item.amount === "number"
        ? `${item.amount > 0 ? "-" : ""}${Math.abs(item.amount).toLocaleString("vi-VN")}đ`
        : escapeHtml(item.amount || `-${Math.abs(amtNum).toLocaleString("vi-VN")}đ`);

      return `
        <tr>
          <td><strong>${escapeHtml(item.transaction_code || item.reference_code || item.id)}</strong></td>
          <td>${escapeHtml(item.description)}</td>
          <td><strong style="color: #dc2626;">${displayAmt}</strong></td>
          <td>${escapeHtml(item.created_at ? new Date(item.created_at).toLocaleString("vi-VN") : (item.date || "Vừa xong"))}</td>
          <td><span class="status success">${escapeHtml(item.status || "Thành công")}</span></td>
        </tr>
      `;
    }).join("");
  } catch (error) {
    console.error("Lỗi tải lịch sử thanh toán:", error);
    body.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#dc2626; padding: 20px;">Không thể tải dữ liệu thanh toán.</td></tr>`;
  }
}

async function renderWallet() {
  const balanceEl = $("#walletBalanceDisplay");
  const historyBody = $("#walletHistoryBody");

  const { balance, history } = await getMergedWalletData();

  if (balanceEl) {
    balanceEl.textContent = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(balance);
  }

  if (historyBody) {
    const topups = Array.isArray(history)
      ? history.filter(item => classifyTx(item) === "topup")
      : [];

    if (topups.length === 0) {
      historyBody.innerHTML = `<tr><td colspan="5" class="empty-state" style="text-align:center; color:#64748b; padding: 20px;">Chưa có giao dịch nạp tiền nào.</td></tr>`;
      return;
    }

    historyBody.innerHTML = topups.map(item => {
      const amountStr = typeof item.amount === "number"
        ? `+${Math.abs(item.amount).toLocaleString("vi-VN")}đ`
        : escapeHtml(item.amount);

      return `
        <tr>
          <td><strong>${escapeHtml(item.transaction_code || item.reference_code || item.code || item.id)}</strong></td>
          <td>${escapeHtml(item.description)}</td>
          <td><strong style="color: #167443;">${amountStr}</strong></td>
          <td>${escapeHtml(item.created_at ? new Date(item.created_at).toLocaleString("vi-VN") : (item.date || "Vừa xong"))}</td>
          <td><span class="status success">${escapeHtml(item.status || "Thành công")}</span></td>
        </tr>
      `;
    }).join("");
  }
}

function openSection(section) {
  $$(".content-section").forEach(el => { el.hidden = el.id !== `section-${section}`; });
  $$(".nav-item[data-section]").forEach(btn => btn.classList.toggle("active", btn.dataset.section === section));
}

function startEdit() {
  const form = $("#editProfileForm");
  if (!form) return;
  form.fullName.value = profile.fullName;
  form.email.value = profile.email;
  form.phone.value = profile.phone;
  form.birthday.value = profile.birthday;
  form.gender.value = profile.gender;
  form.address.value = profile.address;
  form.classList.remove("hidden");
  $("#profileInfo").classList.add("hidden");
  $(".profile-photo").classList.add("hidden");
  $("#editProfileBtn").classList.add("hidden");
}

function stopEdit() {
  $("#editProfileForm").classList.add("hidden");
  $("#profileInfo").classList.remove("hidden");
  $(".profile-photo").classList.remove("hidden");
  $("#editProfileBtn").classList.remove("hidden");
}

function initProfile() {
  renderProfile();
  renderBookings();
  renderPayments();
  renderWallet();

  $$(".nav-item[data-section]").forEach(button => {
    button.addEventListener("click", () => openSection(button.dataset.section));
  });

  if ($("#editProfileBtn")) $("#editProfileBtn").addEventListener("click", startEdit);
  if ($("#cancelEditBtn")) $("#cancelEditBtn").addEventListener("click", stopEdit);

  if ($("#editProfileForm")) {
    $("#editProfileForm").addEventListener("submit", event => {
      event.preventDefault();
      const form = event.currentTarget;
      profile = {
        ...profile,
        fullName: form.fullName.value.trim(),
        email: form.email.value.trim(),
        phone: form.phone.value.trim(),
        birthday: form.birthday.value,
        gender: form.gender.value,
        address: form.address.value.trim()
      };
      const updatedUser = {
        ...loggedInUser,
        ...profile,
        full_name: profile.fullName,
        fullname: profile.fullName
      };
      localStorage.setItem("user", JSON.stringify(updatedUser));
      renderProfile();
      stopEdit();
      showToast("Cập nhật thông tin thành công!");
    });
  }

  const modal = $("#topupModal");
  const openBtn = $("#openTopupModalBtn");
  const closeBtn = $("#closeTopupModal");

  if (openBtn && modal) {
    openBtn.addEventListener("click", () => { modal.style.display = "flex"; });
  }
  if (closeBtn && modal) {
    closeBtn.addEventListener("click", () => { modal.style.display = "none"; });
  }

  $$(".preset-amount").forEach(btn => {
    btn.addEventListener("click", () => {
      $("#topupAmountInput").value = btn.dataset.amount;
    });
  });

  const topupForm = $("#topupForm");
  if (topupForm) {
    topupForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = Number($("#topupAmountInput").value);
      const method = $("#topupMethod").value;

      if (!amount || amount <= 0) {
        showToast("Vui lòng nhập số tiền hợp lệ!");
        return;
      }

      showToast("Đang kết nối cổng thanh toán...");

      try {
        const response = await fetch(`${API_BASE}/wallet/topup`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({ amount, method })
        });
        const result = await response.json();

        if (response.ok && result.success !== false) {
          const nextBal = result.balance !== undefined
            ? parseAmount(result.balance)
            : getLocalWalletBalance() + amount;
          setLocalWalletBalance(nextBal);

          modal.style.display = "none";
          topupForm.reset();
          showToast("Nạp tiền vào ví thành công!");
          await renderWallet();
          await renderPayments();
        } else {
          showToast(result.message || "Nạp tiền thất bại!");
        }
      } catch (error) {
        console.error("Lỗi nạp tiền:", error);
        showToast("Lỗi kết nối đến máy chủ.");
      }
    });
  }

  if ($("#menuToggle")) {
    $("#menuToggle").addEventListener("click", () => $("#mainNav").classList.toggle("open"));
  }

  $$("[data-logout]").forEach(button => button.addEventListener("click", () => {
    if (confirm("Bạn có chắc chắn muốn đăng xuất?")) {
      ["token", "user", "userBookings", "sunriseWallet", "userWalletTxs"].forEach(k => localStorage.removeItem(k));
      window.location.href = "../../index.html";
    }
  }));
}

document.addEventListener("DOMContentLoaded", initProfile);