
const express = require("express");
const db = require("./db");

const {
    S3Client,
    GetObjectCommand
} = require("@aws-sdk/client-s3");

const {
    getSignedUrl
} = require("@aws-sdk/s3-request-presigner");

const app = express();
const PORT = 4000;

const REGION = process.env.AWS_REGION || "ap-south-1";
const BUCKET = process.env.S3_BUCKET;

const s3 = new S3Client({
    region: REGION
});

app.use(express.json({ limit: "20kb" }));
app.use("/admin", require("./admin"));
// Home API
app.get("/", (req, res) => {
    res.json({
        message: "Welcome to CloudCart Backend API!",
        status: "Running"
    });
});

// Health check
app.get("/health", (req, res) => {
    res.json({
        status: "Healthy",
        service: "CloudCart Backend"
    });
});

// Database connection test
app.get(["/api/db-test", "/db-test"], (req, res) => {
    db.query("SELECT NOW() AS databaseTime", (err, results) => {
        if (err) {
            console.error("Database query failed:", err.message);

            return res.status(500).json({
                status: "Failed",
                message: "Database query failed"
            });
        }

        res.json({
            status: "Connected",
            database: "CloudCart MySQL",
            time: results[0].databaseTime
        });
    });
});

// Generate temporary S3 image URL
async function addSignedImageUrl(product) {
    const productData = { ...product };

    if (!productData.image_url) {
        productData.image_url = null;
        return productData;
    }

    // Only sign keys stored inside the products folder
    if (!productData.image_url.startsWith("products/")) {
        return productData;
    }

    if (!BUCKET) {
        throw new Error("S3_BUCKET environment variable is missing");
    }

    const command = new GetObjectCommand({
        Bucket: BUCKET,
        Key: productData.image_url
    });

    productData.image_url = await getSignedUrl(s3, command, {
        expiresIn: 3600
    });

    return productData;
}

// Get all products
app.get(["/api/products", "/products"], (req, res) => {
    db.query("SELECT * FROM products ORDER BY id ASC", async (err, results) => {
        if (err) {
            console.error("Products query failed:", err.message);

            return res.status(500).json({
                status: "Failed",
                message: "Could not fetch products"
            });
        }

        try {
            const products = await Promise.all(
                results.map(addSignedImageUrl)
            );

            res.json({
                status: "Success",
                count: products.length,
                products
            });
        } catch (error) {
            console.error("S3 image signing failed:", error.message);

            res.status(500).json({
                status: "Failed",
                message: "Could not generate product image URLs"
            });
        }
    });
});

// Get a single product by ID
app.get(["/api/products/:id", "/products/:id"], (req, res) => {
    const productId = req.params.id;

    if (!/^[1-9]\d*$/.test(productId)) {
        return res.status(400).json({
            status: "Failed",
            message: "Invalid product ID"
        });
    }

    db.query(
        "SELECT * FROM products WHERE id = ?",
        [productId],
        async (err, results) => {
            if (err) {
                console.error("Product query failed:", err.message);

                return res.status(500).json({
                    status: "Failed",
                    message: "Could not fetch product"
                });
            }

            if (results.length === 0) {
                return res.status(404).json({
                    status: "Failed",
                    message: "Product not found"
                });
            }

            try {
                const product = await addSignedImageUrl(results[0]);

                res.json({
                    status: "Success",
                    product
                });
            } catch (error) {
                console.error("S3 image signing failed:", error.message);

                res.status(500).json({
                    status: "Failed",
                    message: "Could not generate product image URL"
                });
            }
        }
    );
});

// Place a Cash on Delivery order
app.post(["/api/orders", "/orders"], async (req, res) => {
    const {
        customerName,
        email,
        phone,
        address,
        city,
        state,
        postalCode,
        items
    } = req.body || {};

    // Validate customer information
    if (
        typeof customerName !== "string" ||
        customerName.trim().length < 2 ||
        customerName.trim().length > 150 ||
        typeof email !== "string" ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof phone !== "string" ||
        !/^\+?[0-9\s-]{10,15}$/.test(phone.trim()) ||
        typeof address !== "string" ||
        address.trim().length < 5 ||
        address.trim().length > 1000 ||
        typeof city !== "string" ||
        !city.trim() ||
        city.trim().length > 100 ||
        typeof state !== "string" ||
        !state.trim() ||
        state.trim().length > 100 ||
        typeof postalCode !== "string" ||
        !/^\d{6}$/.test(postalCode.trim())
    ) {
        return res.status(400).json({
            status: "Failed",
            message: "Please provide valid customer and delivery details. PIN code must contain 6 digits."
        });
    }

    // Validate cart items
    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
        return res.status(400).json({
            status: "Failed",
            message: "Your cart is empty or contains too many items."
        });
    }

    // Combine repeated product IDs and validate quantities
    const quantities = new Map();

    for (const item of items) {
        const productId = Number(item?.id);
        const quantity = Number(item?.quantity);

        if (
            !Number.isSafeInteger(productId) ||
            productId <= 0 ||
            !Number.isSafeInteger(quantity) ||
            quantity <= 0 ||
            quantity > 100
        ) {
            return res.status(400).json({
                status: "Failed",
                message: "One or more cart items are invalid."
            });
        }

        const newQuantity = (quantities.get(productId) || 0) + quantity;

        if (newQuantity > 100) {
            return res.status(400).json({
                status: "Failed",
                message: "Maximum quantity per product is 100."
            });
        }

        quantities.set(productId, newQuantity);
    }

    let connection;
    let transactionStarted = false;

    try {
        connection = await db.promise().getConnection();

        await connection.beginTransaction();
        transactionStarted = true;

        const productIds = [...quantities.keys()];
        const placeholders = productIds.map(() => "?").join(",");

        // Lock product rows so concurrent orders cannot oversell stock
        const [products] = await connection.query(
            `SELECT id, name, price, stock
             FROM products
             WHERE id IN (${placeholders})
             ORDER BY id
             FOR UPDATE`,
            productIds
        );

        if (products.length !== productIds.length) {
            await connection.rollback();
            transactionStarted = false;

            return res.status(400).json({
                status: "Failed",
                message: "One or more products in your cart no longer exist."
            });
        }

        let subtotal = 0;
        const orderItems = [];

        for (const product of products) {
            const quantity = quantities.get(product.id);
            const availableStock = Number(product.stock);
            const unitPrice = Number(product.price);

            if (availableStock < quantity) {
                await connection.rollback();
                transactionStarted = false;

                return res.status(409).json({
                    status: "Failed",
                    message: `Insufficient stock for ${product.name}. Available quantity: ${availableStock}.`
                });
            }

            if (!Number.isFinite(unitPrice) || unitPrice < 0) {
                throw new Error("Invalid product price in database");
            }

            const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
            subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

            orderItems.push({
                productId: product.id,
                productName: product.name,
                unitPrice,
                quantity,
                lineTotal
            });
        }

        // COD only: no online payment is collected
        const total = subtotal;

        const [orderResult] = await connection.query(
            `INSERT INTO orders
             (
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
                status
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, 'COD', ?, ?, 'Pending')`,
            [
                customerName.trim(),
                email.trim().toLowerCase(),
                phone.trim(),
                address.trim(),
                city.trim(),
                state.trim(),
                postalCode.trim(),
                subtotal.toFixed(2),
                total.toFixed(2)
            ]
        );

        const orderId = orderResult.insertId;

        for (const item of orderItems) {
            await connection.query(
                `INSERT INTO order_items
                 (
                    order_id,
                    product_id,
                    product_name,
                    unit_price,
                    quantity,
                    line_total
                 )
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    orderId,
                    item.productId,
                    item.productName,
                    item.unitPrice.toFixed(2),
                    item.quantity,
                    item.lineTotal.toFixed(2)
                ]
            );

            await connection.query(
                `UPDATE products
                 SET stock = stock - ?
                 WHERE id = ? AND stock >= ?`,
                [
                    item.quantity,
                    item.productId,
                    item.quantity
                ]
            );
        }

        await connection.commit();
        transactionStarted = false;

        console.log(`CloudCart order ${orderId} created successfully.`);

        return res.status(201).json({
            status: "Success",
            message: "Your order has been placed successfully.",
            order: {
                id: orderId,
                paymentMethod: "COD",
                status: "Pending",
                subtotal: subtotal.toFixed(2),
                total: total.toFixed(2),
                items: orderItems.map(item => ({
                    productId: item.productId,
                    productName: item.productName,
                    unitPrice: item.unitPrice.toFixed(2),
                    quantity: item.quantity,
                    lineTotal: item.lineTotal.toFixed(2)
                }))
            }
        });

    } catch (error) {
        if (connection && transactionStarted) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error("Order rollback failed:", rollbackError.message);
            }
        }

        console.error("Order creation failed:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "We could not place your order. Please try again."
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});

// Get safe order confirmation details
app.get(["/api/orders/:id", "/orders/:id"], async (req, res) => {
    const orderId = req.params.id;

    if (!/^[1-9]\d*$/.test(orderId)) {
        return res.status(400).json({
            status: "Failed",
            message: "Invalid order ID"
        });
    }

    try {
        const [orders] = await db.promise().query(
            `SELECT
                id,
                payment_method,
                subtotal,
                total,
                status,
                created_at
             FROM orders
             WHERE id = ?`,
            [orderId]
        );

        if (orders.length === 0) {
            return res.status(404).json({
                status: "Failed",
                message: "Order not found"
            });
        }

        const [items] = await db.promise().query(
            `SELECT
                product_id,
                product_name,
                unit_price,
                quantity,
                line_total
             FROM order_items
             WHERE order_id = ?
             ORDER BY id ASC`,
            [orderId]
        );

        return res.json({
            status: "Success",
            order: orders[0],
            items
        });

    } catch (error) {
        console.error("Order lookup failed:", error.message);

        return res.status(500).json({
            status: "Failed",
            message: "Could not retrieve order details"
        });
    }
});

// Handle malformed JSON
app.use((error, req, res, next) => {
    if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
        return res.status(400).json({
            status: "Failed",
            message: "Invalid JSON request body."
        });
    }

    next(error);
});

// Start backend server
app.listen(PORT, "0.0.0.0", () => {
    console.log(`CloudCart backend running on port ${PORT}`);
});

