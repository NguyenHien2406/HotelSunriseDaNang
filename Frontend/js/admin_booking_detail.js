document.addEventListener('DOMContentLoaded', () => {
    const token = localStorage.getItem('token');
    const bookingId = new URLSearchParams(window.location.search).get('id');
    const message = document.getElementById('bookingDetailMessage');
    const detail = document.getElementById('bookingDetail');
    const actions = document.getElementById('detailActions');
    const historyList = document.getElementById('bookingStatusHistory');
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
    const statusInfo = (status) => ({
        pending: ['Chờ xác nhận', 'status-yellow'],
        confirmed: ['Đã xác nhận', 'status-green'],
        paid: ['Đã thanh toán', 'status-green'],
        cancelled: ['Đã hủy', 'status-red'],
        completed: ['Hoàn tất', 'status-green'],
        checked_in: ['Đang lưu trú', 'status-green'],
        checked_out: ['Đã trả phòng', 'status-green']
    })[status] || [status || 'Không rõ', 'status-yellow'];
    const formatDate = (value, withTime = false) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('vi-VN', withTime ? {} : { timeZone: 'UTC', dateStyle: 'medium' });
    };
    const setText = (id, value) => { document.getElementById(id).textContent = value || '—'; };

    async function loadDetail() {
        if (!bookingId) {
            message.textContent = 'Thiếu mã đơn đặt phòng.';
            return;
        }
        try {
            const response = await fetch(`/api/bookings/admin/${encodeURIComponent(bookingId)}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            const result = await response.json().catch(() => ({}));
            if (response.status === 401 || response.status === 403) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                window.location.replace('../../login.html?mode=admin');
                return;
            }
            if (!response.ok) throw new Error(result.message || 'Không thể tải chi tiết đơn.');
            const booking = result.data;
            const [statusLabel, badgeClass] = statusInfo(booking.booking_status);
            setText('detailBookingCode', `#${booking.booking_code || booking.booking_id}`);
            const status = document.getElementById('detailStatus');
            status.textContent = statusLabel;
            status.className = `status-badge ${badgeClass}`;
            setText('detailCustomer', booking.customer_name);
            setText('detailEmail', booking.customer_email);
            setText('detailPhone', booking.customer_phone);
            setText('detailGuests', `${booking.guest_count || 0} khách / ${booking.rooms_count || 1} phòng`);
            setText('detailRoom', booking.room_name);
            setText('detailCheckIn', formatDate(booking.check_in));
            setText('detailCheckOut', formatDate(booking.check_out));
            setText('detailCreatedAt', formatDate(booking.created_at, true));
            setText('detailTotal', `${Number(booking.total_amount || 0).toLocaleString('vi-VN')} ₫`);
            setText('detailCustomerNote', booking.customer_note || 'Khách không ghi chú.');
            if (booking.cancellation_reason) {
                setText('detailCancellationReason', booking.cancellation_reason);
                document.getElementById('detailCancellation').hidden = false;
            }

            const canProcess = booking.booking_status === 'pending';
            actions.hidden = !canProcess;
            document.getElementById('confirmBookingButton').hidden = !canProcess;
            document.getElementById('cancelBookingButton').hidden = !canProcess;
            historyList.innerHTML = (booking.history || []).length
                ? booking.history.map((item) => {
                    const [label] = statusInfo(item.status);
                    const actor = item.changed_by_name || (item.changed_by ? 'Khách hàng' : 'Hệ thống');
                    return `<li><div><strong>${escapeHtml(label)}</strong><span>${escapeHtml(formatDate(item.changed_at, true))} · ${escapeHtml(actor)}</span></div><p>${escapeHtml(item.note || '')}</p></li>`;
                }).join('')
                : '<li><div><strong>Chưa có lịch sử</strong></div><p>Đơn cũ chưa có dữ liệu lịch sử trạng thái.</p></li>';
            detail.hidden = false;
            message.textContent = '';
        } catch (error) {
            message.textContent = error.message;
            message.classList.add('booking-detail-error');
        }
    }

    async function updateStatus(action, reason = '') {
        const button = action === 'confirm'
            ? document.getElementById('confirmBookingButton')
            : document.getElementById('cancelBookingButton');
        button.disabled = true;
        try {
            const response = await fetch(`/api/bookings/admin/${encodeURIComponent(bookingId)}/${action}`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${token}`,
                    ...(action === 'cancel' ? { 'Content-Type': 'application/json' } : {})
                },
                ...(action === 'cancel' ? { body: JSON.stringify({ reason }) } : {})
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.message || 'Không thể cập nhật trạng thái đơn.');
            await loadDetail();
        } catch (error) {
            window.alert(error.message);
        } finally {
            button.disabled = false;
        }
    }

    document.getElementById('confirmBookingButton').addEventListener('click', () => {
        if (window.confirm('Xác nhận đơn đặt phòng này?')) updateStatus('confirm');
    });
    document.getElementById('cancelBookingButton').addEventListener('click', () => {
        const reason = (window.prompt('Nhập lý do hủy đơn (từ 5 đến 500 ký tự):', '') || '').trim();
        if (reason.length < 5 || reason.length > 500) {
            if (reason.length) window.alert('Lý do hủy cần có từ 5 đến 500 ký tự.');
            return;
        }
        updateStatus('cancel', reason);
    });
    loadDetail();
});
