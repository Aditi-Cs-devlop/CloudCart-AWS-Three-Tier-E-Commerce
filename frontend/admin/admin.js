
"use strict";

/* ==========================================
   CLOUDCART ADMIN DASHBOARD
   Connects to the existing Express admin API
========================================== */

const API_BASE = "/api/admin";

let currentPage = 1;
const pageLimit = 10;
let totalPages = 1;
let allOrders = [];
let currentSection = "overview";

const elements = {
    totalOrders: document.getElementById("totalOrders"),
    pendingOrders: document.getElementById("pendingOrders"),
    totalRevenue: document.getElementById("totalRevenue"),
    totalProducts: document.getElementById("totalProducts"),

    summaryPending: document.getElementById("summaryPending"),
    summaryProcessing: document.getElementById("summaryProcessing"),
    summaryShipped: document.getElementById("summaryShipped"),
    summaryDelivered: document.getElementById("summaryDelivered"),

    recentOrdersBody: document.getElementById("recentOrdersBody"),
    ordersTableBody: document.getElementById("ordersTableBody"),

    orderSearch: document.getElementById("orderSearch"),
    statusFilter: document.getElementById("statusFilter"),

    previousPage: document.getElementById("previousPage"),
    nextPage: document.getElementById("nextPage"),
    pageInfo: document.getElementById("pageInfo"),

    orderModal: document.getElementById("orderModal"),
    orderDetailsContent: document.getElementById("orderDetailsContent"),
    modalOrderTitle: document.getElementById("modalOrderTitle"),

    toastMessage: document.getElementById("toastMessage"),
    adminUsername: document.getElementById("adminUsername")
};


/* ==========================================
   HELPER FUNCTIONS
========================================== */

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, function(character) {
        const entities = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return entities[character];
    });
}


function formatCurrency(value) {
    const amount = Number(value || 0);

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2
    }).format(amount);
}


function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return escapeHTML(value);
    }

    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}


function getOrderId(order) {
    return order.id ?? order.orderId ?? order.order_id ?? "—";
}


function getOrderStatus(order) {
    return order.status ?? order.orderStatus ?? "Pending";
}


function getOrderTotal(order) {
    return order.totalAmount ??
        order.total_amount ??
        order.total ??
        order.amount ??
        0;
}


function getOrderDate(order) {
    return order.createdAt ??
        order.created_at ??
        order.orderDate ??
        order.order_date ??
        order.date ??
        null;
}


function getPaymentMethod(order) {
    return order.paymentMethod ??
        order.payment_method ??
        order.payment ??
        "—";
}


function getOrdersArray(data) {
    if (Array.isArray(data)) return data;

    if (Array.isArray(data.orders)) return data.orders;
    if (Array.isArray(data.result)) return data.result;
    if (Array.isArray(data.data)) return data.data;

    return [];
}


function showToast(message, type = "success") {
    if (!elements.toastMessage) return;

    elements.toastMessage.textContent = message;
    elements.toastMessage.className = "toast-message " + type;

    clearTimeout(showToast.timer);

    showToast.timer = setTimeout(() => {
        elements.toastMessage.classList.add("hidden");
    }, 3500);
}


async function apiRequest(endpoint, options = {}) {
    const response = await fetch(API_BASE + endpoint, {
        credentials: "same-origin",
        ...options,
        headers: {
            ...(options.headers || {})
        }
    });

    let data = {};

    try {
        data = await response.json();
    } catch {
        data = {};
    }

    if (response.status === 401 || response.status === 403) {
        window.location.replace("/admin/login.html");
        throw new Error("Your admin session has expired. Please sign in again.");
    }

    if (!response.ok) {
        throw new Error(data.message || "Something went wrong. Please try again.");
    }

    return data;
}


/* ==========================================
   AUTHENTICATION
========================================== */

async function checkAdminSession() {
    try {
        const data = await apiRequest("/me");

        const username =
            data.admin?.username ||
            data.username ||
            "Administrator";

        if (elements.adminUsername) {
            elements.adminUsername.textContent = username;
        }

        return true;

    } catch (error) {
        console.error("Session verification failed:", error);
        window.location.replace("/admin/login.html");
        return false;
    }
}


async function logoutAdmin() {
    const button = document.getElementById("logoutButton");

    if (button) {
        button.disabled = true;
        button.textContent = "Signing out...";
    }

    try {
        await apiRequest("/logout", {
            method: "POST"
        });
    } catch (error) {
        console.error("Logout request:", error.message);
    }

    window.location.replace("/admin/login.html");
}


/* ==========================================
   DASHBOARD STATISTICS
========================================== */

async function loadDashboardStats() {
    try {
        const data = await apiRequest("/stats");
        const stats = data.stats || data;

        elements.totalOrders.textContent =
            Number(stats.totalOrders || 0).toLocaleString("en-IN");

        elements.pendingOrders.textContent =
            Number(stats.pendingOrders || 0).toLocaleString("en-IN");

        elements.totalRevenue.textContent =
            formatCurrency(stats.totalRevenue || 0);

        elements.totalProducts.textContent =
            Number(stats.totalProducts || 0).toLocaleString("en-IN");

        elements.summaryPending.textContent =
            stats.pendingOrders ?? 0;

        elements.summaryProcessing.textContent =
            stats.processingOrders ?? 0;

        elements.summaryShipped.textContent =
            stats.shippedOrders ?? 0;

        elements.summaryDelivered.textContent =
            stats.deliveredOrders ?? 0;

    } catch (error) {
        console.error("Dashboard statistics:", error);
        showToast(error.message, "error");
    }
}


/* ==========================================
   ORDER TABLE ROW
========================================== */

function createOrderRow(order) {
    const id = getOrderId(order);
    const date = formatDate(getOrderDate(order));
    const payment = getPaymentMethod(order);
    const total = formatCurrency(getOrderTotal(order));
    const status = getOrderStatus(order);

    const safeStatus = String(status).toLowerCase();

    const statusClass = [
        "pending",
        "processing",
        "shipped",
        "delivered"
    ].includes(safeStatus) ? safeStatus : "pending";

    return `
        <tr>
            <td><strong>#${escapeHTML(id)}</strong></td>
            <td>${date}</td>
            <td>${escapeHTML(payment)}</td>
            <td><strong>${total}</strong></td>
            <td>
                <span class="status-badge ${statusClass}">
                    ${escapeHTML(status)}
                </span>
            </td>
            <td>
                <button
                    type="button"
                    class="view-order-btn"
                    data-order-id="${escapeHTML(id)}">
                    View Details
                </button>
            </td>
        </tr>
    `;
}


function showEmptyTable(message, target) {
    target.innerHTML = `
        <tr>
            <td colspan="6" class="table-message">
                ${escapeHTML(message)}
            </td>
        </tr>
    `;
}


/* ==========================================
   RECENT ORDERS
========================================== */

async function loadRecentOrders() {
    try {
        elements.recentOrdersBody.innerHTML = `
            <tr>
                <td colspan="6" class="table-message">
                    Loading recent orders...
                </td>
            </tr>
        `;

        const data = await apiRequest(
            "/orders?page=1&limit=5"
        );

        const orders = getOrdersArray(data);

        if (orders.length === 0) {
            showEmptyTable(
                "No orders found yet.",
                elements.recentOrdersBody
            );
            return;
        }

        elements.recentOrdersBody.innerHTML = orders
            .slice(0, 5)
            .map(createOrderRow)
            .join("");

    } catch (error) {
        console.error("Recent orders:", error);

        showEmptyTable(
            "Unable to load recent orders.",
            elements.recentOrdersBody
        );
    }
}


/* ==========================================
   ALL ORDERS
========================================== */

async function loadOrders(page = 1) {
    currentPage = page;

    try {
        elements.ordersTableBody.innerHTML = `
            <tr>
                <td colspan="6" class="table-message">
                    Loading orders...
                </td>
            </tr>
        `;

        const data = await apiRequest(
            `/orders?page=${currentPage}&limit=${pageLimit}`
        );

        allOrders = getOrdersArray(data);

        const pagination = data.pagination || {};

        const total = Number(
            pagination.total ??
            data.total ??
            data.totalOrders ??
            allOrders.length
        );

        totalPages = Number(
            pagination.totalPages ??
            data.totalPages ??
            Math.max(1, Math.ceil(total / pageLimit))
        );

        if (totalPages < 1) totalPages = 1;

        renderOrders(allOrders);
        updatePagination();

    } catch (error) {
        console.error("Orders loading:", error);

        showEmptyTable(
            "Unable to load orders. Please refresh.",
            elements.ordersTableBody
        );
    }
}


function renderOrders(orders) {
    const searchText =
        elements.orderSearch.value.trim().toLowerCase();

    const selectedStatus =
        elements.statusFilter.value.toLowerCase();

    const filteredOrders = orders.filter(order => {
        const id = String(getOrderId(order)).toLowerCase();

        const status =
            String(getOrderStatus(order)).toLowerCase();

        const matchesSearch =
            !searchText || id.includes(searchText);

        const matchesStatus =
            !selectedStatus || status === selectedStatus;

        return matchesSearch && matchesStatus;
    });

    if (filteredOrders.length === 0) {
        showEmptyTable(
            "No matching orders found.",
            elements.ordersTableBody
        );
        return;
    }

    elements.ordersTableBody.innerHTML =
        filteredOrders.map(createOrderRow).join("");
}


function updatePagination() {
    elements.pageInfo.textContent =
        `Page ${currentPage} of ${totalPages}`;

    elements.previousPage.disabled =
        currentPage <= 1;

    elements.nextPage.disabled =
        currentPage >= totalPages;
}


/* ==========================================
   ORDER DETAILS
========================================== */

async function openOrderDetails(orderId) {
    elements.orderModal.classList.remove("hidden");

    elements.modalOrderTitle.textContent =
        `Order #${orderId}`;

    elements.orderDetailsContent.innerHTML = `
        <p class="table-message">
            Loading order details...
        </p>
    `;

    try {
        const data = await apiRequest(
            `/orders/${encodeURIComponent(orderId)}`
        );

        const order = data.order || data.result || data;

        renderOrderDetails(order);

    } catch (error) {
        console.error("Order details:", error);

        elements.orderDetailsContent.innerHTML = `
            <p class="table-message">
                ${escapeHTML(error.message)}
            </p>
        `;
    }
}


function renderOrderDetails(order) {
    const id = getOrderId(order);
    const status = getOrderStatus(order);
    const items =
        order.items ||
        order.orderItems ||
        order.order_items ||
        [];

    const customerName =
        order.customerName ??
        order.customer_name ??
        "Not available";

    const email =
        order.email ?? "Not available";

    const phone =
        order.phone ?? "Not available";

    const address =
        order.address ?? "Not available";

    const city =
        order.city ?? "";

    const state =
        order.state ?? "";

    const postalCode =
        order.postalCode ??
        order.postal_code ??
        "";

    const location = [city, state, postalCode]
        .filter(Boolean)
        .join(", ");

    const itemRows = Array.isArray(items) && items.length
        ? items.map(item => {
            const name =
                item.productName ??
                item.product_name ??
                item.name ??
                "Product";

            const quantity =
                item.quantity ?? 1;

            const price =
                item.price ??
                item.unitPrice ??
                item.unit_price ??
                0;

            return `
                <tr>
                    <td>${escapeHTML(name)}</td>
                    <td>${escapeHTML(quantity)}</td>
                    <td>${formatCurrency(price)}</td>
                </tr>
            `;
        }).join("")
        : `
            <tr>
                <td colspan="3">No item details available.</td>
            </tr>
        `;

    const statusOptions = [
        "Pending",
        "Processing",
        "Shipped",
        "Delivered"
    ];

    const statusSelect = statusOptions.map(option => `
        <option
            value="${option}"
            ${String(status).toLowerCase() === option.toLowerCase() ? "selected" : ""}>
            ${option}
        </option>
    `).join("");

    elements.orderDetailsContent.innerHTML = `
        <div class="order-detail-section">
            <h3>Customer Information</h3>

            <div class="detail-grid">
                <div>
                    <small>Customer Name</small>
                    <strong>${escapeHTML(customerName)}</strong>
                </div>

                <div>
                    <small>Email</small>
                    <strong>${escapeHTML(email)}</strong>
                </div>

                <div>
                    <small>Phone</small>
                    <strong>${escapeHTML(phone)}</strong>
                </div>

                <div>
                    <small>Order Date</small>
                    <strong>${formatDate(getOrderDate(order))}</strong>
                </div>
            </div>

            <div class="address-block">
                <small>Delivery Address</small>
                <strong>
                    ${escapeHTML(address)}
                    ${location ? "<br>" + escapeHTML(location) : ""}
                </strong>
            </div>
        </div>

        <div class="order-detail-section">
            <h3>Ordered Products</h3>

            <div class="table-responsive">
                <table class="orders-table">
                    <thead>
                        <tr>
                            <th>Product</th>
                            <th>Quantity</th>
                            <th>Price</th>
                        </tr>
                    </thead>

                    <tbody>
                        ${itemRows}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="order-detail-section">
            <h3>Payment & Order Summary</h3>

            <div class="detail-grid">
                <div>
                    <small>Payment Method</small>
                    <strong>${escapeHTML(getPaymentMethod(order))}</strong>
                </div>

                <div>
                    <small>Order Total</small>
                    <strong>${formatCurrency(getOrderTotal(order))}</strong>
                </div>

                <div>
                    <small>Current Status</small>
                    <strong>${escapeHTML(status)}</strong>
                </div>
            </div>
        </div>

        <div class="order-detail-section">
            <h3>Update Order Status</h3>

            <div class="status-update-form">
                <select id="newOrderStatus" class="filter-select">
                    ${statusSelect}
                </select>

                <button
                    type="button"
                    class="primary-btn"
                    id="updateOrderStatusButton"
                    data-order-id="${escapeHTML(id)}">
                    Update Status
                </button>
            </div>

            <p class="status-update-note">
                Only update the status when the order has genuinely progressed.
            </p>
        </div>
    `;
}


/* ==========================================
   UPDATE ORDER STATUS
========================================== */

async function updateOrderStatus(orderId) {
    const select = document.getElementById("newOrderStatus");
    const button = document.getElementById("updateOrderStatusButton");

    if (!select || !button) return;

    const newStatus = select.value;

    button.disabled = true;
    button.textContent = "Updating...";

    try {
        await apiRequest(
            `/orders/${encodeURIComponent(orderId)}/status`,
            {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    status: newStatus
                })
            }
        );

        showToast("Order status updated successfully.");

        elements.orderModal.classList.add("hidden");

        await Promise.all([
            loadDashboardStats(),
            loadRecentOrders(),
            loadOrders(currentPage)
        ]);

    } catch (error) {
        console.error("Status update:", error);
        showToast(error.message, "error");

        button.disabled = false;
        button.textContent = "Update Status";
    }
}


/* ==========================================
   SECTION NAVIGATION
========================================== */

function showSection(section) {
    currentSection = section;

    document.getElementById("overviewSection")
        .classList.toggle("hidden", section !== "overview");

    document.getElementById("ordersSection")
        .classList.toggle("hidden", section !== "orders");

    document.getElementById("pageTitle").textContent =
        section === "orders"
            ? "Order Management"
            : "Dashboard Overview";

    document.querySelectorAll(".nav-link[data-section]")
        .forEach(link => {
            link.classList.toggle(
                "active",
                link.dataset.section === section
            );
        });

    document.getElementById("sidebar")
        .classList.remove("sidebar-open");

    if (section === "orders") {
        loadOrders(1);
    }
}


/* ==========================================
   EVENT LISTENERS
========================================== */

// Navigation
document.querySelectorAll(".nav-link[data-section]")
    .forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();
            showSection(link.dataset.section);
        });
    });


// View all orders
document.getElementById("viewAllOrders")
    .addEventListener("click", () => {
        showSection("orders");
    });


// Refresh dashboard
document.getElementById("refreshButton")
    .addEventListener("click", async () => {
        await Promise.all([
            loadDashboardStats(),
            loadRecentOrders()
        ]);

        showToast("Dashboard refreshed.");
    });


// Refresh orders
document.getElementById("ordersRefreshButton")
    .addEventListener("click", () => {
        loadOrders(currentPage);
    });


// Logout
document.getElementById("logoutButton")
    .addEventListener("click", logoutAdmin);


// Search
elements.orderSearch.addEventListener("input", () => {
    renderOrders(allOrders);
});


// Status filter
elements.statusFilter.addEventListener("change", () => {
    renderOrders(allOrders);
});


// Previous page
elements.previousPage.addEventListener("click", () => {
    if (currentPage > 1) {
        loadOrders(currentPage - 1);
    }
});


// Next page
elements.nextPage.addEventListener("click", () => {
    if (currentPage < totalPages) {
        loadOrders(currentPage + 1);
    }
});


// View order details using event delegation
document.addEventListener("click", event => {
    const button = event.target.closest(".view-order-btn");

    if (button) {
        openOrderDetails(button.dataset.orderId);
    }
});


// Update order status
document.addEventListener("click", event => {
    const button = event.target.closest("#updateOrderStatusButton");

    if (button) {
        updateOrderStatus(button.dataset.orderId);
    }
});


// Close modal
function closeOrderModal() {
    elements.orderModal.classList.add("hidden");
}

document.getElementById("closeModal")
    .addEventListener("click", closeOrderModal);

document.getElementById("closeModalFooter")
    .addEventListener("click", closeOrderModal);


// Close modal when clicking outside
elements.orderModal.addEventListener("click", event => {
    if (event.target === elements.orderModal) {
        closeOrderModal();
    }
});


// Mobile sidebar
document.getElementById("menuToggle")
    .addEventListener("click", () => {
        document.getElementById("sidebar")
            .classList.toggle("sidebar-open");
    });


// Escape key closes modal
document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
        closeOrderModal();
    }
});


/* ==========================================
   INITIALIZE DASHBOARD
========================================== */

async function initializeDashboard() {
    const authenticated = await checkAdminSession();

    if (!authenticated) return;

    await Promise.all([
        loadDashboardStats(),
        loadRecentOrders()
    ]);
}

initializeDashboard();

