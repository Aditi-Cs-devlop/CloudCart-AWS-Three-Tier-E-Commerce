
const express = require("express");
const crypto = require("crypto");
const { promisify } = require("util");
const db = require("./db");

const router = express.Router();
const scryptAsync = promisify(crypto.scrypt);

const COOKIE_NAME = "cloudcart_admin";
const SESSION_DURATION = 8 * 60 * 60 * 1000;
const LOGIN_WINDOW = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;

const TRUSTED_ORIGIN = "https://cloudcart-project.duckdns.org";

const loginAttempts = new Map();

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH;
const ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET;

const COOKIE_SECURE = process.env.ADMIN_COOKIE_SECURE === "true";

if (!ADMIN_USERNAME || !ADMIN_PASSWORD_HASH || !ADMIN_TOKEN_SECRET) {
    console.error("CloudCart admin environment variables are missing.");
}

router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    next();
});

// CSRF protection: reject state-changing requests from other origins.
router.use((req, res, next) => {
    const stateChangingMethods = ["POST", "PUT", "PATCH", "DELETE"];

    if (!stateChangingMethods.includes(req.method)) {
        return next();
    }

    const origin = req.get("Origin");

    if (origin !== TRUSTED_ORIGIN) {
        return res.status(403).json({
            status: "Failed",
            message: "Request origin is not allowed."
        });
    }

    next();
});

function safeEqual(a, b) {
    const first = Buffer.from(String(a));
    const second = Buffer.from(String(b));

    if (first.length !== second.length) {
        return false;
    }

    return crypto.timingSafeEqual(first, second);
}

function getClientIP(req) {
    return req.socket.remoteAddress || "unknown";
}

function isRateLimited(ip) {
    const record = loginAttempts.get(ip);

    if (!record) {
        return false;
    }

    if (Date.now() - record.startedAt > LOGIN_WINDOW) {
        loginAttempts.delete(ip);
        return false;
    }

    return record.count >= MAX_LOGIN_ATTEMPTS;
}

function recordFailedLogin(ip) {
    const now = Date.now();
    let record = loginAttempts.get(ip);

    if (!record || now - record.startedAt > LOGIN_WINDOW) {
        record = {
            count: 0,
            startedAt: now
        };
    }

    record.count += 1;
    loginAttempts.set(ip, record);
}

function clearFailedLogins(ip) {
    loginAttempts.delete(ip);
}

async function verifyPassword(password) {
    try {
        const parts = ADMIN_PASSWORD_HASH.split(":");

        if (parts.length !== 2) {
            return false;
        }

        const [salt, storedHash] = parts;

        if (!/^[a-f0-9]{32}$/i.test(salt)) {
            return false;
        }

        if (!/^[a-f0-9]{128}$/i.test(storedHash)) {
            return false;
        }

        const suppliedHash = await scryptAsync(
            password,
            salt,
            64
        );

        return safeEqual(
            suppliedHash.toString("hex"),
            storedHash
        );
    } catch (error) {
        console.error("Admin password verification error:", error.message);
        return false;
    }
}

function createSessionToken(username) {
    const payload = {
        username,
        expiresAt: Date.now() + SESSION_DURATION
    };

    const encodedPayload = Buffer
        .from(JSON.stringify(payload))
        .toString("base64url");

    const signature = crypto
        .createHmac("sha256", ADMIN_TOKEN_SECRET)
        .update(encodedPayload)
        .digest("base64url");

    return `${encodedPayload}.${signature}`;
}

function verifySessionToken(token) {
    try {
        if (!token || typeof token !== "string") {
            return null;
        }

        const parts = token.split(".");

        if (parts.length !== 2) {
            return null;
        }

        const [encodedPayload, suppliedSignature] = parts;

        const expectedSignature = crypto
            .createHmac("sha256", ADMIN_TOKEN_SECRET)
            .update(encodedPayload)
            .digest("base64url");

        if (!safeEqual(suppliedSignature, expectedSignature)) {
            return null;
        }

        const payload = JSON.parse(
            Buffer.from(encodedPayload, "base64url").toString("utf8")
        );

        if (
            payload.username !== ADMIN_USERNAME ||
            typeof payload.expiresAt !== "number" ||
            payload.expiresAt <= Date.now()
        ) {
            return null;
        }

        return payload;
    } catch (error) {
        return null;
    }
}

function setAdminCookie(res, token) {
    const cookieParts = [
        `${COOKIE_NAME}=${token}`,
        "HttpOnly",
        "SameSite=Strict",
        "Path=/",
        `Max-Age=${SESSION_DURATION / 1000}`
    ];

    if (COOKIE_SECURE) {
        cookieParts.push("Secure");
    }

    res.setHeader("Set-Cookie", cookieParts.join("; "));
}

function clearAdminCookie(res) {
    const cookieParts = [
        `${COOKIE_NAME}=`,
        "HttpOnly",
        "SameSite=Strict",
        "Path=/",
        "Max-Age=0"
    ];

    if (COOKIE_SECURE) {
        cookieParts.push("Secure");
    }

    res.setHeader("Set-Cookie", cookieParts.join("; "));
}

function getCookie(req, name) {
    const cookieHeader = req.headers.cookie;

    if (!cookieHeader) {
        return null;
    }

    const cookies = cookieHeader.split(";");

    for (const cookie of cookies) {
        const separator = cookie.indexOf("=");

        if (separator === -1) {
            continue;
        }

        const key = cookie.slice(0, separator).trim();
        const value = cookie.slice(separator + 1).trim();

        if (key === name) {
            return value;
        }
    }

    return null;
}

function requireAdmin(req, res, next) {
    const token = getCookie(req, COOKIE_NAME);
    const session = verifySessionToken(token);

    if (!session) {
        return res.status(401).json({
            status: "Failed",
            message: "Admin authentication required."
        });
    }

    req.admin = {
        username: session.username
    };

    next();
}

// POST /admin/login
router.post("/login", async (req, res) => {
    try {
        const ip = getClientIP(req);

        if (isRateLimited(ip)) {
            return res.status(429).json({
                status: "Failed",
                message: "Too many login attempts. Try again later."
            });
        }

        const { username, password } = req.body || {};

        if (
            typeof username !== "string" ||
            typeof password !== "string" ||
            username.length > 100 ||
            password.length > 200
        ) {
            recordFailedLogin(ip);

            return res.status(400).json({
                status: "Failed",
                message: "Username and password are required."
            });
        }

        const usernameValid = safeEqual(username, ADMIN_USERNAME);
        const passwordValid = await verifyPassword(password);

        if (!usernameValid || !passwordValid) {
            recordFailedLogin(ip);

            return res.status(401).json({
                status: "Failed",
                message: "Invalid admin username or password."
            });
        }

        clearFailedLogins(ip);

        const token = createSessionToken(ADMIN_USERNAME);
        setAdminCookie(res, token);

        return res.status(200).json({
            status: "Success",
            message: "Admin login successful.",
            admin: {
                username: ADMIN_USERNAME
            }
        });
    } catch (error) {
        console.error("Admin login error:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "Admin login could not be completed."
        });
    }
});

// POST /admin/logout
router.post("/logout", (req, res) => {
    clearAdminCookie(res);

    return res.status(200).json({
        status: "Success",
        message: "Admin logged out successfully."
    });
});

// GET /admin/me
router.get("/me", requireAdmin, (req, res) => {
    return res.status(200).json({
        status: "Success",
        authenticated: true,
        admin: {
            username: req.admin.username
        }
    });
});

// GET /admin/stats
router.get("/stats", requireAdmin, async (req, res) => {
    try {
        const [orderRows] = await db.promise().query(`
            SELECT
                COUNT(*) AS totalOrders,
                COALESCE(SUM(CASE
                    WHEN status = 'Pending' THEN 1
                    ELSE 0
                END), 0) AS pendingOrders,
                COALESCE(SUM(CASE
                    WHEN status = 'Processing' THEN 1
                    ELSE 0
                END), 0) AS processingOrders,
                COALESCE(SUM(CASE
                    WHEN status = 'Shipped' THEN 1
                    ELSE 0
                END), 0) AS shippedOrders,
                COALESCE(SUM(CASE
                    WHEN status = 'Delivered' THEN 1
                    ELSE 0
                END), 0) AS deliveredOrders,
                COALESCE(SUM(total), 0) AS totalRevenue
            FROM orders
        `);

        const [productRows] = await db.promise().query(`
            SELECT COUNT(*) AS totalProducts
            FROM products
        `);

        return res.status(200).json({
            status: "Success",
            stats: {
                totalOrders: Number(orderRows[0].totalOrders),
                pendingOrders: Number(orderRows[0].pendingOrders),
                processingOrders: Number(orderRows[0].processingOrders),
                shippedOrders: Number(orderRows[0].shippedOrders),
                deliveredOrders: Number(orderRows[0].deliveredOrders),
                totalRevenue: Number(orderRows[0].totalRevenue),
                totalProducts: Number(productRows[0].totalProducts)
            }
        });
    } catch (error) {
        console.error("Admin stats error:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "Could not load dashboard statistics."
        });
    }
});

// GET /admin/orders?page=1&limit=10
router.get("/orders", requireAdmin, async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            50,
            Math.max(1, parseInt(req.query.limit, 10) || 10)
        );

        const offset = (page - 1) * limit;

        const [countRows] = await db.promise().query(`
            SELECT COUNT(*) AS total
            FROM orders
        `);

        const [orders] = await db.promise().query(
            `
            SELECT
                id,
                customer_name,
                email,
                phone,
                address,
                city,
                state,
                postal_code,
                payment_method,
                subtotal,
                total,
                status,
                created_at
            FROM orders
            ORDER BY created_at DESC, id DESC
            LIMIT ? OFFSET ?
            `,
            [limit, offset]
        );

        return res.status(200).json({
            status: "Success",
            pagination: {
                page,
                limit,
                total: Number(countRows[0].total),
                totalPages: Math.ceil(Number(countRows[0].total) / limit)
            },
            orders
        });
    } catch (error) {
        console.error("Admin orders error:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "Could not load orders."
        });
    }
});

// GET /admin/orders/:id
router.get("/orders/:id", requireAdmin, async (req, res) => {
    try {
        const orderId = Number(req.params.id);

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            return res.status(400).json({
                status: "Failed",
                message: "Invalid order ID."
            });
        }

        const [orderRows] = await db.promise().query(
            `
            SELECT *
            FROM orders
            WHERE id = ?
            LIMIT 1
            `,
            [orderId]
        );

        if (orderRows.length === 0) {
            return res.status(404).json({
                status: "Failed",
                message: "Order not found."
            });
        }

        const [items] = await db.promise().query(
            `
            SELECT
                product_id,
                product_name,
                unit_price,
                quantity,
                line_total
            FROM order_items
            WHERE order_id = ?
            ORDER BY id ASC
            `,
            [orderId]
        );

        return res.status(200).json({
            status: "Success",
            order: {
                ...orderRows[0],
                items
            }
        });
    } catch (error) {
        console.error("Admin order detail error:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "Could not load order details."
        });
    }
});

// PATCH /admin/orders/:id/status
router.patch("/orders/:id/status", requireAdmin, async (req, res) => {
    try {
        const orderId = Number(req.params.id);
        const { status } = req.body || {};

        const allowedStatuses = [
            "Pending",
            "Processing",
            "Shipped",
            "Delivered"
        ];

        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            return res.status(400).json({
                status: "Failed",
                message: "Invalid order ID."
            });
        }

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                status: "Failed",
                message: "Invalid order status."
            });
        }

        const [result] = await db.promise().query(
            `
            UPDATE orders
            SET status = ?
            WHERE id = ?
            `,
            [status, orderId]
        );

        if (result.affectedRows === 0) {
            const [existing] = await db.promise().query(
                "SELECT id FROM orders WHERE id = ? LIMIT 1",
                [orderId]
            );

            if (existing.length === 0) {
                return res.status(404).json({
                    status: "Failed",
                    message: "Order not found."
                });
            }
        }

        return res.status(200).json({
            status: "Success",
            message: "Order status updated successfully.",
            orderId,
            newStatus: status
        });
    } catch (error) {
        console.error("Admin status update error:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "Could not update order status."
        });
    }
});

// Unknown admin endpoint
router.use((req, res) => {
    return res.status(404).json({
        status: "Failed",
        message: "Admin endpoint not found."
    });
});

module.exports = router;

