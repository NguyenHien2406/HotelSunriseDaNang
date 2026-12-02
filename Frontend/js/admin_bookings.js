document.addEventListener('DOMContentLoaded', () => {
    const tableBody = document.getElementById('bookingsTableBody');
    const searchInput = document.getElementById('bookingSearch');
    const statusFilter = document.getElementById('bookingStatusFilter');
    const resultCount = document.getElementById('bookingResultCount');
    const token = localStorage.getItem('token');
    let searchTimer;
    let activeRequest;

    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);

    const dateText = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('vi-VN', { timeZone: 'UTC' });
    };

    const dateTimeText = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('vi-VN');
    };

    const statusInfo = (status) => ({
        pending: ['Chờ xác nhận', 'status-yellow'],
        confirmed: ['Đã xác nhận', 'status-green'],
        paid: ['Đã thanh toán', 'status-green'],
        completed: ['Hoàn tất', 'status-green'],
        cancelled: ['Đã hủy', 'status-red'],
        checked_in: ['Đang lưu trú', 'status-green'],
        checked_out: ['Đã trả phòng', 'status-green']
    })[status] || [status || 'Không rõ', 'status-yellow'];

    async function loadBookings() {
        if (activeRequest) activeRequest.abort();
        activeRequest = new AbortController();
        tableBody.innerHTML = '<tr><td colspan="8" class="booking-empty">Đang tải danh sách đặt phòng...</td></tr>';
        const query = new URLSearchParams();
        const search = searchInput.value.trim();
        if (search) query.set('search', search);
        if (statusFilter.value) query.set('status', statusFilter.value);

        try {
            const response = await fetch(`/api/bookings/admin?${query}`, {
                headers: { Authorization: `Bearer ${token}` },
                signal: activeRequest.signal
            });
            const result = await response.json().catch(() => ({}));
            if (response.status === 401 || response.status === 403) {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                window.location.replace('../../login.html?mode=admin');
                return;
            }
            if (!response.ok) throw new Error(result.message || 'Không thể tải danh sách đặt phòng.');

            const bookings = result.data || [];
            resultCount.textContent = `Tìm thấy ${bookings.length} đơn đặt phòng`;
            if (!bookings.length) {
                tableBody.innerHTML = '<tr><td colspan="8" class="booking-empty">Không tìm thấy đơn đặt phòng phù hợp.</td></tr>';
                return;
            }

            tableBody.innerHTML = bookings.map((booking) => {
                const [label, badgeClass] = statusInfo(booking.booking_status);
                const canConfirm = booking.booking_status === 'pending';
                const canCancel = booking.booking_status === 'pending';
                const customer = escapeHtml(booking.customer_name || 'Khách hàng');
                const contact = [booking.customer_phone, booking.customer_email].filter(Boolean).map(escapeHtml);
                const contactLine = contact.map((item) => `<small>${item}</small>`).join('<br>');
                const bookingId = Number(booking.booking_id);
                return `<tr>
                    <td><a class="booking-detail-link" href="booking_detail.html?id=${encodeURIComponent(bookingId)}"><strong>#${escapeHtml(booking.booking_code || bookingId)}</strong></a></td>
                    <td>${customer}${contactLine ? `<br>${contactLine}` : ''}</td>
                    <td>${escapeHtml(booking.room_name || '—')}</td>
                    <td>${dateText(booking.check_in)} – ${dateText(booking.check_out)}</td>
                    <td>${dateTimeText(booking.created_at)}</td>
                    <td><strong>${Number(booking.total_amount || 0).toLocaleString('vi-VN')} ₫</strong></td>
                    <td><span class="status-badge ${badgeClass}">${label}</span></td>
                    <td class="booking-actions">
                        ${canConfirm ? `<button class="btn-action btn-edit" data-action="confirm" data-id="${bookingId}" title="Xác nhận đơn" aria-label="Xác nhận đơn"><i class="fa-solid fa-check"></i></button>` : ''}
                        ${canCancel ? `<button class="btn-action btn-delete" data-action="cancel" data-id="${bookingId}" title="Hủy đơn" aria-label="Hủy đơn"><i class="fa-solid fa-xmark"></i></button>` : '<span class="no-action">—</span>'}
                    </td>
                </tr>`;
            }).join('');
        } catch (error) {
            if (error.name === 'AbortError') return;
            resultCount.textContent = '';
            tableBody.innerHTML = `<tr><td colspan="8" class="booking-empty booking-error">${escapeHtml(error.message)}</td></tr>`;
        }
    }

    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(loadBookings, 300);
    });
    statusFilter.addEventListener('change', loadBookings);

    tableBody.addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        const { action, id } = button.dataset;
        let reason = '';
        if (action === 'confirm') {
            if (!window.confirm('Xác nhận duyệt đơn đặt phòng này?')) return;
        } else {
            reason = (window.prompt('Nhập lý do hủy đơn (từ 5 đến 500 ký tự):', '') || '').trim();
            if (reason.length < 5 || reason.length > 500) {
                if (reason.length) window.alert('Lý do hủy cần có từ 5 đến 500 ký tự.');
                return;
            }
        }

        button.disabled = true;
        try {
            const response = await fetch(`/api/bookings/admin/${encodeURIComponent(id)}/${action}`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${token}`,
                    ...(action === 'cancel' ? { 'Content-Type': 'application/json' } : {})
                },
                ...(action === 'cancel' ? { body: JSON.stringify({ reason }) } : {})
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.message || 'Không thể cập nhật đơn đặt phòng.');
            await loadBookings();
        } catch (error) {
            window.alert(error.message);
            button.disabled = false;
        }
    });

    loadBookings();
});
