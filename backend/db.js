const mysql = require("mysql2");
const fs = require("fs");

const db = mysql.createPool({
    host: "cloudcart-db.cxgqkkqgsr5g.ap-south-1.rds.amazonaws.com",
    user: "cloudcartadmin",
    password: process.env.DB_PASSWORD,
    database: "cloudcart",
    port: 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    ssl: {
        ca: fs.readFileSync("/home/ec2-user/global-bundle.pem"),
        rejectUnauthorized: true
    }
});

db.getConnection((err, connection) => {
    if (err) {
        console.error("Database connection failed:", err.message);
        return;
    }

    console.log("CloudCart connected securely to Amazon RDS MySQL!");
    connection.release();
});

module.exports = db;
