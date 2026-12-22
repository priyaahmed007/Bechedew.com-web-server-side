<div align="center">

# ⚙️ Bechedaw.com API

### The engine behind Bechedaw.com

**Secure REST API for a community marketplace of pre-owned goods**

![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express.js-000000?style=for-the-badge&logo=express)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-Secured-FFC53D?style=for-the-badge)
![Gemini](https://img.shields.io/badge/Google_Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white)

🌐 **[Live Website](https://YOUR-SITE.vercel.app)** · 🔌 **[API](https://YOUR-SERVER.onrender.com)** · 🖥️ **[Client Repository](https://github.com/priyaahmed007/YOUR-CLIENT-REPO)** · 👩‍💻 **[Developer Portfolio](https://priya-ahmed.vercel.app/)**

</div>

---

## 📖 About

This is the **server side** of [Bechedaw.com](https://YOUR-SITE.vercel.app), a marketplace where people buy and sell pre-owned goods. It handles everything that must be trusted: who is allowed to do what, what things cost, whether a payment really happened, and what numbers appear on the dashboards.

The browser never decides prices, roles or payment results. The server always does.

---

## ✨ What the Server Does

### 🔐 Authentication and role protection
- Every protected request carries a **JWT token** issued by BetterAuth
- The server verifies each token against the website's public keys
- Three roles are enforced on every route: **admin, seller and user**
- The account is re-checked on each request, so bans, suspensions and approvals take effect immediately
- Pending and suspended sellers cannot use seller features
- Users can only see and change their own orders, listings and reviews

### 🏪 Seller and listing workflow
1. A visitor registers as a seller, or an existing user applies with business details and a private document
2. An admin approves or rejects the application
3. Approved sellers create listings, which wait for admin approval
4. Approved listings appear on the public marketplace
5. Editing a listing sends it back for review, and deleting a listing keeps old order records safe

### 🔎 Advanced search
Search, category, price range, condition, location, sorting (newest, price, popularity) and pagination are all done **inside the database query**, never on already-loaded data.

### 💳 Payments with SSLCommerz
1. The buyer confirms delivery details
2. The server reads the real price from the database and starts the payment
3. After payment, SSLCommerz calls the server back
4. The server **asks SSLCommerz to verify** the payment, checking transaction ID, amount and currency
5. Only then is the payment saved as paid and the order confirmed
6. Duplicate payments are blocked, and if an item was sold to someone else first, the order is cancelled for refund

### 📦 Orders and reviews
- Seller ships, then the buyer (or seller) marks it delivered
- Buyers can cancel unpaid orders and request refunds on paid ones
- One review per delivered order, only by the real buyer
- Admin reviews refund requests and handles refunds

### 🔔 Notifications
Sellers are told when listings are approved or rejected and when a paid order arrives. Users are told when their seller application is decided. Buyers are told when payment succeeds.

### 🤖 AI shopping assistant
- All AI requests go through the server, so the Gemini key is never exposed
- The server first finds matching real listings and sends the AI only safe public details
- The AI is instructed to recommend only those listings and never invent products, prices or availability
- Messages are limited and rate-limited to prevent abuse

### 📊 Analytics with MongoDB aggregation
All dashboard numbers are calculated on the server using aggregation pipelines:
- Listings, orders and revenue per seller
- Monthly revenue and order trends
- Listing status distribution
- Most popular categories
- Platform-wide totals for admin
- Seller application and approval trends

---

## 🗄️ Database

MongoDB collections used by the platform:

| Collection | Purpose |
|---|---|
| `users` | All accounts with role, seller status, ban and suspend flags, wishlist |
| `categories` | Product categories, which can be hidden but not deleted while in use |
| `listings` | Products with status, featured flag, views and images |
| `orders` | Purchases with order status, payment status and refund requests |
| `payments` | Payment records with a unique transaction ID and verified gateway response |
| `reviews` | Ratings and comments, one per order |
| `sellerApplications` | Seller requests with private documents and approval history |
| `notifications` | In-app messages for sellers, buyers and users |

---

## 🛡️ Security Highlights

- ✅ JWT verification with role checks on every protected route
- ✅ Prices and totals always come from the database
- ✅ Payments verified with the gateway before any status changes
- ✅ Duplicate and invalid payments blocked
- ✅ Validation on every form field, including price, images and category
- ✅ Seller documents stored privately and shown to admin through signed links
- ✅ Search text is sanitised before it reaches the database
- ✅ Rate limiting on the AI assistant
- ✅ Credentials and API keys kept in environment variables, never in GitHub
- ✅ Friendly, consistent error messages for every failure

---

## 🧰 Technologies and npm Packages

**Runtime and framework:** Node.js, Express.js, JavaScript

**Database:** MongoDB with the official `mongodb` driver

**Packages:** `express`, `cors`, `dotenv`, `mongodb`, `jose` (JWT verification)

**External services:** SSLCommerz (payments), Google Gemini (AI assistant), Cloudinary (images and private documents), MongoDB Atlas (database)

---

## 🔑 Demo Accounts

| Role | Email | Password |
|---|---|---|
| 🛡️ Admin | admin@bechedaw.com | Admin123 |
| 🏪 Approved Seller | seller@bechedaw.com | Seller123 |
| ⏳ Pending Seller | pending@bechedaw.com | Seller123 |
| 🛒 Buyer | buyer@bechedaw.com | Buyer123 |
| 🚫 Banned User | banned@bechedaw.com | Buyer123 |

Payments use the SSLCommerz sandbox, so no real money is ever charged.

---

## 👩‍💻 Developer

**Priya Ahmed**, Frontend Developer, CSE student at Southeast University, Dhaka, Bangladesh

🌐 [Portfolio](https://priya-ahmed.vercel.app/) · 💼 [LinkedIn](https://www.linkedin.com/in/priyaahmed007/) · 🐙 [GitHub](https://github.com/priyaahmed007) · 𝕏 [X](https://x.com/PriyaaAhmed)

<div align="center">

**⭐ If you like this project, please give it a star!**

</div>
