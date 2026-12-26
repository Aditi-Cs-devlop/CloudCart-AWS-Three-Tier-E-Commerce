# CloudCart – AWS Three-Tier E-Commerce Application

CloudCart is a full-stack e-commerce web application deployed on Amazon Web Services (AWS). It follows a three-tier architecture that separates the frontend, application backend, and database.

## Architecture

- **Web Tier:** Amazon EC2 with Nginx serving the frontend over HTTPS.
- **Application Tier:** Private Amazon EC2 instance running Node.js and Express REST APIs.
- **Database Tier:** Amazon RDS MySQL hosted in private subnets.
- **Object Storage:** Amazon S3 for product images.
- **Networking:** Amazon VPC, public and private subnets, route tables, Internet Gateway, and security groups.
- **Private Connectivity:** S3 Gateway VPC Endpoint.
- **Security:** IAM role-based S3 access, HTTPS encryption, and protected admin authentication.

## Technology Stack

**Frontend**
- HTML5
- CSS3
- JavaScript

**Backend**
- Node.js
- Express.js
- MySQL2
- AWS SDK for JavaScript

**AWS Services**
- Amazon EC2
- Amazon VPC
- Amazon RDS (MySQL)
- Amazon S3
- AWS IAM
- S3 Gateway Endpoint

**Deployment and Networking**
- Nginx
- DuckDNS
- Certbot
- Let's Encrypt SSL

## Features

### Customer Features
- Browse products and view product details.
- Add products to the shopping cart.
- Update product quantities and remove items.
- Checkout with Cash on Delivery.
- View order confirmation and order details.

### Admin Features
- Admin authentication and logout.
- Dashboard statistics.
- View and search customer orders.
- Filter orders and view order details.
- Update order statuses.

## Project Structure

```text
CloudCart/
├── backend/
│   ├── admin.js
│   ├── db.js
│   ├── server.js
│   ├── package.json
│   └── package-lock.json
│
├── frontend/
│   ├── index.html
│   ├── assets/
│   │   └── css/
│   │       └── style.css
│   ├── admin/
│   │   ├── login.html
│   │   ├── index.html
│   │   ├── admin.js
│   │   └── style.css
│   ├── cart/
│   │   └── index.html
│   ├── checkout/
│   │   └── index.html
│   ├── confirmation/
│   │   └── index.html
│   └── product/
│       └── index.html
│
├── .gitignore
└── README.md
```

## Environment Configuration

The backend uses environment variables for configuration:

- `DB_PASSWORD`
- `AWS_REGION`
- `S3_BUCKET`
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD_HASH`
- `ADMIN_TOKEN_SECRET`
- `ADMIN_COOKIE_SECURE`

Actual credentials, private keys, and environment files must never be committed to the repository.

## Deployment Overview

1. Create and configure the AWS VPC and networking.
2. Deploy the public web EC2 instance.
3. Deploy the private application EC2 instance.
4. Configure the private RDS MySQL database.
5. Configure S3 storage and IAM role-based access.
6. Deploy the Node.js backend.
7. Configure Nginx as a reverse proxy.
8. Configure HTTPS using Let's Encrypt SSL.

## Future Improvements

- Online payment gateway integration.
- Automated testing.
- CI/CD pipeline.
- Infrastructure as Code.
- Enhanced monitoring and logging.

## Author

**Aditi Sawale**

Computer Engineering Student | Cloud Computing | Backend Development
